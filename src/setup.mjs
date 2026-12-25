#!/usr/bin/env node
// One-command setup, for people and for AI agents setting the MCP up in their own app:
//   npm run setup -- --site https://your-site.example --token fa_… --app cline
// 1. checks the site address and key against the site's AI API,
// 2. saves them in this folder's private .env (the key is never written into an app's settings),
// 3. adds this MCP server to the chosen AI app(s), backing up any config file it changes.
import { isMain } from './env.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, chmodSync } from 'node:fs';
import { dirname, join, delimiter, isAbsolute } from 'node:path';
import { homedir, platform } from 'node:os';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { installSkill } from './wake.mjs';
import { createClient } from './client.mjs';
import { isPlaceholderSite, isPlaceholderToken } from './config.mjs';
import { DEFAULT_ENV_FILE, USER_ENV_FILE, loadLocalEnv } from './env.mjs';
import { connectionHelp } from './help.mjs';

export const SERVER_PATH = fileURLToPath(new URL('./server.mjs', import.meta.url));
export const MCP_ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const KEY_QUESTION = 'Paste your AI key from Admin → My AI keys, then press Enter (it stays hidden): ';
export const SERVER_NAME = 'fantasyarticles';
export const APPS = ['claude-code', 'claude-desktop', 'cline', 'cursor', 'windsurf', 'vscode', 'gemini', 'codex', 'antigravity', 'plugin'];

/** --site URL --token KEY --app a,b (or repeated) --print --no-check */
export function parseArgs(argv) {
  const out = { apps: [], print: false, check: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => argv[++i];
    if (a === '--site') out.site = val();
    else if (a === '--token') out.token = val();
    else if (a === '--app') out.apps.push(...String(val() || '').split(',').map((s) => s.trim()).filter(Boolean));
    else if (a === '--print') out.print = true;
    else if (a === '--no-check') out.check = false;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`Unknown option: ${a}`);
  }
  for (const app of out.apps) if (!APPS.includes(app)) throw new Error(`Unknown app "${app}". Use one of: ${APPS.join(', ')}`);
  return out;
}

