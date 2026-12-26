// Images come only from find_images (open licences allowed for a site that earns money) or from a file the
// user gives, and always carry a credit. Openverse is faked; no network is used.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createClient } from '../../src/client.mjs';
import { registerTools } from '../../src/tools.mjs';
import { searchImages, creditFor, downloadSize } from '../../src/images.mjs';

const TOKEN = 'test-token-0123456789abcdef0123456789';
const fixture = (n) => fileURLToPath(new URL(`../fixtures/${n}`, import.meta.url));

const RESULTS = [
  { id: 'a', title: 'Octopus vulgaris', url: 'https://img.example/a.jpg', creator: 'Ann Diver', license: 'by-sa', license_version: '2.0',
    license_url: 'https://creativecommons.org/licenses/by-sa/2.0/', foreign_landing_url: 'https://flickr.example/a', width: 1600, height: 1200,
    filetype: 'jpg', source: 'flickr' },
  { id: 'b', title: 'NC photo', url: 'https://img.example/b.jpg', creator: 'X', license: 'by-nc', license_version: '4.0',
    license_url: 'https://creativecommons.org/licenses/by-nc/4.0/', foreign_landing_url: 'https://x.example/b', filetype: 'jpg' },
  { id: 'c', title: 'ND photo', url: 'https://img.example/c.jpg', creator: 'Y', license: 'by-nd', license_version: '4.0',
    license_url: 'https://creativecommons.org/licenses/by-nd/4.0/', foreign_landing_url: 'https://y.example/c', filetype: 'jpg' },
  { id: 'd', title: 'Old engraving', url: 'https://img.example/d.png', creator: '', license: 'pdm', license_version: '1.0',
    license_url: 'https://creativecommons.org/publicdomain/mark/1.0/', foreign_landing_url: 'https://museum.example/d', filetype: 'png' },
  { id: 'e', title: 'Animated', url: 'https://img.example/e.gif', creator: 'Z', license: 'cc0', license_version: '1.0',
    license_url: 'https://creativecommons.org/publicdomain/zero/1.0/', foreign_landing_url: 'https://z.example/e', filetype: 'gif' },
];
let openverseCalls = [];
const fakeOpenverse = async (url) => {
  openverseCalls.push(String(url));
  return new Response(JSON.stringify({ result_count: RESULTS.length, results: RESULTS }), { headers: { 'content-type': 'application/json' } });
};

test('credit_drops_hashtags_from_photo_titles', async () => {
  const tagged = async () => new Response(JSON.stringify({ results: [{ title: 'Octopus at Ponta #SCUBA #pictures #underwater', url: 'https://img.example/t.jpg',
    creator: 'Derek', license: 'by', license_version: '2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/',
    foreign_landing_url: 'https://flickr.example/t', filetype: 'jpg' }] }), { headers: { 'content-type': 'application/json' } });
  const [img] = await searchImages('octopus', { fetchImpl: tagged });
  assert.equal(img.credit, '"Octopus at Ponta" by Derek, CC BY 2.0');
  assert.equal(img.title, 'Octopus at Ponta');
});

test('search_keeps_only_commercial_reuse_licences', async () => {
  const imgs = await searchImages('octopus', { fetchImpl: fakeOpenverse });
  assert.deepEqual(imgs.map((i) => i.title), ['Octopus vulgaris', 'Old engraving']);
  const a = imgs[0];
  assert.equal(a.license, 'CC BY-SA 2.0');
  assert.equal(a.source_page, 'https://flickr.example/a');
  assert.match(a.credit, /Octopus vulgaris.*Ann Diver.*CC BY-SA 2\.0/);
  assert.match(a.image_ref, /^img_[A-Za-z0-9_-]{16,}$/);
  const openverseCall = openverseCalls.findLast((u) => u.includes('api.openverse.org'));
  assert.match(openverseCall, /api\.openverse\.org\/v1\/images\/\?.*q=octopus/);
  assert.match(openverseCall, /license=cc0%2Cpdm%2Cby%2Cby-sa|license=cc0,pdm,by,by-sa/);
});

