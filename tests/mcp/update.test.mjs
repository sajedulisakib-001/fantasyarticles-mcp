// npm run update and update_mcp, against throwaway git repositories on this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateMcp } from '../../src/updateNow.mjs';

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.example', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-update-'));
  const hub = join(dir, 'hub');
  mkdirSync(hub);
  git(hub, 'init', '-q', '-b', 'main');
  const release = (version, note) => {
    writeFileSync(join(hub, 'package.json'), JSON.stringify({ version }));
    writeFileSync(join(hub, 'package-lock.json'), `{"lock":"${version}"}`);
    writeFileSync(join(hub, 'notes.txt'), note);
    writeFileSync(join(hub, '.gitignore'), '.env\nnode_modules\n');
    git(hub, 'add', '-A');
    git(hub, 'commit', '-qm', note);
  };
  release('1.0.0', 'first');
  git(dir, 'clone', '-q', hub, 'mine');
  const mine = join(dir, 'mine');
  mkdirSync(join(mine, 'node_modules', '@modelcontextprotocol', 'sdk'), { recursive: true });
  writeFileSync(join(mine, '.env'), 'SITE_URL=kept');
  const installs = [];
  const update = (install = async (f) => { installs.push(f); return { ok: true }; }) => updateMcp({ folder: mine, install });
  return { hub, mine, release, installs, update };
}

test('updates_installs_and_keeps_the_env_file', async () => {
  const s = setup();
  assert.equal((await s.update()).status, 'up_to_date');
  assert.equal(s.installs.length, 0);
  s.release('1.1.0', 'second');
  const r = await s.update();
  assert.deepEqual([r.status, r.from, r.to, r.changes], ['updated', '1.0.0', '1.1.0', ['second']]);
  assert.equal(s.installs.length, 1);
  assert.equal(readFileSync(join(s.mine, '.env'), 'utf8'), 'SITE_URL=kept');
});

test('a_changed_file_is_never_overwritten', async () => {
  const s = setup();
  s.release('1.1.0', 'second');
  writeFileSync(join(s.mine, 'notes.txt'), 'my own words');
  const r = await s.update();
  assert.equal(r.status, 'failed');
  assert.match(r.message, /notes\.txt/);
  assert.equal(readFileSync(join(s.mine, 'notes.txt'), 'utf8'), 'my own words');
  assert.equal(r.to, '1.0.0');
});

test('a_lock_file_rewritten_by_npm_does_not_block_updates', async () => {
  const s = setup();
  const lock = join(s.mine, 'package-lock.json');
  const install = async () => { writeFileSync(lock, 'rewritten by npm'); return { ok: true }; };
  writeFileSync(lock, 'rewritten by an earlier npm install');
  s.release('1.1.0', 'second');
  assert.equal((await s.update(install)).status, 'updated');
  assert.equal(git(s.mine, 'status', '--short'), '');
  s.release('1.2.0', 'third');
  assert.equal((await s.update(install)).to, '1.2.0');
});

test('an_old_branch_that_is_already_in_main_goes_back_to_main', async () => {
  const s = setup();
  git(s.mine, 'switch', '-qc', 'old-work');
  s.release('1.1.0', 'second');
  assert.equal((await s.update()).to, '1.1.0');
  assert.equal(git(s.mine, 'branch', '--show-current'), 'main');
});

test('own_commits_are_left_alone', async () => {
  const s = setup();
  git(s.mine, 'commit', '--allow-empty', '-qm', 'mine');
  const head = git(s.mine, 'rev-parse', 'HEAD');
  s.release('1.1.0', 'second');
  assert.match((await s.update()).message, /commits of its own/);
  assert.equal(git(s.mine, 'rev-parse', 'HEAD'), head);
});

test('problems_are_explained', async () => {
  const s = setup();
  s.release('1.1.0', 'second');
  assert.match((await s.update(async () => ({ ok: false, err: 'no space' }))).message, /1\.1\.0 was downloaded, but npm install failed.*no space/);
  git(s.mine, 'remote', 'set-url', 'origin', join(s.mine, 'nowhere'));
  assert.match((await s.update()).message, /GitHub could not be reached/);
  const plain = mkdtempSync(join(tmpdir(), 'mcp-zip-'));
  writeFileSync(join(plain, 'package.json'), '{"version":"1.0.0"}');
  assert.match((await updateMcp({ folder: plain })).message, /not downloaded with git/);
});
