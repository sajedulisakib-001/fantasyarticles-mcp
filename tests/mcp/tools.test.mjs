import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createClient } from '../../src/client.mjs';
import { registerTools, TOOL_NAMES } from '../../src/tools.mjs';
import { verified } from '../helpers/verified.mjs';
import { createWorkFolder } from '../../src/workFolder.mjs';

const EXPORTS = mkdtempSync(join(tmpdir(), 'mcp-exp-'));

const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const TOKEN = 'test-token-0123456789abcdef0123456789';

let site;           // mock site
let siteUrl;
let requests = [];
let nextResponse = null;
let mcp;            // MCP client connected to our server

before(async () => {
  site = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      requests.push({ method: req.method, url: req.url, headers: req.headers, raw, body: safeJson(raw) });
      const { status, json } = nextResponse || { status: 200, json: { ok: true, data: { echo: true } } };
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(json));
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  siteUrl = `http://127.0.0.1:${site.address().port}`;

  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTools(server, createClient({ siteUrl, token: TOKEN }), { workFolder: createWorkFolder(null, { folders: [process.cwd(), EXPORTS] }) });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  mcp = new Client({ name: 'test-client', version: '0.0.0' });
  await mcp.connect(clientT);
});

after(async () => {
  await mcp.close();
  await new Promise((r) => site.close(r));
});

beforeEach(() => { requests = []; nextResponse = null; });

function safeJson(buf) { try { return JSON.parse(buf.toString('utf8')); } catch { return null; } }
const text = (result) => result.content.map((c) => c.text).join('\n');

test('tools_registered', async () => {
  const { tools } = await mcp.listTools();
  const expected = ['list_posts', 'get_post', 'create_post', 'update_post', 'upload_image', 'list_categories',
    'create_category', 'update_category', 'list_tags', 'create_tag', 'list_recent_comments', 'export_posts_csv',
    'get_content_insights', 'add_insight_note', 'check_connection', 'find_images', 'check_article', 'update_mcp'];
  assert.deepEqual(tools.map((t) => t.name).sort(), [...expected].sort());
  assert.deepEqual([...TOOL_NAMES].sort(), [...expected].sort());
  const create = tools.find((t) => t.name === 'create_post');
  assert.match(create.description, /draft/i);
  assert.ok(!tools.some((t) => /delete/i.test(t.name)));
});

test('sends_bearer_token', async () => {
  await mcp.callTool({ name: 'list_posts', arguments: {} });
  assert.equal(requests[0].headers.authorization, `Bearer ${TOKEN}`);
  assert.equal(requests[0].method, 'GET');
  assert.ok(requests[0].url.startsWith('/api/ai/v1/posts'));
});

test('list_posts_query', async () => {
  await mcp.callTool({ name: 'list_posts', arguments: { q: 'octo pus', status: 'draft', page: 2 } });
  const url = new URL(requests[0].url, siteUrl);
  assert.equal(url.searchParams.get('q'), 'octo pus');
  assert.equal(url.searchParams.get('status'), 'draft');
  assert.equal(url.searchParams.get('page'), '2');
});

test('create_post_sends_article_not_whole_page', async () => {
  nextResponse = { status: 201, json: { ok: true, data: { id: 6, status: 'draft' } } };
  const page = '<!DOCTYPE html><html><head><title>P</title></head><body><header><h1>T</h1></header><h2>Intro</h2><p>x</p><footer>f</footer></body></html>';
  const r = await mcp.callTool({ name: 'create_post', arguments: verified({ title: 'T', content: page, category_id: 3 }) });
  assert.ok(!r.isError, text(r));
  assert.equal(requests[0].body.content, '<h2>Intro</h2><p>x</p>');
});

test('update_post_sends_article_not_whole_page', async () => {
  nextResponse = { status: 200, json: { ok: true, data: { id: 6 } } };
  const r = await mcp.callTool({ name: 'update_post', arguments: verified({ id: 6, content: '<html><body><h1>A</h1><p>y</p></body></html>' }) });
  assert.ok(!r.isError, text(r));
  assert.equal(requests[0].body.content, '<h2>A</h2><p>y</p>');
});

test('create_post_maps_body', async () => {
  nextResponse = { status: 201, json: { ok: true, data: { id: 5, status: 'draft' } } };
  const r = await mcp.callTool({
    name: 'create_post',
    arguments: verified({ title: 'T', content: '<p>x</p>', category_id: 3, tags: ['a', 'b', 'c'], status: 1, user_id: 9 }),
  });
  assert.ok(!r.isError, text(r));
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].url, '/api/ai/v1/posts');
  const allowed = ['title', 'content', 'summary', 'category_id', 'tags', 'image_id', 'meta_title', 'meta_description', 'meta_keywords', 'slug', 'publish'];
  assert.ok(Object.keys(requests[0].body).every((k) => allowed.includes(k)), JSON.stringify(requests[0].body));
  assert.equal(requests[0].body.title, 'T');
  assert.equal(requests[0].body.meta_keywords, 'a, b, c', 'filled from the tags when nobody gave any');
  assert.match(text(r), /"id": 5/);
});

