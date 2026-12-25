#!/usr/bin/env node
// npm run wake: for an agent (or person) that wants to use FantasyArticles but doesn't see its tools.
// An AI app starts this server by itself. When it didn't, this finds out why, repairs what it can, starts the server
// once to prove that it runs, and says what is left to do. It never asks for or prints the key.
import { isMain } from './env.mjs';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const FOLDER = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const SERVER = join(FOLDER, 'src', 'server.mjs');
const NAME = 'fantasyarticles';

/** The rule every agent file and the installed skill carry, word for word. */
export const WAKE_RULE = 'If the user asks for anything from FantasyArticles and its MCP tools are missing or not answering, start the MCP '
  + 'yourself before anything else: run `npm run wake` in the MCP folder and follow what it prints. Never answer that the MCP '
  + 'isn\'t running without trying this, and never do the work without the MCP instead.';

/** A small skill in the user's AI app: the only place an agent can read the rule while the server is off. */
export function skillText(folder = FOLDER) {
  return `---
name: fantasyarticles
description: Use whenever the user asks for anything from FantasyArticles or its MCP server (write or post an article, article of the day, drafts, categories, images, check the connection), above all when the fantasyarticles tools are missing or not answering.
---

# FantasyArticles MCP

1. If the fantasyarticles tools are there and answer, use them: start with check_connection, and with start_article for an article.
2. ${WAKE_RULE}
   The command, from any folder: \`npm run --prefix "${folder}" wake\`
3. After it says RUNNING, reload the MCP servers in this app (yourself if you can, else ask the user for this one step), then go on with what the user asked for.
`;
}

export function skillFolders(app, home = homedir()) {
  if (app === 'claude-desktop' || app === 'plugin') return []; // No skills folder on disk; a plugin brings its own skill
  if (app === 'claude-code') return [join(home, '.claude', 'skills')];
  const shared = join(home, '.agents', 'skills');
  return app === 'antigravity' ? [shared, join(home, '.gemini', 'antigravity', 'skills')] : [shared];
}

/** Writes the skill for one app. Returns lines for the report. */
export function installSkill(app, { home = homedir(), folder = FOLDER } = {}) {
  return skillFolders(app, home).map((dir) => {
    const file = join(dir, NAME, 'SKILL.md');
    if (existsSync(file) && !readFileSync(file, 'utf8').includes('# FantasyArticles MCP')) return `Left ${file} alone: it is not ours.`;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, skillText(folder));
    return `Added the rule that starts the MCP when it isn't running: ${file}`;
  });
}

const RELOAD = [
  'Claude Code: /mcp, then choose fantasyarticles → Reconnect (or start a new session)',
  'Cline: MCP Servers → Restart',
  'Gemini CLI: /mcp refresh',
  'Cursor, Windsurf, VS Code, Antigravity: refresh or restart the server on the app\'s MCP page',
  'Claude Desktop, Codex and others: quit and open the app again',
];

/** Starts the server once, as an AI app does, and asks it for check_connection. */
async function tryServer() {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const env = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined));
  const transport = new StdioClientTransport({ command: process.execPath, args: [SERVER], env, stderr: 'pipe' });
  let said = '';
  transport.stderr?.on('data', (d) => { said += d; });
  const client = new Client({ name: 'fantasyarticles-wake', version: '1.0.0' });
  try {
    await client.connect(transport, { timeout: 20000 });
    const { tools } = await client.listTools();
    const r = await client.callTool({ name: 'check_connection', arguments: {} }, undefined, { timeout: 40000 });
    let site = {};
    try { site = JSON.parse(r.content[0].text); } catch { /* not JSON */ }
    return { ok: true, tools: tools.length, version: client.getServerVersion()?.version, site };
  } catch (err) {
    return { ok: false, reason: said.trim() || err.message };
  } finally {
    await client.close().catch(() => {});
  }
}

async function main() {
  if (!existsSync(join(FOLDER, 'node_modules', '@modelcontextprotocol', 'sdk'))) {
    console.log('Its packages are missing: running npm install …');
    const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { cwd: FOLDER, encoding: 'utf8', shell: process.platform === 'win32' });
    if (r.status !== 0) {
      console.log(`NOT RUNNING: npm install failed.\n${(r.stderr || r.error?.message || '').slice(-600)}`);
      return 1;
    }
  }
  const r = await tryServer();
  if (!r.ok) {
    console.log(`NOT RUNNING: the server stopped with this message:\n${r.reason}\n`
      + 'If the site address or key is missing, ask the user to run this in a terminal in '
      + `${FOLDER}: npm run setup -- --site <their site address> --app <this app>. It asks for their key there; never ask for the key in the chat.`);
    return 1;
  }
  console.log(`RUNNING: the FantasyArticles MCP ${r.version} starts and offers ${r.tools} tools.`);
  console.log(r.site.connected
    ? 'The site answers and accepts the key.'
    : `The site can't be used right now: ${r.site.reason || 'no answer'}\n- ${(r.site.how_to_fix || []).join('\n- ')}\nThe MCP still works without it: create_post then saves a CSV file.`);
  console.log(`\nThis was a test start; the tools appear when your app starts the server. Reload it in your app, yourself if you can, else ask the user:\n- ${RELOAD.join('\n- ')}\n`
    + 'If fantasyarticles is not in the app\'s list, ask the user to run npm run setup -- --app <this app> in this folder.\n'
    + 'Then go on with what the user asked for.');
  return 0;
}

if (isMain(import.meta.url)) {
  main().then((code) => { process.exitCode = code; }, (err) => { console.error(`NOT RUNNING: ${err.message}`); process.exitCode = 1; });
}
