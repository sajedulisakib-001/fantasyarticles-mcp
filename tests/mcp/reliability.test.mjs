// Failures from real sessions: old code kept running after an update, and settings with made-up values.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { restartNotice, codeFingerprint } from '../../src/update.mjs';
import { isPlaceholderSite, isPlaceholderToken, dropPlaceholders } from '../../src/config.mjs';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));

test('restart_notice_only_when_the_code_on_disk_changed', () => {
  assert.equal(restartNotice(), null);
  const folder = mkdtempSync(join(tmpdir(), 'fa-code-'));
  mkdirSync(join(folder, 'src'));
  writeFileSync(join(folder, 'package.json'), '{"version":"1.0.0"}');
  writeFileSync(join(folder, 'src', 'a.mjs'), '1');
  const loaded = codeFingerprint(folder);
  assert.equal(restartNotice({ loaded, folder }), null);
  writeFileSync(join(folder, 'src', 'a.mjs'), '2');
  assert.match(restartNotice({ loaded, folder }), /RESTART NEEDED.*npm install.*restart the MCP server/);
});

test('placeholders_are_recognised_and_real_values_are_not', () => {
  for (const s of ['https://placeholder.example', 'https://your-site.example', 'https://example.com', 'https://yoursite.com']) assert.ok(isPlaceholderSite(s), s);
  for (const s of ['https://fantasyarticles.me', 'http://localhost:8080', 'https://site.test', 'http://127.0.0.1:9', '', undefined]) assert.ok(!isPlaceholderSite(s), String(s));
  for (const t of ['placeholder', 'fa_your_key', 'YOUR_API_KEY', '<their key>', 'your_token_here', 'changeme', '${AI_API_TOKEN}']) assert.ok(isPlaceholderToken(t), t);
  for (const t of ['fa_9f2KxPq7LmN3vB8sT1wZ', 'test-token-0123456789abcdef0123456789', '']) assert.ok(!isPlaceholderToken(t), t);
  const env = { SITE_URL: 'https://placeholder.example', AI_API_TOKEN: 'fa_9f2KxPq7LmN3vB8sT1wZ' };
  assert.deepEqual(dropPlaceholders(env), ['SITE_URL']);
  assert.deepEqual(Object.keys(env), ['AI_API_TOKEN']);
});

const start = (envText, extra) => {
  const file = join(mkdtempSync(join(tmpdir(), 'fa-env-')), '.env');
  writeFileSync(file, envText);
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, MCP_ENV_FILE: file, SITE_ENV_FILE: '/none', ...extra };
  return spawnSync(process.execPath, [join(SRC, 'server.mjs')], { env, input: '', encoding: 'utf8', timeout: 15000 });
};

test('server_ignores_placeholders_from_the_app_when_setup_saved_real_ones', () => {
  const r = start('SITE_URL=http://127.0.0.1:9\nAI_API_TOKEN=test-token-0123456789\n', { SITE_URL: 'https://placeholder.example', AI_API_TOKEN: 'placeholder' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /ignored the placeholder value of SITE_URL and AI_API_TOKEN/);
});

test('server_refuses_placeholders_when_nothing_real_is_saved', () => {
  const site = start('', { SITE_URL: 'https://placeholder.example', AI_API_TOKEN: 'placeholder' });
  assert.equal(site.status, 1);
  assert.match(site.stderr, /SITE_URL is a placeholder.*npm run setup/s);
  const key = start('SITE_URL=http://127.0.0.1:9\nAI_API_TOKEN=fa_your_key\n', {});
  assert.equal(key.status, 1);
  assert.match(key.stderr, /AI_API_TOKEN is a placeholder/);
});
