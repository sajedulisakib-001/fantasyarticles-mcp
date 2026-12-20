// Keeping the MCP up to date: the version, the folder it runs from, and the once-per-session update rule.
import { readFileSync } from 'node:fs';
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