export function cleanSite(url) {
  let u;
  try {
    u = new URL(String(url).trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

/** Sets KEY=value lines in .env text, keeping every other line. */
export function upsertEnv(text, values) {
  const lines = String(text || '').split(/\r?\n/);
  for (const [k, v] of Object.entries(values)) {
    const i = lines.findIndex((l) => new RegExp(`^\\s*(?:#\\s*)?${k}\\s*=`).test(l));
    if (i >= 0) lines[i] = `${k}=${v}`;
    else lines.splice(lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length, 0, `${k}=${v}`);
  }
  return `${lines.join('\n').replace(/\n*$/, '')}\n`;
}

/**
 * The node to put in app settings: the one found on PATH (a stable path such as /opt/homebrew/bin/node that
 * survives Node updates), else this exact binary. Always absolute: desktop apps often start without PATH.
 */
export function nodeCommand(env = process.env) {
  const exe = process.platform === 'win32' ? 'node.exe' : 'node';
  for (const dir of String(env.PATH || '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    const candidate = join(dir, exe);
    if (existsSync(candidate)) return candidate;
  }
  return process.execPath;
}

/** The entry an app's config needs: an absolute node command and this server. */
export function serverEntry(app) {
  const base = { command: nodeCommand(), args: [SERVER_PATH] };
  if (app === 'vscode') return { type: 'stdio', ...base };
  if (app === 'cline') return { ...base, disabled: false, autoApprove: [] };
  return base;
}

/** Adds or replaces our server in a JSON config (mcpServers, or servers for VS Code); other content is kept. */
export function mergeJsonConfig(text, app) {
  const key = app === 'vscode' ? 'servers' : 'mcpServers';
  const data = text && text.trim() ? JSON.parse(text) : {};
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error('the file is not a JSON object');
  data[key] = { ...(data[key] || {}), [SERVER_NAME]: serverEntry(app) };
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** Config files each app reads, most likely first. */
export function configCandidates(app, { home = homedir(), os = platform(), appData = process.env.APPDATA } = {}) {
  const userDirs = (names) => names.map((n) => (os === 'darwin' ? join(home, 'Library', 'Application Support', n, 'User')
    : os === 'win32' ? join(appData || join(home, 'AppData', 'Roaming'), n, 'User')
      : join(home, '.config', n, 'User')));
  const editors = ['Code', 'Code - Insiders', 'Cursor', 'Windsurf', 'VSCodium', 'Antigravity'];
  switch (app) {
    case 'claude-desktop':
      return [os === 'darwin' ? join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')
        : os === 'win32' ? join(appData || join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json')
          : join(home, '.config', 'Claude', 'claude_desktop_config.json')];
    case 'cline':
      return userDirs(editors).map((d) => join(d, 'globalStorage', 'saoudrizwan.claude-dev', 'settings', 'cline_mcp_settings.json'));
    case 'cursor':
      return [join(home, '.cursor', 'mcp.json')];
    case 'windsurf':
      return [join(home, '.codeium', 'windsurf', 'mcp_config.json')];
    case 'vscode':
      return userDirs(['Code', 'Code - Insiders']).map((d) => join(d, 'mcp.json'));
    case 'gemini':
      return [join(home, '.gemini', 'settings.json')];
    case 'antigravity':
      return [join(home, '.gemini', 'antigravity', 'mcp_config.json'), join(home, '.gemini', 'config', 'mcp_config.json')];
    default:
      return [];
  }
}

/** Where to write: existing files, else the first candidate whose app folder exists. */
export function pickTargets(app, opts) {
  const all = configCandidates(app, opts);
  const existing = all.filter((p) => existsSync(p));
  if (existing.length) return existing;
  const appFolderExists = (p) => {
    const marker = app === 'cline' ? dirname(dirname(p)) : dirname(p);
    return existsSync(marker);
  };
  const firstUsable = all.find(appFolderExists);
  return firstUsable ? [firstUsable] : [];
}

function writeJsonConfig(path, app) {
  const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const after = mergeJsonConfig(before, app);
  if (before) copyFileSync(path, `${path}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, after);
}

const codexToml = () => `\n[mcp_servers.${SERVER_NAME}]\ncommand = ${JSON.stringify(nodeCommand())}\nargs = [${JSON.stringify(SERVER_PATH)}]\n`;

/** Adds the server to one app. Returns a list of plain-language lines for the report. */
export function registerApp(app, opts = {}) {
  const lines = [];
  if (app === 'plugin') return ['Plugin: your AI app already added it, so only the address and key were saved.'];
  if (app === 'claude-code') {
    const r = spawnSync('claude', ['mcp', 'add', '--scope', 'user', SERVER_NAME, '--', nodeCommand(), SERVER_PATH], { encoding: 'utf8' });
    if (r.status === 0) lines.push('Claude Code: added (user scope). Run `claude mcp list` to see it.');
    else lines.push(`Claude Code: run this yourself: claude mcp add --scope user ${SERVER_NAME} -- "${nodeCommand()}" "${SERVER_PATH}"`);
    return lines;
  }
  if (app === 'codex') {
    const r = spawnSync('codex', ['mcp', 'add', SERVER_NAME, '--', nodeCommand(), SERVER_PATH], { encoding: 'utf8' });
    if (r.status === 0) return ['Codex: added. Run `codex mcp list` to see it.'];
    const file = join(opts.home || homedir(), '.codex', 'config.toml');
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (new RegExp(`^\\[mcp_servers\\.${SERVER_NAME}\\]`, 'm').test(text)) return [`Codex: already in ${file}.`];
    if (text) copyFileSync(file, `${file}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text + codexToml());
    return [`Codex: added to ${file}.`];
  }
  const targets = pickTargets(app, opts);
  if (!targets.length) {
    return [`${app}: its settings folder was not found on this computer. Add this to its MCP settings:\n`
      + JSON.stringify({ [app === 'vscode' ? 'servers' : 'mcpServers']: { [SERVER_NAME]: serverEntry(app) } }, null, 2)];
  }
  for (const t of targets) {
    try {
      writeJsonConfig(t, app);
      lines.push(`${app}: added to ${t}`);
    } catch (err) {
      lines.push(`${app}: could not change ${t} (${err.message}); nothing was changed there.`);
    }
  }
  return lines;
}

/** Checks the address and key against the site. */
export async function checkSite(site, token) {
  try {
    const d = await createClient({ siteUrl: site, token }).get('/ping');
    return { ok: true, user: d?.user?.username || d?.user?.name || '', permissions: d?.permissions || [] };
  } catch (err) {
    return { ok: false, code: err.code || 'error', message: err.message, help: connectionHelp(err.code) };
  }
}

/** Asks in the terminal. With hidden, what the user types or pastes is not shown. */
export async function askUser(question, hidden = false) {
  const out = new Writable({ write(chunk, enc, cb) { if (!hidden) process.stdout.write(chunk, enc); cb(); } });
  const rl = createInterface({ input: process.stdin, output: out, terminal: true });
  rl.on('SIGINT', () => { process.stdout.write('\n'); process.exit(130); });
  if (hidden) process.stdout.write(question);
  try {
    return (await rl.question(hidden ? '' : question)).trim();
  } finally {
    rl.close();
    if (hidden) process.stdout.write('\n');
  }
}

/** What an AI agent must show the user when a key is needed: the whole command, ready to paste. */
export function keyCommandHelp(site, apps, root = MCP_ROOT) {
  const cmd = `cd "${root}" && npm run setup -- --site ${site || 'https://your-site.example'}${apps?.length ? ` --app ${apps.join(',')}` : ''}`;
  return `A new AI key is needed, and only the user can enter it.
AI agents: this setup is NOT finished. Show the user these steps and the command exactly as written:

  1. Sign in to the site's admin, open "My AI keys" and create a key (it is shown only once, so copy it).
  2. Open a terminal and paste this command. It asks for the key; the key stays hidden while it is pasted:

     ${cmd}

Never ask for the key in the chat, and don't guess the address of the admin: every site can have its own.`;
}

const USAGE = `FantasyArticles MCP setup

  npm run setup -- --site https://your-site.example --token fa_your_key --app cline

  --site    your FantasyArticles site address
  --token   your AI key from the site: Admin → My AI keys → Create a new key
  --app     the AI app(s) to add the MCP to: ${APPS.join(', ')} (comma-separated)
  --print   only print the settings to add by hand
  --no-check  don't test the key against the site

AI agents: ask the user to run this in a terminal without --token (it asks for their key there; never ask for the
key in the chat, never invent it), then reload your app and call the check_connection tool.`;

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (args.help) return console.log(USAGE);

  // A plugin's own folder is replaced on every update, so its key is saved in the user's folder.
  const envFile = process.env.MCP_ENV_FILE || (args.apps.includes('plugin') ? USER_ENV_FILE : DEFAULT_ENV_FILE);
  const current = {};
  loadLocalEnv(envFile, current);
  const canAsk = Boolean(process.stdin.isTTY);

  const site = cleanSite(args.site || current.SITE_URL || (canAsk ? await askUser('Your FantasyArticles site address (https://…): ') : ''));
  let token = String(args.token || current.AI_API_TOKEN || (canAsk ? await askUser(KEY_QUESTION, true) : '')).trim();
  if (!site || !token) {
    console.error(`Missing ${!site ? 'a valid --site' : ''}${!site && !token ? ' and ' : ''}${!token ? '--token' : ''}.\n\n${site && !token ? keyCommandHelp(site, args.apps) : USAGE}`);
    process.exit(2);
  }

  if (!args.print && (isPlaceholderSite(site) || isPlaceholderToken(token))) {
    console.error(`That ${isPlaceholderSite(site) ? 'site address' : 'key'} is a placeholder, so nothing was saved. Use the real one.`);
    process.exit(2);
  }

  if (args.check) {
    let r = await checkSite(site, token);
    // A saved key can be old or belong to another site: ask for a new one instead of failing with it again.
    for (let i = 0; canAsk && r.code === 'unauthorized' && i < 3; i++) {
      console.log(i || args.token ? 'The site refused that key.' : 'The site refused the key that is saved here, so a new one is needed.');
      const next = await askUser(KEY_QUESTION, true);
      if (!next) break;
      token = next;
      r = await checkSite(site, token);
    }
    if (!r.ok) {
      console.error(`The site did not accept the connection (${r.code}: ${r.message}).\n- ${r.help.join('\n- ')}${r.code === 'unauthorized' ? `\n\n${keyCommandHelp(site, args.apps)}` : ''}`);
      process.exit(1);
    }
    console.log(`Connected to ${site} as ${r.user || 'your user'}. The key may: ${r.permissions.join(', ') || '(no permissions)'}.`);
  }

  if (!args.print) {
    const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
    mkdirSync(dirname(envFile), { recursive: true, mode: 0o700 });
    writeFileSync(envFile, upsertEnv(text, { SITE_URL: site, AI_API_TOKEN: token }), { mode: 0o600 });
    try { chmodSync(envFile, 0o600); } catch { /* Windows */ }
    console.log(`Saved the site address and key in ${envFile} (private to you).`);
  }

  const apps = args.apps.length ? args.apps : [];
  if (!apps.length) {
    console.log(`\nAdd the server to your AI app: run again with --app (${APPS.join(', ')}), or add this to its MCP settings:\n`
      + JSON.stringify({ mcpServers: { [SERVER_NAME]: serverEntry() } }, null, 2));
  }
  for (const app of apps) {
    for (const line of args.print
      ? [`${app}: ${JSON.stringify({ [app === 'vscode' ? 'servers' : 'mcpServers']: { [SERVER_NAME]: serverEntry(app) } }, null, 2)}`]
      : [...registerApp(app), ...installSkill(app)]) console.log(line);
  }
  console.log('\nNext: reload your AI app (Cline: MCP Servers → Restart; others: restart the app), then ask it to'
    + ' "check the FantasyArticles connection" and "set up FantasyArticles".');
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
