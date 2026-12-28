#!/usr/bin/env node
// AI agents: if the user asked you to set up this MCP (or only gave you the repository URL), don't start this file by
// hand. Follow AGENTS.md: npm install, ask for the site address, then have the user run
// npm run setup -- --site <address> --app <your app>   (it asks for their AI key and adds this server to your app).
// FantasyArticles MCP server.
//   node src/server.mjs          stdio, for AI apps on this computer (Claude, Antigravity, Codex, Gemini CLI, Cursor, VS Code …)
//   node src/server.mjs --http   HTTP with sign-in, for ChatGPT and other remote apps (behind a tunnel; see README)
// The site address comes from app.baseURL in the site's .env.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { keepKnowledgeIn } from './knowledge.mjs';
import { resolveSiteUrl, dropPlaceholders } from './config.mjs';
import { loadLocalEnv, loadUserEnv, isPlugin, pluginSetupCommand } from './env.mjs';
import { createMcpServer } from './mcpServer.mjs';
import { smallByDefault } from './small.mjs';
import { keepNotebooksIn } from './session.mjs';
import { rememberSitesIn } from './trust.mjs';
import { USER_ENV_FILE } from './env.mjs';
import { dirname, join } from 'node:path';

// mcp/.env is read here, so an agent's config only needs "node /path/to/src/server.mjs".
// Variables the agent's config sets win. MCP_ENV_FILE points to another file (tests use it).
// Made-up values (an agent wrote "placeholder" into the settings) are ignored, wherever they are.
const FIX = `Ask the user to run this in a terminal${isPlugin() ? `: ${pluginSetupCommand('<their site address>')}` : ' in the MCP folder: npm run setup -- --site <their site address> --app <app>'}. `
  + 'It asks for their AI key and saves both.';
const made = dropPlaceholders(process.env);
loadLocalEnv(process.env.MCP_ENV_FILE || undefined);
made.push(...dropPlaceholders(process.env));
if (isPlugin() && !process.env.MCP_ENV_FILE) loadUserEnv(process.env);
made.push(...dropPlaceholders(process.env));
if (made.length) process.stderr.write(`fantasyarticles-mcp: ignored the placeholder value of ${[...new Set(made)].join(' and ')}.\n`);

const fail = (message) => {
  process.stderr.write(`fantasyarticles-mcp: ${message}\n`);
  process.exit(1);
};

let siteUrl;
try {
  siteUrl = resolveSiteUrl(process.env).url;
} catch (err) {
  fail(made.includes('SITE_URL') ? `SITE_URL is a placeholder, not a real site address. ${FIX}` : err.message);
}
const manualDir = (process.env.MANUAL_POST_DIR || '').trim() || undefined;

if (process.argv.includes('--http')) {
  // Each person signs in with their own AI key on the sign-in page; no key is needed here.
  const { startHttp } = await import('./http.mjs');
  const publicUrl = (process.env.MCP_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (publicUrl && !/^https:\/\//i.test(publicUrl)) fail('MCP_PUBLIC_URL must be the https address of your tunnel.');
  const port = Number(process.env.MCP_HTTP_PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('MCP_HTTP_PORT must be a port number.');
  const srv = await startHttp({ siteUrl, publicUrl: publicUrl || undefined, port, manualDir });
  process.stderr.write(`fantasyarticles-mcp: listening on ${srv.url} (this computer only).\n`);
  process.stderr.write(publicUrl
    ? `fantasyarticles-mcp: add this MCP server URL in ChatGPT: ${srv.publicUrl}/mcp\n`
    : 'fantasyarticles-mcp: set MCP_PUBLIC_URL to your tunnel\'s https address so ChatGPT can connect (see README).\n');
  const stop = () => srv.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} else {
  const token = (process.env.AI_API_TOKEN || '').trim();
  if (!token && made.includes('AI_API_TOKEN')) fail(`AI_API_TOKEN is a placeholder, not a real key. ${FIX}`);
  if (!token) fail('set AI_API_TOKEN in mcp/.env (see .env.example) or in the MCP settings of your AI app.');
  smallByDefault();
  try { const dir = process.env.MCP_NOTEBOOK_DIR || join(dirname(USER_ENV_FILE), 'articles'); keepNotebooksIn(dir); keepKnowledgeIn(join(dir, 'knowledge')); rememberSitesIn(join(dir, 'known-sites.json')); } catch { /* memory only */ }
  await createMcpServer({ siteUrl, token, manualDir }).connect(new StdioServerTransport());
}