// ---- tools ----
let site;
let requests = [];
let nextImageId = 50;
let mcp;
let remoteMcp;

async function connect(siteUrl, opts) {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTools(server, createClient({ siteUrl, token: TOKEN }), { manualDir: mkdtempSync(join(tmpdir(), 'fa-img-')), imagesFetch: fakeOpenverse, ...opts });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(c);
  return client;
}

before(async () => {
  site = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      let body = null;
      try { body = JSON.parse(raw.toString('utf8')); } catch { /* multipart */ }
      requests.push({ method: req.method, url: req.url, body, raw, type: req.headers['content-type'] });
      res.setHeader('Content-Type', 'application/json');
      res.statusCode = 201;
      res.end(JSON.stringify({ ok: true, data: { id: nextImageId++ } }));
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${site.address().port}`;
  mcp = await connect(url, {});
  remoteMcp = await connect(url, { remote: true });
});

after(async () => {
  await mcp.close();
  await remoteMcp.close();
  await new Promise((r) => site.close(r));
});

beforeEach(() => { requests = []; });

const text = (r) => r.content.map((c) => c.text).join('\n');
const json = (r) => JSON.parse(text(r));

test('find_images_tool_lists_licensed_images', async () => {
  const r = await mcp.callTool({ name: 'find_images', arguments: { query: 'octopus' } });
  assert.ok(!r.isError, text(r));
  const d = json(r);
  assert.equal(d.images.length, 2);
  assert.ok(d.images.every((i) => i.image_ref && i.license && i.credit && i.source_page));
  assert.match(d.next_step, /upload_image/);
});

test('upload_by_image_ref_sends_url_and_remembers_credit', async () => {
  const ref = json(await mcp.callTool({ name: 'find_images', arguments: { query: 'octopus' } })).images[0].image_ref;
  const r = await mcp.callTool({ name: 'upload_image', arguments: { image_ref: ref, alt: 'A common octopus on a reef' } });
  assert.ok(!r.isError, text(r));
  assert.deepEqual(requests[0].body, { url: 'https://img.example/a.jpg', alt: 'A common octopus on a reef' });
  const id = json(r).id;
  assert.match(creditFor(id).text, /Ann Diver.*CC BY-SA 2\.0/);
  assert.match(json(r).credit, /Ann Diver/);
});

test('unknown_image_ref_refused', async () => {
  const r = await mcp.callTool({ name: 'upload_image', arguments: { image_ref: 'img_made_up_0123456789abcdef', alt: 'Something here' } });
  assert.ok(r.isError);
  assert.match(text(r), /find_images/);
  assert.equal(requests.length, 0);
});

test('raw_url_no_longer_accepted', async () => {
  const r = await mcp.callTool({ name: 'upload_image', arguments: { url: 'https://example.com/random.jpg', alt: 'Random image' } });
  assert.ok(r.isError);
  assert.equal(requests.length, 0);
});

test('local_file_needs_a_credit', async () => {
  const noCredit = await mcp.callTool({ name: 'upload_image', arguments: { file_path: fixture('sample.jpg'), alt: 'Blue square' } });
  assert.ok(noCredit.isError);
  assert.match(text(noCredit), /credit/);
  assert.equal(requests.length, 0);
  const r = await mcp.callTool({ name: 'upload_image', arguments: { file_path: fixture('sample.jpg'), alt: 'Blue square', credit: 'Photo by the author' } });
  assert.ok(!r.isError, text(r));
  assert.equal(creditFor(json(r).id).text, 'Photo by the author');
});

test('remote_upload_is_image_ref_only', async () => {
  const tools = Object.fromEntries((await remoteMcp.listTools()).tools.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(tools.upload_image.inputSchema.properties).sort(), ['alt', 'article_id', 'caption', 'image_ref']);
  const ref = json(await remoteMcp.callTool({ name: 'find_images', arguments: { query: 'octopus' } })).images[1].image_ref;
  const r = await remoteMcp.callTool({ name: 'upload_image', arguments: { image_ref: ref, alt: 'An old engraving of an octopus' } });
  assert.ok(!r.isError, text(r));
});

// ---- Site unreachable: the chosen image is kept, the check still works, and the CSV carries the image address ----
test('offline_image_is_kept_checked_and_put_in_the_csv', async () => {
  const { readFileSync } = await import('node:fs');
  const { verified } = await import('../helpers/verified.mjs');
  const tmp = http.createServer();
  await new Promise((r) => tmp.listen(0, '127.0.0.1', r));
  const deadPort = tmp.address().port;
  await new Promise((r) => tmp.close(r));
  const dir = mkdtempSync(join(tmpdir(), 'fa-off-'));
  const offline = await connect(`http://127.0.0.1:${deadPort}`, { manualDir: dir });
  try {
    const [img] = json(await offline.callTool({ name: 'find_images', arguments: { query: 'octopus' } })).images;
    const up = await offline.callTool({ name: 'upload_image', arguments: { image_ref: img.image_ref, alt: 'An octopus' } });
    assert.ok(!up.isError, text(up));
    const data = json(up);
    assert.equal(data.offline, true);
    assert.ok(Number.isInteger(data.id) && data.id > 0);
    assert.ok(creditFor(data.id), 'check_article can find the credit');
    assert.match(data.note, /check_article/);

    const post = await offline.callTool({ name: 'create_post', arguments: verified({ title: 'Octopus hearts', content: '<p>Body text.</p>',
      category_id: 1, image_id: data.id }) });
    assert.equal(post.isError, true);
    const msg = text(post);
    assert.match(msg, /NOT POSTED/);
    assert.doesNotMatch(msg, /not in the CSV/);
    const file = msg.match(/saved it as (\S+\.csv)/)[1];
    const csv = readFileSync(file, 'utf8');
    assert.ok(csv.includes('https://img.example/a.jpg'), 'the CSV has the image address for Bulk Post Upload');
    assert.ok(csv.includes('Ann Diver'), 'and its credit');
  } finally {
    await offline.close();
  }
});

