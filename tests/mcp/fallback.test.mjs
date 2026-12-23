// When the MCP cannot post to the site, it must save the article as a Bulk Post Upload CSV
// and tell the user to upload it by hand.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createClient } from '../../src/client.mjs';
import { registerTools } from '../../src/tools.mjs';
import { CSV_COLUMNS, toCsv } from '../../src/manual.mjs';
import { verified } from '../helpers/verified.mjs';

const SITE_DIR = fileURLToPath(new URL('../../../web', import.meta.url));
const TOKEN = 'test-token-0123456789abcdef0123456789';

let site;
let reply;   // what the mock site sends next: { status, body, type }
let manualDir;
let mcp;     // talks to a reachable (mock) site
let offline; // talks to a port nobody listens on

async function connect(siteUrl, dir) {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTools(server, createClient({ siteUrl, token: TOKEN }), { manualDir: dir });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const c = new Client({ name: 'test-client', version: '0.0.0' });
  await c.connect(clientT);
  return c;
}

before(async () => {
  site = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.writeHead(reply.status, { 'Content-Type': reply.type || 'application/json' });
      res.end(reply.body);
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));

  // A port that was open a moment ago and is now closed: connections are refused.
  const tmp = http.createServer();
  await new Promise((r) => tmp.listen(0, '127.0.0.1', r));
  const deadPort = tmp.address().port;
  await new Promise((r) => tmp.close(r));

  manualDir = mkdtempSync(join(tmpdir(), 'ai-manual-'));
  mcp = await connect(`http://127.0.0.1:${site.address().port}`, manualDir);
  offline = await connect(`http://127.0.0.1:${deadPort}`, manualDir);
});

after(async () => {
  await mcp.close();
  await offline.close();
  await new Promise((r) => site.close(r));
});

beforeEach(() => { reply = { status: 200, body: JSON.stringify({ ok: true, data: {} }) }; });

const text = (r) => r.content.map((c) => c.text).join('\n');
const csvFiles = () => readdirSync(manualDir).filter((f) => f.endsWith('.csv'));

// Reading the CSV the way the site does needs the php command; without it those checks are skipped.
const HAS_PHP = spawnSync('php', ['-v'], { encoding: 'utf8' }).status === 0;
const NO_PHP = 'php is not installed here, so the CSV is not read back the way the site reads it';

