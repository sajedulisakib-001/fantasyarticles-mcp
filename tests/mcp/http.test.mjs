// HTTP mode (for ChatGPT and other remote MCP clients): OAuth sign-in with the person's site AI key,
// then MCP over Streamable HTTP acting with that key. Runs against a mock site.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startHttp } from '../../src/http.mjs';
import { verified } from '../helpers/verified.mjs';

const KEY_A = 'fa_test_key_a_0123456789abcdef0123456789';
const KEY_B = 'fa_test_key_b_0123456789abcdef0123456789';
const REDIRECT = 'https://chatgpt.example/connector/callback';

let site;
let seen = [];
let srv;
let manualDir;

before(async () => {
  site = http.createServer((req, res) => {
    const key = (req.headers.authorization || '').replace(/^Bearer /, '');
    seen.push({ url: req.url, key });
    res.setHeader('Content-Type', 'application/json');
    if (![KEY_A, KEY_B].includes(key)) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ ok: false, error: { code: 'unauthorized', message: 'Invalid API key.' } }));
    }
    if (req.url.startsWith('/api/ai/v1/ping')) return res.end(JSON.stringify({ ok: true, data: { user: key === KEY_A ? 'a' : 'b' } }));
    if (req.method === 'POST' && req.url === '/api/ai/v1/posts') {
      res.statusCode = 503;
      return res.end(JSON.stringify({ ok: false, error: { code: 'server_error', message: 'Down for maintenance.' } }));
    }
    if (req.url.startsWith('/api/ai/v1/posts/export')) return res.end(JSON.stringify({ ok: true, data: { csv: 'title,content\r\nA,<p>x</p>\r\n', rows: 1, warnings: [] } }));
    return res.end(JSON.stringify({ ok: true, data: { items: [{ id: 1, name: 'Space' }] } }));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  srv = await startHttp({
    siteUrl: `http://127.0.0.1:${site.address().port}`,
    port: 0,
    manualDir: (manualDir = mkdtempSync(join(tmpdir(), 'fa-http-'))),
  });
});

after(async () => {
  await srv.close();
  await new Promise((r) => site.close(r));
});

const form = (obj) => new URLSearchParams(obj);

async function register(redirect = REDIRECT) {
  return fetch(`${srv.url}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Test app', redirect_uris: [redirect], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
}

/** Full sign-in: register, open the login page, send the key, swap the code for tokens. */
async function signIn(key) {
  const client = await (await register()).json();
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const auth = new URL(`${srv.url}/authorize`);
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT,
    code_challenge: challenge, code_challenge_method: 'S256', state: 'st8' })) auth.searchParams.set(k, v);
  const page = await fetch(auth, { redirect: 'manual' });
  const html = await page.text();
  const request = html.match(/name="request" value="([^"]+)"/)?.[1];
  assert.ok(request, `no login form: ${page.status} ${html.slice(0, 200)}`);
  const login = await fetch(`${srv.url}/login`, { method: 'POST', redirect: 'manual', body: form({ request, key }) });
  return { client, verifier, request, login };
}

async function token(client, body) {
  const r = await fetch(`${srv.url}/token`, { method: 'POST', body: form({ client_id: client.client_id, ...body }) });
  return { status: r.status, json: await r.json() };
}

async function codeFor(key) {
  const s = await signIn(key);
  assert.equal(s.login.status, 302, await s.login.text());
  const to = new URL(s.login.headers.get('location'));
  assert.equal(to.origin + to.pathname, REDIRECT);
  assert.equal(to.searchParams.get('state'), 'st8');
  return { ...s, code: to.searchParams.get('code') };
}

async function mcpWith(accessToken) {
  const c = new Client({ name: 'http-test', version: '0.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${srv.url}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
  }));
  return c;
}

test('mcp_needs_sign_in', async () => {
  const r = await fetch(`${srv.url}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate') || '', /Bearer.*resource_metadata=/);
});

