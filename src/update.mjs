// Keeping the MCP up to date: the version, the folder it runs from, and the once-per-session update rule.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

/** The folder this MCP server runs from (the cloned GitHub repository). */
export const MCP_FOLDER = join(fileURLToPath(new URL('.', import.meta.url)), '..');

export const VERSION = JSON.parse(readFileSync(join(MCP_FOLDER, 'package.json'), 'utf8')).version;

/** The command that fetches the latest version from GitHub (it refuses to overwrite local changes). */
export const UPDATE_CHECK = `git -C "${MCP_FOLDER}" pull --ff-only`;

/** The rule for agents on this computer. A remote server's agents get none: they can't update it. */
export const UPDATE_RULE = 'Once per session, before your first task, check GitHub for an MCP update: run '
  + `${UPDATE_CHECK}. If it downloaded changes, run npm install --prefix "${MCP_FOLDER}" and ask the user to restart `
  + 'the MCP server (or reload MCP servers in their app) before you go on: the new rules apply only after the restart. '
  + 'If it fails (local changes, no git, offline) or you can\'t run commands, tell the user in one line and go on. '
  + 'Never use git reset --hard or anything else that discards the user\'s changes. ';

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
