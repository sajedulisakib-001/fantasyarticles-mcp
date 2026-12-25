// Installing this repository as a plugin: every app finds its file, and the server starts from a bare copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { loadUserEnv } from '../../src/env.mjs';
import { dropUnfilled, packagesReady } from '../../src/plugin.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const json = (f) => JSON.parse(readFileSync(join(ROOT, f), 'utf8'));
const temp = () => mkdtempSync(join(tmpdir(), 'fa-plugin-'));

/** What an app gets: the published files, without packages, .env or tests. */
function copyOfPlugin({ packages = true } = {}) {
  const dir = join(temp(), 'plugin');
  mkdirSync(dir);
  for (const f of ['src', 'playbook', 'skills', 'package.json', 'package-lock.json', 'mcp.json', 'plugin.json']) cpSync(join(ROOT, f), join(dir, f), { recursive: true });
  if (packages) symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'junction');
  return dir;
}

async function connect(t, dir, env = {}, home = temp()) {
  const clean = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, ...env };
  const transport = new StdioClientTransport({ command: process.execPath, args: json('mcp.json').mcpServers.fantasyarticles.args, cwd: dir, env: clean, stderr: 'pipe' });
  const client = new Client({ name: 'test', version: '1' });
  t.after(() => client.close());
  await client.connect(transport);
  return client;
}

test('every_manifest_has_the_package_version_and_an_existing_start_file', () => {
  const { version } = json('package.json');
  for (const f of ['.claude-plugin/plugin.json', 'plugin.json', 'gemini-extension.json']) {
    assert.equal(json(f).version, version, f);
    assert.equal(json(f).name, 'fantasyarticles', f);
  }
  for (const f of ['.claude-plugin/plugin.json', 'mcp.json', 'gemini-extension.json']) {
    const server = json(f).mcpServers.fantasyarticles;
    assert.equal(server.command, 'node');
    assert.ok(existsSync(join(ROOT, server.args[0].replace(/^\$\{[^}]+\}\//, ''))), f);
  }
  assert.ok(existsSync(join(ROOT, json('gemini-extension.json').contextFileName)));
  assert.equal(json('.claude-plugin/marketplace.json').plugins[0].source, './');
});

// Claude installs a plugin's packages only when both files list the same ones.
test('package_lock_lists_the_same_packages', () => {
  const pkg = json('package.json');
  const lock = json('package-lock.json').packages[''];
  assert.equal(lock.version, pkg.version);
  assert.deepEqual(lock.dependencies, pkg.dependencies);
  assert.deepEqual(lock.optionalDependencies, pkg.optionalDependencies);
});

test('keys_are_marked_secret', () => {
  assert.equal(json('.claude-plugin/plugin.json').userConfig.ai_key.sensitive, true);
  assert.equal(json('gemini-extension.json').settings.find((s) => s.envVar === 'AI_API_TOKEN').sensitive, true);
});

test('unfilled_settings_are_ignored', () => {
  const env = { SITE_URL: '', AI_API_TOKEN: '${user_config.ai_key}', OTHER: '' };
  dropUnfilled(env);
  assert.deepEqual(env, { OTHER: '' });
  assert.equal(packagesReady(temp0()), false);
});
function temp0() {
  const d = temp();
  writeFileSync(join(d, 'package.json'), '{"dependencies":{"missing-package":"1"}}');
  return d;
}

test('a_saved_key_never_goes_to_another_site', () => {
  const file = join(temp(), '.env');
  writeFileSync(file, 'SITE_URL=https://mine.test\nAI_API_TOKEN=secret\n');
  const other = { SITE_URL: 'https://other.test' };
  loadUserEnv(other, file);
  assert.equal(other.AI_API_TOKEN, undefined);
  const same = { SITE_URL: 'https://mine.test/' };
  loadUserEnv(same, file);
  assert.equal(same.AI_API_TOKEN, 'secret');
});

test('without_a_key_it_starts_and_says_how_to_finish', async (t) => {
  const dir = copyOfPlugin();
  const client = await connect(t, dir, { SITE_URL: '', AI_API_TOKEN: '${user_config.ai_key}' });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((x) => x.name), ['check_connection']);
  const { content } = await client.callTool({ name: 'check_connection', arguments: {} });
  assert.match(content[0].text, /NOT SET UP YET/);
  assert.match(content[0].text, /setup\.mjs" --app plugin --site/);
});

test('setup_saves_the_key_outside_the_plugin_and_the_plugin_uses_it', async (t) => {
  const dir = copyOfPlugin();
  const home = temp();
  const r = spawnSync(process.execPath, [join(dir, 'src', 'setup.mjs'), '--app', 'plugin', '--no-check', '--site', 'http://127.0.0.1:9', '--token', 'fa_test_key_1234567890'],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home } });
  assert.equal(r.status, 0, r.stderr);
  const file = join(home, '.fantasyarticles', '.env');
  assert.match(readFileSync(file, 'utf8'), /AI_API_TOKEN=fa_test_key_1234567890/);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o077, 0);
  assert.ok(!existsSync(join(dir, '.env')));

  const client = await connect(t, dir, {}, home);
  const names = (await client.listTools()).tools.map((x) => x.name);
  assert.ok(names.includes('create_post') && names.length > 20);
  assert.match(client.getInstructions(), /plugin page/);
  assert.doesNotMatch(client.getInstructions(), /npm run/);
  const upd = await client.callTool({ name: 'update_mcp', arguments: {} });
  assert.match(JSON.stringify(upd.content), /plugin page/);
});
