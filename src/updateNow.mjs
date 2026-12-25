#!/usr/bin/env node
// npm run update, and the update_mcp tool: gets the latest version from GitHub and installs its packages.
// It only ever moves forward: the user's own changes are never overwritten, stashed or reset.
// Built-in modules only, so it also works when node_modules is missing or broken.
import { isMain } from './env.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawnSync } from 'node:child_process';
import { MCP_FOLDER } from './update.mjs';
import { isPlugin } from './env.mjs';

const run = (cmd, args, cwd, timeout) => new Promise((resolve) => {
  const windowsNpm = cmd === 'npm' && process.platform === 'win32';
  execFile(cmd, args, { cwd, timeout, windowsHide: true, shell: windowsNpm, maxBuffer: 8e6, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, out, errText) => {
    resolve({ ok: !err, missing: err?.code === 'ENOENT', out: String(out).trim(), err: String(errText || err?.message || '').trim() });
  });
});

const versionIn = (folder) => JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).version;
const npmInstall = (folder) => run('npm', ['install', '--no-audit', '--no-fund'], folder, 180000);

/**
 * { status: 'updated' | 'up_to_date' | 'failed', from, to, message, changes? }
 * install can be replaced in tests.
 */
export async function updateMcp({ folder = MCP_FOLDER, install = npmInstall } = {}) {
  const from = versionIn(folder);
  const git = (...args) => run('git', args, folder, 60000);
  const fail = (message) => ({ status: 'failed', from, to: versionIn(folder), message });

  if (isPlugin()) {
    return fail('This is a plugin, so the app that installed it updates it: update fantasyarticles on the app\'s plugin page, then reload it.');
  }
  const top = await git('rev-parse', '--show-prefix');
  if (top.missing) return fail('Git is not installed. Install it from https://git-scm.com, then update again.');
  if (!top.ok || top.out) {
    return fail('This folder was not downloaded with git, so it can\'t update itself. Download it again: '
      + 'git clone https://github.com/sajedulisakib-001/fantasyarticles-mcp.git, copy the .env file over, and run npm install and npm run setup there.');
  }
  const fetched = await git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  if (!fetched.ok) return fail(`GitHub could not be reached, so nothing changed. Check the internet connection and try again. (${fetched.err.slice(-300)})`);

  // npm install itself rewrites package-lock.json on some computers. That is not the user's work, and it would block
  // every later update, so the file goes back to its published state, unless package.json was changed too.
  const resetLock = async () => {
    if (!(await git('diff', '--quiet', 'HEAD', '--', 'package-lock.json')).ok && (await git('diff', '--quiet', 'HEAD', '--', 'package.json')).ok) {
      await git('checkout', '--quiet', 'HEAD', '--', 'package-lock.json');
    }
  };
  const latest = (await git('rev-parse', 'origin/main')).out;
  const before = (await git('rev-parse', 'HEAD')).out;
  const isIn = async (a, b) => (await git('merge-base', '--is-ancestor', a, b)).ok;

  if (!(await isIn(latest, before))) {
    await resetLock();
    if (!(await isIn(before, latest))) {
      return fail('This folder has commits of its own that are not on GitHub\'s main branch, so it was left alone. Whoever made them has to merge them.');
    }
    // On another branch whose work is all in main: go back to main first.
    if ((await git('branch', '--show-current')).out !== 'main') {
      const hasMain = (await git('rev-parse', '--verify', '--quiet', 'refs/heads/main')).ok;
      if (hasMain && !(await isIn('refs/heads/main', latest))) return fail('The local main branch has commits of its own, so nothing was changed.');
      const moved = await git('switch', ...(hasMain ? ['main'] : ['--create', 'main', '--track', 'origin/main']));
      if (!moved.ok) return fail(`Files changed in this folder are in the way, so nothing was overwritten:\n${moved.err.slice(-600)}`);
    }
    const merged = await git('merge', '--ff-only', '--quiet', 'origin/main');
    if (!merged.ok) return fail(`Files changed in this folder are in the way, so nothing was overwritten:\n${merged.err.slice(-600)}`);
  }

  const after = (await git('rev-parse', 'HEAD')).out;
  const to = versionIn(folder);
  const changed = after !== before;
  if (changed || !existsSync(join(folder, 'node_modules', '@modelcontextprotocol', 'sdk'))) {
    const installed = await install(folder);
    await resetLock();
    if (!installed.ok) return fail(`Version ${to} was downloaded, but npm install failed. Run npm install in ${folder}, then restart the MCP server. (${installed.err.slice(-400)})`);
  }
  if (!changed) return { status: 'up_to_date', from, to, message: `Already the latest version (${to}).` };
  const log = (await git('log', '--first-parent', '--format=%s', '-n', '10', `${before}..${after}`)).out;
  return { status: 'updated', from, to, message: from === to ? `Updated (still version ${to}).` : `Updated from ${from} to ${to}.`, changes: log.split('\n').filter(Boolean) };
}

if (isMain(import.meta.url)) {
  console.log('Checking GitHub for a newer version …');
  const r = await updateMcp();
  console.log(r.status === 'failed' ? `NOT UPDATED: ${r.message}` : r.message);
  if (r.changes) console.log(`- ${r.changes.join('\n- ')}`);
  if (r.status === 'failed') process.exitCode = 1;
  // The new version's own start check; it also says how to reload each app
  else if (r.status === 'updated') process.exitCode = spawnSync(process.execPath, [join(MCP_FOLDER, 'src', 'wake.mjs')], { stdio: 'inherit' }).status ?? 1;
}
