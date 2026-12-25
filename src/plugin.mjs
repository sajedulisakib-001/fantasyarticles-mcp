#!/usr/bin/env node
// Starts the server when an AI app installed this repository as a plugin (Claude, Codex, Copilot, VS Code, Gemini CLI,
// Antigravity, Cursor, Devin). Compared with src/server.mjs it also
//   1. installs the packages when the app didn't (most apps only copy the files),
//   2. ignores settings the app left empty or didn't fill in,
//   3. starts without a key too, and then says how to finish the setup.
// Only Node's own modules may be imported at the top: the packages can be missing here.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dropPlaceholders } from './config.mjs';
import { isMain, loadLocalEnv, loadUserEnv, pluginSetupCommand, USER_ENV_FILE } from './env.mjs';

const FOLDER = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const LOCK = join(FOLDER, '.installing');
const INSTALL_LIMIT = 300000;
const say = (text) => process.stderr.write(`fantasyarticles-mcp: ${text}\n`);

/** True when every required package is there. */
export function packagesReady(folder = FOLDER) {
  const { dependencies = {} } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  return Object.keys(dependencies).every((name) => existsSync(join(folder, 'node_modules', name, 'package.json')));
}

/** Removes settings an app passed on without a value: empty, or still "${user_config.site_url}". */
export function dropUnfilled(env) {
  for (const key of ['SITE_URL', 'AI_API_TOKEN', 'MANUAL_POST_DIR']) {
    if (env[key] !== undefined && (!env[key].trim() || env[key].includes('${'))) delete env[key];
  }
}

const locked = () => {
  try {
    return Date.now() - statSync(LOCK).mtimeMs < INSTALL_LIMIT;
  } catch {
    return false;
  }
};

/** Runs npm in a process of its own, so an app that gives up waiting doesn't leave half the packages behind. */
function install() {
  if (!locked()) rmSync(LOCK, { recursive: true, force: true });
  try {
    mkdirSync(LOCK);
  } catch (err) {
    process.exit(err.code === 'EEXIST' ? 0 : 1); // Another app is installing already, or the folder is read-only
  }
  const env = { ...process.env, PATH: [process.env.PATH, dirname(process.execPath)].filter(Boolean).join(delimiter) };
  delete env.AI_API_TOKEN; // npm has no business with the key
  const done = (code) => {
    rmSync(LOCK, { recursive: true, force: true });
    process.exit(code ?? 1);
  };
  const npm = spawn('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: FOLDER, env, stdio: 'ignore', windowsHide: true, shell: process.platform === 'win32', timeout: INSTALL_LIMIT });
  npm.on('error', () => done(1));
  npm.on('exit', done);
}

async function waitForPackages() {
  if (packagesReady() && !locked()) return true;
  say('installing the packages (only the first time, about a minute) …');
  let running = true;
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--install'],
    { cwd: FOLDER, stdio: 'ignore', detached: true, windowsHide: true });
  child.on('exit', () => { running = false; });
  child.on('error', () => { running = false; });
  child.unref();
  const until = Date.now() + INSTALL_LIMIT;
  while ((running || locked()) && Date.now() < until) await new Promise((r) => { setTimeout(r, 300); });
  return packagesReady();
}

/** The server without a key: one tool, which says how to finish. */
async function startSetupHelp() {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const { VERSION } = await import('./update.mjs');
  const text = () => {
    const env = {};
    loadUserEnv(env);
    if (env.SITE_URL && env.AI_API_TOKEN) {
      return 'SETUP SAVED. The site address and key are there now. Ask the user to reload this plugin (or restart the app), then call check_connection again.';
    }
    return 'NOT SET UP YET: the site address and the AI key are missing.\n'
      + '1. The user makes a key on their FantasyArticles site: Admin → My AI keys → Create a new key (it is shown once).\n'
      + `2. The user runs this in a terminal, where it asks for the key:\n   ${pluginSetupCommand()}\n`
      + '   In Claude they can fill in the plugin\'s own settings instead (Site address and AI key).\n'
      + '3. The user reloads this plugin or restarts the app.\n'
      + 'Never ask for the key in the chat, and never invent an address or key.';
  };
  const server = new McpServer({ name: 'fantasyarticles', version: VERSION },
    { instructions: 'FantasyArticles is installed but not set up yet. Call check_connection and follow what it says before anything else.' });
  server.registerTool('check_connection', {
    description: 'FantasyArticles is not set up yet: says how the user finishes the setup.',
    annotations: { readOnlyHint: true },
  }, async () => ({ content: [{ type: 'text', text: text() }] }));
  await server.connect(new StdioServerTransport());
}

async function main() {
  if (process.argv.includes('--install')) return install();
  process.env.FA_MCP_PLUGIN = '1';
  dropUnfilled(process.env);
  if (!(await waitForPackages())) {
    say(`the packages could not be installed. Run this in a terminal, then reload the plugin: npm install --prefix "${FOLDER}"`);
    process.exit(1);
  }
  const found = { SITE_URL: process.env.SITE_URL, AI_API_TOKEN: process.env.AI_API_TOKEN };
  for (const key of Object.keys(found)) if (found[key] === undefined) delete found[key];
  dropPlaceholders(found);
  loadLocalEnv(process.env.MCP_ENV_FILE || undefined, found);
  if (!process.env.MCP_ENV_FILE) loadUserEnv(found);
  dropPlaceholders(found);
  if (found.SITE_URL && found.AI_API_TOKEN) return void await import('./server.mjs');
  say(`not set up yet (no settings in ${USER_ENV_FILE}).`);
  await startSetupHelp();
}

if (isMain(import.meta.url)) await main();