test('update_post_uses_patch', async () => {
  await mcp.callTool({ name: 'update_post', arguments: { id: 7, summary: 'S' } });
  assert.equal(requests[0].method, 'PATCH');
  assert.equal(requests[0].url, '/api/ai/v1/posts/7');
  assert.deepEqual(requests[0].body, { summary: 'S' });
});

test('api_error_is_tool_error', async () => {
  nextResponse = { status: 422, json: { ok: false, error: { code: 'validation_failed', message: 'Bad category' } } };
  const r = await mcp.callTool({ name: 'create_category', arguments: { name: 'X' } });
  assert.equal(r.isError, true);
  assert.match(text(r), /^validation_failed: Bad category/);
});

test('non_json_response_is_tool_error', async () => {
  nextResponse = { status: 200, json: null };
  const r = await mcp.callTool({ name: 'list_tags', arguments: {} });
  assert.equal(r.isError, true);
});

test('upload_local_rejects_gif', async () => {
  const r = await mcp.callTool({ name: 'upload_image', arguments: { file_path: fixture('sample.gif'), alt: 'An animated test image', credit: 'Test image' } });
  assert.equal(r.isError, true);
  assert.equal(requests.length, 0);
});

test('upload_local_rejects_fake_jpg', async () => {
  const r = await mcp.callTool({ name: 'upload_image', arguments: { file_path: fixture('fake.jpg'), alt: 'A fake test image', credit: 'Test image' } });
  assert.equal(r.isError, true);
  assert.equal(requests.length, 0);
});

test('upload_local_file_multipart', async () => {
  nextResponse = { status: 201, json: { ok: true, data: { id: 11 } } };
  const r = await mcp.callTool({ name: 'upload_image', arguments: { file_path: fixture('sample.jpg'), alt: 'Blue square', credit: 'Photo by the author' } });
  assert.ok(!r.isError, text(r));
  assert.equal(requests[0].url, '/api/ai/v1/images');
  assert.match(requests[0].headers['content-type'], /^multipart\/form-data/);
  assert.ok(requests[0].raw.includes(Buffer.from('name="alt"')));
});

test('upload_needs_exactly_one_source', async () => {
  const r = await mcp.callTool({ name: 'upload_image', arguments: {} });
  assert.equal(r.isError, true);
  assert.equal(requests.length, 0);
});

test('export_writes_file', async () => {
  const csv = '﻿"lang_id","title"\n1,"Hello, world"\n';
  nextResponse = { status: 200, json: { ok: true, data: { csv, rows: 1, warnings: ['w1'] } } };
  const out = join(mkdtempSync(join(EXPORTS, 'exp-')), 'posts.csv');
  const r = await mcp.callTool({ name: 'export_posts_csv', arguments: { post_ids: [1], output_path: out } });
  assert.ok(!r.isError, text(r));
  assert.equal(readFileSync(out, 'utf8'), csv);
  assert.match(text(r), /w1/);
  assert.match(text(r), /Bulk Post Upload/);
});

test('export_refuses_non_csv_path', async () => {
  const out = join(mkdtempSync(join(EXPORTS, 'exp-')), 'evil.sh');
  const r = await mcp.callTool({ name: 'export_posts_csv', arguments: { post_ids: [1], output_path: out } });
  assert.equal(r.isError, true);
  assert.equal(existsSync(out), false);
});

test('export_refuses_overwrite', async () => {
  const out = join(mkdtempSync(join(EXPORTS, 'exp-')), 'keep.csv');
  writeFileSync(out, 'original');
  nextResponse = { status: 200, json: { ok: true, data: { csv: 'new', rows: 1, warnings: [] } } };
  const r = await mcp.callTool({ name: 'export_posts_csv', arguments: { post_ids: [1], output_path: out } });
  assert.equal(r.isError, true);
  assert.equal(readFileSync(out, 'utf8'), 'original');
});

test('missing_env_exits_1', () => {
  const server = fileURLToPath(new URL('../../src/server.mjs', import.meta.url));
  const env = { PATH: process.env.PATH, SITE_ENV_FILE: join(tmpdir(), 'no-such-site.env'), MCP_ENV_FILE: '/nonexistent/fa-mcp.env' };
  const r = spawnSync(process.execPath, [server], { encoding: 'utf8', env, timeout: 10000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /app\.baseURL/);
});

test('list_posts_passes_lang_id', async () => {
  await mcp.callTool({ name: 'list_posts', arguments: { lang_id: 3 } });
  assert.equal(new URL(requests[0].url, siteUrl).searchParams.get('lang_id'), '3');
});
