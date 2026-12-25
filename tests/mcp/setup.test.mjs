// `npm run setup`: an AI agent (or a person) sets the MCP up in its own app with one command.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, cleanSite, upsertEnv, mergeJsonConfig, configCandidates, SERVER_PATH } from '../../src/setup.mjs';
import { connectionHelp } from '../../src/help.mjs';

const SETUP = fileURLToPath(new URL('../../src/setup.mjs', import.meta.url));
const GOOD = 'fa_good_key_0123456789abcdef';
let site;
let siteUrl;
let disabled = false;

before(async () => {
  site = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (disabled) { res.statusCode = 404; return res.end(JSON.stringify({ ok: false, error: { code: 'disabled', message: 'The AI API is disabled.' } })); }
    if (req.headers.authorization !== `Bearer ${GOOD}`) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, error: { code: 'unauthorized', message: 'Invalid API key.' } })); }
    res.end(JSON.stringify({ ok: true, data: { user: { id: 5, username: 'writer' }, permissions: ['read_content', 'create_posts'] } }));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  siteUrl = `http://127.0.0.1:${site.address().port}`;
});
after(() => new Promise((r) => site.close(r)));

const run = (args, env) => new Promise((resolve) => {
  const p = spawn(process.execPath, [SETUP, ...args], { env: { PATH: process.env.PATH, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (status) => resolve({ status, out }));
});

test('parse_args', () => {
  const a = parseArgs(['--site', 'https://x.example/', '--token', 't', '--app', 'cline,cursor', '--app', 'vscode']);
  assert.deepEqual(a.apps, ['cline', 'cursor', 'vscode']);
  assert.throws(() => parseArgs(['--app', 'notepad']), /Unknown app/);
  assert.throws(() => parseArgs(['--bogus']), /Unknown option/);
});

test('clean_site', () => {
  assert.equal(cleanSite('https://news.example/'), 'https://news.example');
  assert.equal(cleanSite(' https://news.example/blog/ '), 'https://news.example/blog');
  assert.equal(cleanSite('ftp://news.example'), null);
  assert.equal(cleanSite('not a url'), null);
});

test('upsert_env_keeps_other_lines', () => {
  const t = upsertEnv('# comment\n# SITE_URL=\nMANUAL_POST_DIR=/x\n', { SITE_URL: 'https://a.example', AI_API_TOKEN: 'k' });
  assert.equal(t, '# comment\nSITE_URL=https://a.example\nMANUAL_POST_DIR=/x\nAI_API_TOKEN=k\n');
});

test('merge_json_keeps_other_servers', async () => {
  const merged = JSON.parse(mergeJsonConfig('{"mcpServers":{"other":{"command":"x"}},"theme":"dark"}', 'cline'));
  assert.deepEqual(merged.mcpServers.other, { command: 'x' });
  assert.equal(merged.theme, 'dark');
  assert.deepEqual(merged.mcpServers.fantasyarticles.args, [SERVER_PATH]);
  const { nodeCommand } = await import('../../src/setup.mjs');
  assert.equal(merged.mcpServers.fantasyarticles.command, nodeCommand());
  assert.equal(merged.mcpServers.fantasyarticles.disabled, false);
  const vs = JSON.parse(mergeJsonConfig('', 'vscode'));
  assert.equal(vs.servers.fantasyarticles.type, 'stdio');
  assert.throws(() => mergeJsonConfig('{not json', 'cursor'));
});

test('cline_config_paths_per_system', () => {
  assert.match(configCandidates('cline', { home: '/Users/a', os: 'darwin' })[0],
    /Library\/Application Support\/Code\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json$/);
  assert.match(configCandidates('cline', { home: '/home/a', os: 'linux' })[0],
    /\.config\/Code\/User\/globalStorage\/saoudrizwan\.claude-dev\/settings\/cline_mcp_settings\.json$/);
  assert.match(configCandidates('cline', { home: 'C:\\Users\\a', os: 'win32', appData: 'C:\\Users\\a\\AppData\\Roaming' })[0],
    /Code.User.globalStorage.saoudrizwan\.claude-dev.settings.cline_mcp_settings\.json$/);
});

test('disabled_help_says_only_the_owner_can_fix_it', () => {
  assert.match(connectionHelp('disabled').join(' '), /Only the site owner/);
  assert.match(connectionHelp('forbidden_ip').join(' '), /\*/);
});

test('setup_end_to_end_checks_saves_and_registers', async () => {
  const home = mkdtempSync(join(tmpdir(), 'fa-home-'));
  const envFile = join(mkdtempSync(join(tmpdir(), 'fa-env-')), '.env');
  writeFileSync(envFile, 'MANUAL_POST_DIR=/keep/me\n');
  mkdirSync(join(home, '.cursor'), { recursive: true });
  writeFileSync(join(home, '.cursor', 'mcp.json'), '{"mcpServers":{"other":{"command":"x"}}}');
  const clinePath = configCandidates('cline', { home })[0];
  mkdirSync(dirname(dirname(clinePath)), { recursive: true }); // Cline installed, no MCP settings yet

  const r = await run(['--site', `${siteUrl}/`, '--token', GOOD, '--app', 'cursor,cline'], { HOME: home, MCP_ENV_FILE: envFile, APPDATA: join(home, 'AppData') });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Connected to .* as writer/);

  const env = readFileSync(envFile, 'utf8');
  assert.match(env, /^MANUAL_POST_DIR=\/keep\/me$/m);
  assert.match(env, new RegExp(`^SITE_URL=${siteUrl}$`, 'm'));
  assert.match(env, new RegExp(`^AI_API_TOKEN=${GOOD}$`, 'm'));
  if (process.platform !== 'win32') assert.equal(statSync(envFile).mode & 0o777, 0o600);

  const cursor = JSON.parse(readFileSync(join(home, '.cursor', 'mcp.json'), 'utf8'));
  assert.deepEqual(cursor.mcpServers.other, { command: 'x' });
  assert.deepEqual(cursor.mcpServers.fantasyarticles.args, [SERVER_PATH]);
  assert.ok(readdirSync(join(home, '.cursor')).some((f) => f.startsWith('mcp.json.bak-')), 'backup made');
  const cline = readFileSync(clinePath, 'utf8');
  assert.match(cline, /fantasyarticles/);
  assert.ok(!cline.includes(GOOD) && !readFileSync(join(home, '.cursor', 'mcp.json'), 'utf8').includes(GOOD), 'key never in app settings');
});

test('setup_refuses_bad_key_and_disabled_site_without_saving', async () => {
  const envFile = join(mkdtempSync(join(tmpdir(), 'fa-env-')), '.env');
  const bad = await run(['--site', siteUrl, '--token', 'fa_wrong', '--app', 'cursor'], { HOME: mkdtempSync(join(tmpdir(), 'fa-home-')), MCP_ENV_FILE: envFile });
  assert.equal(bad.status, 1);
  assert.match(bad.out, /unauthorized/);
  assert.equal(existsSync(envFile), false);
  disabled = true;
  try {
    const off = await run(['--site', siteUrl, '--token', GOOD], { HOME: mkdtempSync(join(tmpdir(), 'fa-home-')), MCP_ENV_FILE: envFile });
    assert.equal(off.status, 1);
    assert.match(off.out, /Only the site owner/);
  } finally {
    disabled = false;
  }
});

test('setup_without_flags_in_a_script_explains_what_is_missing', async () => {
  const r = await run([], { HOME: mkdtempSync(join(tmpdir(), 'fa-home-')), MCP_ENV_FILE: join(tmpdir(), 'fa-none', '.env') });
  assert.equal(r.status, 2);
  assert.match(r.out, /--site/);
});

test('node_command_prefers_the_stable_path_on_PATH', async () => {
  const { nodeCommand } = await import('../../src/setup.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'fa-bin-'));
  writeFileSync(join(dir, process.platform === 'win32' ? 'node.exe' : 'node'), '');
  assert.equal(nodeCommand({ PATH: `${dir}${process.platform === 'win32' ? ';' : ':'}/usr/bin` }), join(dir, process.platform === 'win32' ? 'node.exe' : 'node'));
  assert.equal(nodeCommand({ PATH: join(tmpdir(), 'fa-no-such-dir') }), process.execPath);
});

test('refused_or_missing_key_gives_the_agent_the_whole_command', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fa-env-'));
  const envFile = join(dir, '.env');
  const env = { HOME: mkdtempSync(join(tmpdir(), 'fa-home-')), MCP_ENV_FILE: envFile };
  const command = `cd "${dirname(dirname(SERVER_PATH))}" && npm run setup -- --site ${siteUrl} --app vscode`;
  const missing = await run(['--site', siteUrl, '--app', 'vscode'], env);
  assert.equal(missing.status, 2);
  assert.ok(missing.out.includes(command), missing.out);
  writeFileSync(envFile, 'AI_API_TOKEN=fa_old_key_of_another_site_123\n');
  const refused = await run(['--site', siteUrl, '--app', 'vscode'], env);
  assert.equal(refused.status, 1);
  assert.ok(refused.out.includes(command), refused.out);
  assert.match(refused.out, /NOT finished/);
  assert.doesNotMatch(refused.out, /fa_old_key/);
});

// Needs a real terminal, which python3 can provide.
const PTY = `
import os, pty, sys, time
pid, fd = pty.fork()
if pid == 0: os.execvp(sys.argv[2], sys.argv[2:])
out, keys, seen = b'', sys.argv[1].split(','), 0
while True:
    try: d = os.read(fd, 4096)
    except OSError: break
    if not d: break
    out += d
    if keys and out.count(b'then press Enter') > seen:
        seen += 1; time.sleep(0.3); os.write(fd, keys.pop(0).encode() + b'\\r')
sys.stdout.write(out.decode()); sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))`;
const hasPty = process.platform !== 'win32' && spawnSync('python3', ['-c', 'import pty, os; os.waitstatus_to_exitcode']).status === 0;

test('terminal_asks_for_a_new_key_when_the_saved_one_is_refused', { skip: !hasPty, timeout: 30000 }, async () => {
  for (const saved of ['fa_old_key_of_another_site_123', '']) {
    const envFile = join(mkdtempSync(join(tmpdir(), 'fa-env-')), '.env');
    writeFileSync(envFile, `SITE_DIR=../web\n${saved ? `AI_API_TOKEN=${saved}\n` : ''}`);
    const p = spawn('python3', ['-c', PTY, `fa_typed_wrong_1,${GOOD}`, process.execPath, SETUP, '--site', siteUrl],
      { env: { PATH: process.env.PATH, HOME: mkdtempSync(join(tmpdir(), 'fa-home-')), MCP_ENV_FILE: envFile }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const status = await new Promise((r) => p.on('close', r));
    assert.equal(status, 0, out);
    assert.match(out, /Connected to/);
    if (saved) assert.match(out, /saved here, so a new one is needed/);
    assert.ok(!out.includes(GOOD) && !out.includes('fa_typed_wrong_1'), 'the key must stay hidden');
    const text = readFileSync(envFile, 'utf8');
    assert.match(text, new RegExp(`^AI_API_TOKEN=${GOOD}$`, 'm'));
    assert.match(text, /^SITE_DIR=\.\.\/web$/m);
    assert.equal(text.match(/AI_API_TOKEN/g).length, 1);
  }
});
