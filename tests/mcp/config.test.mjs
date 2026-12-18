// The site address lives in one place: app.baseURL in the site's .env (web/.env).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSiteUrl, readBaseUrl, DEFAULT_SITE_ENV_FILE } from '../../src/config.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mcp-config-'));
const envFile = (name, text) => {
  const f = join(dir, name);
  writeFileSync(f, text);
  return f;
};

test('default_points_at_the_sites_env', () => {
  assert.equal(DEFAULT_SITE_ENV_FILE, fileURLToPath(new URL('../../../web/.env', import.meta.url)));
});

test('reads_app_baseurl_in_every_format', () => {
  assert.equal(readBaseUrl(envFile('a.env', "CI_ENVIRONMENT = production\napp.baseURL = https://a.example/\n")), 'https://a.example');
  assert.equal(readBaseUrl(envFile('b.env', "app.baseURL = 'https://b.example/news/'\n")), 'https://b.example/news');
  assert.equal(readBaseUrl(envFile('c.env', 'app.baseURL="https://c.example"\n')), 'https://c.example');
  assert.equal(readBaseUrl(envFile('d.env', "#app.baseURL = https://old.example/\n  app.baseURL   =   https://d.example/   # live site\n")), 'https://d.example');
  assert.equal(readBaseUrl(envFile('e.env', 'app.baseURL = https://e.example/\r\n')), 'https://e.example');
});

test('missing_or_bad_value_is_null', () => {
  assert.equal(readBaseUrl(envFile('none.env', 'app.other = 1\n')), null);
  assert.equal(readBaseUrl(envFile('ftp.env', 'app.baseURL = ftp://x.example/\n')), null);
  assert.equal(readBaseUrl(envFile('empty.env', "app.baseURL = ''\n")), null);
  assert.equal(readBaseUrl(join(dir, 'does-not-exist.env')), null);
});

test('site_env_is_the_single_source', () => {
  const f = envFile('site.env', 'app.baseURL = https://one-place.example/\n');
  assert.deepEqual(resolveSiteUrl({ SITE_ENV_FILE: f }), { url: 'https://one-place.example', from: f });
});

test('site_url_is_only_an_override', () => {
  const f = envFile('site2.env', 'app.baseURL = https://one-place.example/\n');
  assert.deepEqual(resolveSiteUrl({ SITE_ENV_FILE: f, SITE_URL: ' https://other-copy.example/ ' }), { url: 'https://other-copy.example', from: 'SITE_URL' });
  assert.deepEqual(resolveSiteUrl({ SITE_ENV_FILE: f, SITE_URL: '   ' }), { url: 'https://one-place.example', from: f });
});

test('nothing_found_explains_where_to_set_it', () => {
  assert.throws(() => resolveSiteUrl({ SITE_ENV_FILE: join(dir, 'nope.env') }), /app\.baseURL.*nope\.env/s);
  assert.throws(() => resolveSiteUrl({ SITE_ENV_FILE: join(dir, 'nope.env'), SITE_URL: 'not a url' }), /SITE_URL/);
});

test('server_reads_address_from_site_env', () => {
  // No SITE_URL anywhere: the server must still find the address and only complain about the missing key.
  const server = fileURLToPath(new URL('../../src/server.mjs', import.meta.url));
  const f = envFile('srv.env', 'app.baseURL = https://from-site-env.example/\n');
  const r = spawnSync(process.execPath, [server], { encoding: 'utf8', env: { PATH: process.env.PATH, SITE_ENV_FILE: f, MCP_ENV_FILE: '/nonexistent/fa-mcp.env' }, timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /AI_API_TOKEN/);
  assert.doesNotMatch(r.stderr, /SITE_URL|app\.baseURL/);
});

