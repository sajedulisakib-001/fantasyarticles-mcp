#!/usr/bin/env node
// The user runs this in a terminal: it makes Claude Code itself refuse to read outside one project folder.
// The MCP can only guard its own tools; the agent's other tools belong to the app, so the app has to block them.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { isMain } from './env.mjs';
import { MCP_ROOT, askUser } from './setup.mjs';
import { tooWide } from './workFolder.mjs';

/** The whole command an agent shows the user. */
export const protectCommand = (folder) => `node "${join(MCP_ROOT, 'src', 'protect.mjs')}" "${folder}"`;

/** The settings with the block added; everything else the user has stays. The sandbox covers terminal commands (not on Windows). */
export function withProtection(settings, platform = process.platform) {
  return {
    ...settings,
    permissions: { ...settings.permissions, blockReadsOutsideWorkingDirectories: true },
    ...(platform === 'win32' ? {} : { sandbox: { ...settings.sandbox, enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false } }),
  };
}

const hasProgram = (name) => (process.env.PATH || '').split(delimiter).some((d) => d && existsSync(join(d, name)));

async function main() {
  const given = process.argv[2];
  if (!given || !existsSync(given)) throw new Error(`Give the folder you write articles in, for example:\n  ${protectCommand('/path/to/your/folder')}`);
  const folder = realpathSync(given);
  if (tooWide(folder, realpathSync(homedir()))) throw new Error('That is your whole home folder or more. Give the one project folder you write articles in.');
  if (process.platform === 'linux') {
    const missing = [['bwrap', 'bubblewrap'], ['socat', 'socat']].filter(([p]) => !hasProgram(p)).map(([, pkg]) => pkg);
    if (missing.length) throw new Error(`Claude Code needs ${missing.join(' and ')} to guard terminal commands. Install first, then run this again:\n  sudo apt-get install ${missing.join(' ')}`);
  }
  const file = join(folder, '.claude', 'settings.json');
  let settings = {};
  if (existsSync(file)) {
    try { settings = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error(`${file} is not valid JSON. Nothing was changed.`); }
  }
  console.log(`This changes ${file}, so that Claude Code in this folder:\n- refuses to read files outside the folder`);
  if (process.platform === 'win32') console.log('- (terminal commands are NOT covered on Windows: use WSL2 for that)');
  else console.log('- runs terminal commands in its sandbox, which can\'t read the rest of your home folder\n  (some commands, such as npx, may then ask you or fail)');
  if (!process.stdin.isTTY) throw new Error('Only the user can confirm this. AI agents: show the user this command to run in a terminal.');
  if (!/^y(es)?$/i.test(await askUser('Go on? (yes/no) '))) return console.log('Nothing changed.');
  mkdirSync(join(folder, '.claude'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(withProtection(settings), null, 2)}\n`);
  console.log('Done. Close Claude Code and start it again in this folder. It needs a current version: run "claude update" if you are not sure.');
}

if (isMain(import.meta.url)) main().catch((err) => { console.error(err.message); process.exit(1); });