test('offline_image_is_uploaded_when_the_site_is_back', async () => {
  const { verified } = await import('../helpers/verified.mjs');
  const tmp = http.createServer();
  await new Promise((r) => tmp.listen(0, '127.0.0.1', r));
  const deadPort = tmp.address().port;
  await new Promise((r) => tmp.close(r));
  const offline = await connect(`http://127.0.0.1:${deadPort}`, {});
  let offlineId;
  try {
    const [img] = json(await offline.callTool({ name: 'find_images', arguments: { query: 'octopus' } })).images;
    offlineId = json(await offline.callTool({ name: 'upload_image', arguments: { image_ref: img.image_ref, alt: 'An octopus' } })).id;
  } finally {
    await offline.close();
  }
  // The same server process, site reachable again: create_post uploads the kept image first, then saves the post with its real id.
  const r = await mcp.callTool({ name: 'create_post', arguments: verified({ title: 'Octopus hearts', content: '<p>Body text.</p>',
    category_id: 1, image_id: offlineId }) });
  assert.ok(!r.isError, text(r));
  assert.deepEqual(requests.map((q) => `${q.method} ${q.url.replace(/^.*\/api\/ai\/v1/, '')}`), ['POST /images', 'POST /posts']);
  assert.equal(requests[0].body.url, 'https://img.example/a.jpg');
  assert.ok(requests[1].body.image_id < 1e9, 'the post uses the real image id from the site');
});

test('wikimedia_originals_use_a_standard_thumbnail_size', () => {
  const u = 'https://upload.wikimedia.org/wikipedia/commons/e/ef/Printing_Press-01ASD.jpg';
  assert.deepEqual(downloadSize(u, 4000, 3000), { url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ef/Printing_Press-01ASD.jpg/1280px-Printing_Press-01ASD.jpg', width: 1280, height: 960 });
  assert.equal(downloadSize(u, 1000, 800).url, u);
  assert.equal(downloadSize('https://live.staticflickr.com/1/a.jpg', 4000, 3000).width, 4000);
});