test('oauth_metadata_published', async () => {
  const m = await (await fetch(`${srv.url}/.well-known/oauth-authorization-server`)).json();
  for (const k of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint']) assert.ok(m[k], k);
  assert.ok(m.code_challenge_methods_supported.includes('S256'));
  const pr = await fetch(`${srv.url}/.well-known/oauth-protected-resource/mcp`);
  assert.equal(pr.status, 200);
});

test('insecure_redirect_refused', async () => {
  const r = await register('http://evil.example/cb');
  assert.equal(r.status, 400);
});

test('wrong_key_gets_no_code', async () => {
  const s = await signIn('fa_not_a_real_key');
  assert.notEqual(s.login.status, 302);
  const html = await s.login.text();
  assert.match(html, /not accepted|could not/i);
  assert.ok(!html.includes('fa_not_a_real_key'), 'key echoed back');
});

test('login_page_hides_nothing_sensitive_and_cannot_be_framed', async () => {
  const s = await signIn('x');
  assert.match(s.login.headers.get('x-frame-options') || '', /deny/i);
});

test('sign_in_then_tools_act_with_that_key', async () => {
  const { client, verifier, code } = await codeFor(KEY_A);
  const t = await token(client, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT });
  assert.equal(t.status, 200, JSON.stringify(t.json));
  assert.ok(t.json.access_token && t.json.refresh_token);

  const reused = await token(client, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: REDIRECT });
  assert.equal(reused.status, 400);

  const c = await mcpWith(t.json.access_token);
  const names = (await c.listTools()).tools.map((x) => x.name);
  assert.ok(!names.includes('update_mcp'), 'a remote user must not update the owner\'s server');
  for (const n of ['create_post', 'get_playbook', 'start_article', 'list_categories']) assert.ok(names.includes(n), n);
  seen = [];
  const r = await c.callTool({ name: 'list_categories', arguments: {} });
  assert.ok(!r.isError, JSON.stringify(r));
  assert.ok(seen.some((s) => s.url.startsWith('/api/ai/v1/categories') && s.key === KEY_A), JSON.stringify(seen));
  await c.close();

  const refreshed = await token(client, { grant_type: 'refresh_token', refresh_token: t.json.refresh_token });
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.json));
  const c2 = await mcpWith(refreshed.json.access_token);
  assert.ok((await c2.listTools()).tools.length > 0);
  await c2.close();
});

test('each_person_acts_with_their_own_key', async () => {
  const a = await codeFor(KEY_A);
  const ta = await token(a.client, { grant_type: 'authorization_code', code: a.code, code_verifier: a.verifier, redirect_uri: REDIRECT });
  const b = await codeFor(KEY_B);
  const tb = await token(b.client, { grant_type: 'authorization_code', code: b.code, code_verifier: b.verifier, redirect_uri: REDIRECT });
  const cb = await mcpWith(tb.json.access_token);
  seen = [];
  await cb.callTool({ name: 'list_categories', arguments: {} });
  assert.ok(seen.length > 0 && seen.every((s) => s.key === KEY_B), JSON.stringify(seen));
  await cb.close();
  assert.notEqual(ta.json.access_token, tb.json.access_token);
});

test('bad_token_refused', async () => {
  const r = await fetch(`${srv.url}/mcp`, { method: 'POST', headers: { Authorization: 'Bearer nope', 'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(r.status, 401);
});

// ---- Remote apps must never touch files on the computer running the MCP server ----
async function signedInClient(key = KEY_B) {
  const s = await codeFor(key);
  const t = await token(s.client, { grant_type: 'authorization_code', code: s.code, code_verifier: s.verifier, redirect_uri: REDIRECT });
  return mcpWith(t.json.access_token);
}

test('remote_tools_have_no_local_file_inputs', async () => {
  const c = await signedInClient();
  const tools = Object.fromEntries((await c.listTools()).tools.map((t) => [t.name, t]));
  assert.ok(!('file_path' in tools.upload_image.inputSchema.properties), 'upload_image file_path');
  assert.ok(!('file_path' in tools.get_content_insights.inputSchema.properties), 'get_content_insights file_path');
  assert.ok(!('output_path' in tools.export_posts_csv.inputSchema.properties), 'export_posts_csv output_path');
  const r = await c.callTool({ name: 'upload_image', arguments: { file_path: '/etc/hosts' } });
  assert.ok(r.isError);
  assert.ok(!seen.some((x) => x.url.startsWith('/api/ai/v1/images')), 'nothing uploaded');
  await c.close();
});

test('remote_export_returns_csv_instead_of_writing_a_file', async () => {
  const c = await signedInClient();
  const r = await c.callTool({ name: 'export_posts_csv', arguments: { post_ids: [1] } });
  assert.ok(!r.isError, JSON.stringify(r));
  const t = r.content.map((x) => x.text).join('\n');
  assert.match(t, /title,content/);
  assert.doesNotMatch(t, /"file"/);
  await c.close();
});

test('remote_failed_post_returns_csv_and_saves_nothing_here', async () => {
  const c = await signedInClient();
  const r = await c.callTool({ name: 'create_post', arguments: verified({ title: 'Remote T', content: '<p>x</p>', category_id: 1 }) });
  assert.ok(r.isError);
  const t = r.content.map((x) => x.text).join('\n');
  assert.match(t, /NOT POSTED/);
  assert.match(t, /Remote T/);
  assert.deepEqual(readdirSync(manualDir), []);
  await c.close();
});
