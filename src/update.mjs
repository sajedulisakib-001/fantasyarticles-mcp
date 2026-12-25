// Keeping the MCP up to date: the version, the folder it runs from, and the once-per-session update rule.
import { isPlugin } from './env.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

/** The folder this MCP server runs from (the cloned GitHub repository). */
export const MCP_FOLDER = join(fileURLToPath(new URL('.', import.meta.url)), '..');

export const VERSION = JSON.parse(readFileSync(join(MCP_FOLDER, 'package.json'), 'utf8')).version;

/** The command that updates the MCP from GitHub (it never overwrites local changes). */
export const UPDATE_COMMAND = `npm run --prefix "${MCP_FOLDER}" update`;

/** The rule for agents on this computer. A remote server's agents get none: they can't update it. */
const GIT_UPDATE_RULE = 'Once per session, before your first task, and whenever the user asks to update the MCP, call update_mcp '
  + `(or run ${UPDATE_COMMAND}). It gets the latest version from GitHub and installs it. If it says updated, ask the user to restart `
  + 'the MCP server (or reload MCP servers in their app) before you go on: the new rules apply only after the restart. '
  + 'If it fails, tell the user its message in one line and go on. '
  + 'Never use git reset --hard or anything else that discards the user\'s changes. ';

/** A plugin is updated by the app that installed it. */
const PLUGIN_UPDATE_RULE = 'The app that installed this plugin updates it. If the user asks for an update, tell them to update the '
  + 'fantasyarticles plugin on the app\'s plugin page and then reload it. ';

export const UPDATE_RULE = isPlugin() ? PLUGIN_UPDATE_RULE : GIT_UPDATE_RULE;

/** A fingerprint of the server's code on disk (the playbook files are read fresh each time, so they don't count). */
export function codeFingerprint(folder = MCP_FOLDER) {
  const hash = createHash('sha256').update(readFileSync(join(folder, 'package.json')));
  for (const f of readdirSync(join(folder, 'src')).filter((x) => x.endsWith('.mjs')).sort()) {
    hash.update(f).update(readFileSync(join(folder, 'src', f)));
  }
  return hash.digest('hex');
}

const LOADED = codeFingerprint();

/** What to tell the agent when the code on disk is newer than the running server, or null. */
export function restartNotice({ loaded = LOADED, folder = MCP_FOLDER } = {}) {
  try {
    if (codeFingerprint(folder) === loaded) return null;
  } catch { /* the files are being replaced right now: that is an update too */ }
  return 'RESTART NEEDED: the MCP server\'s files changed after it started, so it still runs the old code and old rules. '
    + `Run npm install --prefix "${folder}", then ask the user to restart the MCP server (or reload MCP servers in their app), `
    + 'and start the article only after that.';
}