function readWithImporter(file) {
  const script = fileURLToPath(new URL('../php/read_csv.php', import.meta.url));
  const r = spawnSync('php', [script, SITE_DIR, file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

function savedFile(result) {
  const m = text(result).match(/saved it as (\S+\.csv)/);
  assert.ok(m, `no file path in: ${text(result)}`);
  return m[1];
}

const article = {
  title: 'Seven sea monsters, ranked',
  content: '<h2>One</h2><p>Krakens say "hi".</p>',
  summary: 'A ranking of the seven most famous sea monsters from old myths.',
  category_id: 4,
  tags: ['sea', 'myths', 'monsters'],
  meta_title: 'Sea monsters',
  meta_description: 'Seven sea monsters from old myths, ranked, with where each legend began.',
  meta_keywords: 'sea, monsters',
  slug: 'sea-monsters-ranked',
};

test('create_post_unreachable_saves_csv_and_says_post_manually', async (t) => {
  const before = csvFiles().length;
  const r = await offline.callTool({ name: 'create_post', arguments: verified(article) });
  assert.equal(r.isError, true);
  assert.match(text(r), /NOT POSTED/);
  assert.match(text(r), /Bulk Post Upload/);
  assert.match(text(r), /do not retry/i);
  assert.equal(csvFiles().length, before + 1);

  if (!HAS_PHP) return t.skip(NO_PHP);
  const [row] = readWithImporter(savedFile(r));
  assert.equal(row.title, article.title);
  assert.equal(row.content, article.content);
  assert.equal(row.summary, article.summary);
  assert.equal(row.category_id, '4');
  assert.equal(row.tags, 'sea,myths,monsters');
  assert.equal(row.slug, 'sea-monsters-ranked');
  assert.equal(row.meta_keywords, 'sea, monsters');
  assert.equal(row.post_format, 'article');
  assert.equal(row.lang_id, '1');
});

test('create_post_blocked_page_saves_csv', async (t) => {
  // e.g. the host answers with an HTML page (bot check, maintenance, login wall)
  reply = { status: 200, type: 'text/html', body: '<html><body>Checking your browser…</body></html>' };
  const r = await mcp.callTool({ name: 'create_post', arguments: verified(article) });
  assert.equal(r.isError, true);
  assert.match(text(r), /NOT POSTED/);
  if (!HAS_PHP) return t.skip(NO_PHP);
  assert.equal(readWithImporter(savedFile(r))[0].title, article.title);
});

test('create_post_server_error_and_auth_errors_save_csv', async () => {
  for (const [status, code] of [[404, 'disabled'], [403, 'forbidden_ip'], [500, 'server_error'], [403, 'forbidden'], [401, 'unauthorized'], [429, 'rate_limited']]) {
    reply = { status, body: JSON.stringify({ ok: false, error: { code, message: 'nope' } }) };
    const r = await mcp.callTool({ name: 'create_post', arguments: verified(article) });
    assert.equal(r.isError, true, code);
    assert.match(text(r), /NOT POSTED/, code);
    assert.match(text(r), new RegExp(code), code);
  }
});

test('create_post_validation_error_does_not_save_csv', async () => {
  const before = csvFiles().length;
  reply = { status: 422, body: JSON.stringify({ ok: false, error: { code: 'validation_failed', message: 'Bad category' } }) };
  const r = await mcp.callTool({ name: 'create_post', arguments: verified(article) });
  assert.equal(r.isError, true);
  assert.match(text(r), /^validation_failed: Bad category/);
  assert.doesNotMatch(text(r), /NOT POSTED/);
  assert.equal(csvFiles().length, before);
});

test('create_post_fallback_warns_about_image', async (t) => {
  const r = await offline.callTool({ name: 'create_post', arguments: verified({ ...article, image_id: 9 }) });
  assert.match(text(r), /image/i);
  if (!HAS_PHP) return t.skip(NO_PHP);
  assert.equal(readWithImporter(savedFile(r))[0].image_url, '');
});

test('csv_round_trips_tricky_text_through_the_importer', { skip: !HAS_PHP && NO_PHP }, async () => {
  const tricky = {
    title: 'Quotes "and" commas, ok',
    content: '<p>Line one\nLine two, with "quotes", a back\\slash, \\"escaped\\" and ending with a backslash\\</p>',
    summary: 'A summary with "quotes", commas, and it ends with a backslash \\',
    category_id: 2,
    tags: ['a,b', 'c', 'd'],
  };
  const r = await offline.callTool({ name: 'create_post', arguments: verified(tricky) });
  const [row] = readWithImporter(savedFile(r));
  assert.equal(row.title, tricky.title);
  assert.equal(row.content, tricky.content);
  assert.equal(row.summary.trimEnd(), tricky.summary.trimEnd());
});

test('csv_formula_guard', () => {
  const csv = toCsv([{ title: '=HYPERLINK("x")', content: '+cmd', summary: '-1 is fine', category_id: 1 }]);
  assert.ok(csv.startsWith('﻿' + CSV_COLUMNS.join(',')));
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.match(csv, /"'\+cmd"/);
  assert.match(csv, /"-1 is fine"/);
});

test('update_post_unreachable_says_edit_manually', async () => {
  const before = csvFiles().length;
  const r = await offline.callTool({ name: 'update_post', arguments: { id: 7, summary: 'New' } });
  assert.equal(r.isError, true);
  assert.match(text(r), /NOT SAVED/);
  assert.match(text(r), /Admin → Posts/);
  assert.equal(csvFiles().length, before);
});

test('upload_image_unreachable_keeps_the_image_and_the_csv_says_where_it_is', async () => {
  const file = fileURLToPath(new URL('../fixtures/sample.jpg', import.meta.url));
  const r = await offline.callTool({ name: 'upload_image', arguments: { file_path: file, alt: 'Blue square', credit: 'Photo by the author' } });
  assert.ok(!r.isError, text(r));
  const img = JSON.parse(text(r));
  assert.equal(img.offline, true);
  const post = await offline.callTool({ name: 'create_post', arguments: verified({ title: 'Blue', content: '<p>Body.</p>', category_id: 1, image_id: img.id }) });
  assert.match(text(post), /NOT POSTED/);
  assert.ok(text(post).includes(file), 'the message says where the image is, to add it by hand');
});

test('read_tool_unreachable_keeps_plain_error', async () => {
  const r = await offline.callTool({ name: 'list_categories', arguments: {} });
  assert.equal(r.isError, true);
  assert.match(text(r), /^network_error/);
});
