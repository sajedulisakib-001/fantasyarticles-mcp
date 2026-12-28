// Looking at, editing and placing images: the licence and credit follow the picture everywhere.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, realpathSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createClient } from '../../src/client.mjs';
import { registerTools } from '../../src/tools.mjs';
import { registerImageTools } from '../../src/imageTools.mjs';
import { imageInfo } from '../../src/images.mjs';
import { newArticleId } from '../../src/session.mjs';
import { createWorkFolder } from '../../src/workFolder.mjs';
import { verified } from '../helpers/verified.mjs';

const photo = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#357' } }).jpeg().toBuffer();
const openverse = async () => new Response(JSON.stringify({ results: [1, 2].map((n) => ({ title: `Reef ${n}`, url: `https://img.example/${n}.jpg`, creator: 'Ann', license: 'by-sa',
  license_version: '4.0', license_url: 'https://creativecommons.org/licenses/by-sa/4.0/', foreign_landing_url: `https://flickr.example/${n}`, filetype: 'jpg' })) }), { headers: { 'content-type': 'application/json' } });
const photo2 = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#a63' } }).jpeg().toBuffer();
const fetchFile = async (url) => (url.endsWith('.jpg') ? { ok: true, data: url.endsWith('2.jpg') ? photo2 : photo, type: 'image/jpeg' } : { ok: false, reason: 'no' });
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fa-work-')));
const ID = newArticleId('article_of_the_day');
const workFolder = createWorkFolder(null, { folders: [folder] });

let lose = false; let site; let posted = []; let mcp; let offline; let remote; let nextId = 7000;
const connect = async (siteUrl, isRemote = false) => {
  const server = new McpServer({ name: 't', version: '0' });
  registerTools(server, createClient({ siteUrl, token: 'test-token-0123456789' }), { workFolder, manualDir: folder, imagesFetch: openverse, remote: isRemote });
  registerImageTools(server, { fetchFile, workFolder, remote: isRemote });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(c);
  return client;
};
before(async () => {
  site = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks)); } catch { /* multipart */ }
      posted.push({ url: req.url, body });
      const id = nextId++;
      if (req.url.endsWith('/posts') && body) {
        const saved = lose ? { image_id: null, image_url: null, content: body.content.replace(/<img[^>]*>/g, '') } : { image_id: body.image_id, image_url: 'https://site.example/x.jpg', content: body.content };
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ ok: true, data: { id, ...saved } }));
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, data: { id, url_big: `https://site.example/${id}-big.jpg` } }));
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  mcp = await connect(`http://127.0.0.1:${site.address().port}`);
  remote = await connect(`http://127.0.0.1:${site.address().port}`, true);
  offline = await connect('http://127.0.0.1:1');
});
after(async () => { await Promise.all([mcp.close(), remote.close(), offline.close()]); await new Promise((r) => site.close(r)); });

const call = async (c, name, args) => { const r = await c.callTool({ name, arguments: args }); const t = r.content[0].text; let d; try { d = JSON.parse(t); } catch { d = {}; } return { error: Boolean(r.isError), t, d, image: r.content.find((x) => x.type === 'image') }; };
const refs = async (c) => (await call(c, 'find_images', { query: 'reef' })).d.images.map((i) => i.image_ref);

test('fetch_edit_upload_keeps_the_licence', async () => {
  const [ref] = await refs(mcp);
  const seen = await call(mcp, 'fetch_image', { article_id: ID, image_ref: ref, folder });
  assert.ok(seen.image, 'the agent gets the picture itself');
  assert.ok(seen.d.file_path.startsWith(join(folder, 'fantasyarticles-images', ID)), seen.t);
  assert.equal(seen.d.width, 2000);
  const edited = await call(mcp, 'edit_image', { article_id: ID, file_path: seen.d.file_path, ratio: '16:9', contrast: 1.1, title: 'Life on the reef & <beyond>', folder });
  assert.equal(edited.error, false, edited.t);
  assert.deepEqual([edited.d.width, edited.d.height], [1200, 675]);
  assert.deepEqual(edited.d.changes.slice(0, 2), ['cropped', 'contrast adjusted']);
  assert.match(edited.d.changes[2], /^title added \((overlay|panel|band|photo): /);
  assert.ok(existsSync(seen.d.file_path) && edited.d.file_path !== seen.d.file_path, 'the original is kept');
  // A copy under another name, claimed as the agent's own: the real credit still wins.
  const copy = join(folder, 'mine.jpg');
  writeFileSync(copy, readFileSync(edited.d.file_path));
  const up = await call(mcp, 'upload_image', { file_path: copy, alt: 'A coral reef', credit: 'Photo by the author' });
  assert.equal(up.d.credit, '"Reef 1" by Ann, CC BY-SA 4.0, edited');
  assert.match(up.d.html, /<figure><img src="https:\/\/site\.example\/\d+-big\.jpg" alt="A coral reef"><figcaption>.*creativecommons.*edited\.<\/figcaption>/);
  assert.equal(imageInfo(up.d.id).width, 1200);
});

test('upload_knows_whether_the_picture_was_looked_at', async () => {
  const [a, b] = await refs(mcp);
  await call(mcp, 'fetch_image', { article_id: ID, image_ref: a, folder });
  const seen = await call(mcp, 'upload_image', { image_ref: a, alt: 'A coral reef' });
  const unseen = await call(mcp, 'upload_image', { image_ref: b, alt: 'A coral reef' });
  assert.equal(imageInfo(seen.d.id).viewed, true);
  assert.equal(imageInfo(unseen.d.id).viewed, false);
});

test('edited_elsewhere_and_generated', async () => {
  const [ref] = await refs(mcp);
  const file = join(folder, 'canva.jpg');
  writeFileSync(file, await sharp(photo).negate().jpeg().toBuffer());
  assert.match((await call(mcp, 'upload_image', { file_path: file, alt: 'A coral reef', derived_from: ref })).d.credit, /Ann, CC BY-SA 4\.0, edited/);
  const gen = await call(mcp, 'upload_image', { file_path: file, alt: 'An idea of a reef', credit: 'made for this article', generated: true });
  assert.equal(gen.d.credit, 'AI-generated image (made for this article)');
  assert.equal(imageInfo(gen.d.id).generated, true);
});

test('remote_apps_see_images_but_never_touch_files', async () => {
  const names = (await remote.listTools()).tools.map((t) => t.name);
  assert.ok(!names.includes('edit_image') && !names.includes('design_featured_image'));
  const [ref] = await refs(remote);
  const seen = await call(remote, 'fetch_image', { article_id: ID, image_ref: ref });
  assert.ok(seen.image);
  assert.equal(seen.d.file_path, undefined);
});

test('offline_inside_images_go_to_the_csv_and_are_hosted_when_the_site_is_back', async () => {
  const [a, b] = await refs(offline);
  const top = (await call(offline, 'upload_image', { image_ref: a, alt: 'A coral reef' })).d;
  const inside = (await call(offline, 'upload_image', { image_ref: b, alt: 'Another reef', caption: 'It grows slowly.' })).d;
  const args = () => verified({ title: 'Reefs', content: `<p>Text.</p>${inside.html}`, category_id: 1, image_id: top.id });
  const post = await call(offline, 'create_post', args());
  const csv = readFileSync(post.t.match(/saved it as (\S+\.csv)/)[1], 'utf8');
  assert.match(csv.split('\n')[0], /meta_keywords,content_image_urls$/);
  assert.match(csv, /"https:\/\/img\.example\/2\.jpg"\n/);
  posted = [];
  const back = await call(mcp, 'create_post', args());
  assert.equal(back.error, false, back.t);
  const saved = posted.find((p) => p.url.endsWith('/posts')).body;
  assert.match(saved.content, /src="https:\/\/site\.example\/\d+-big\.jpg"/);
  assert.ok(!saved.content.includes('img.example'));
});

test('a_post_that_lost_its_images_is_reported', async () => {
  const [a, b] = await refs(mcp);
  const top = (await call(mcp, 'upload_image', { image_ref: a, alt: 'A coral reef' })).d;
  const inside = (await call(mcp, 'upload_image', { image_ref: b, alt: 'Another reef' })).d;
  const args = () => verified({ title: 'Reefs', content: `<p>Text.</p>${inside.html}`, category_id: 1, image_id: top.id });
  assert.deepEqual((await call(mcp, 'create_post', args())).d.images_in_post, { featured: true, inside_the_article: 1 });
  lose = true;
  const lost = (await call(mcp, 'create_post', args())).d;
  lose = false;
  assert.match(lost.IMAGE_PROBLEM, new RegExp(`featured image ${top.id} is not shown.*1 image\\(s\\) inside.*update_post`));
  assert.equal(lost.images_in_post, undefined);
});

test('apps_that_send_empty_options_can_edit_an_image', async () => {
  const { createMcpServer } = await import('../../src/mcpServer.mjs');
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' });
  await createMcpServer({ siteUrl: 'http://127.0.0.1:9', token: 'test-token-0123456789', manualDir: folder, folders: [folder] }).connect(a);
  await client.connect(b);
  const file = join(folder, 'own.jpg');
  writeFileSync(file, photo);
  // What Copilot in VS Code sent: every option, with an empty title.
  const args = { article_id: ID, file_path: file, folder, ratio: '16:9', width: 1200, brightness: 1, contrast: 1, saturation: 1, sharpen: true, title: '', title_position: 'bottom' };
  const r = await call(client, 'edit_image', args);
  assert.equal(r.error, false, JSON.stringify(r));
  assert.ok(existsSync(r.d.file_path));
  assert.equal((await call(client, 'edit_image', { ...args, format: null, ratio: '' })).error, false);
  for (const wrong of [{ title: 'x' }, { ratio: '5:1' }, { article_id: null }]) {
    assert.equal((await call(client, 'edit_image', { ...args, ...wrong })).error, true, JSON.stringify(wrong));
  }
  await client.close();
});

test('a_picture_the_site_cannot_download_is_sent_from_this_computer', async () => {
  const kinds = [];
  const picky = http.createServer((req, res) => {
    req.on('data', () => {}).on('end', () => {
      const file = /multipart/.test(req.headers['content-type']);
      kinds.push(file ? 'file' : 'url');
      res.statusCode = file ? 201 : 422;
      res.end(JSON.stringify(file ? { ok: true, data: { id: 9100, url: 'https://site.example/9100.jpg' } } : { ok: false, error: { code: 'validation_failed', message: 'The image could not be downloaded.' } }));
    });
  });
  await new Promise((r) => picky.listen(0, '127.0.0.1', r));
  const c = await connect(`http://127.0.0.1:${picky.address().port}`);
  try {
    const [first, second] = await refs(c);
    const up = (image_ref) => call(c, 'upload_image', { image_ref, alt: 'A reef with fish' });
    assert.equal((await up(first)).error, true, 'nothing saved here: the answer of the site is shown');
    await call(c, 'fetch_image', { article_id: ID, image_ref: second, folder });
    kinds.length = 0;
    const r = await up(second);
    assert.equal(r.error, false, r.t);
    assert.deepEqual(kinds, ['url', 'file']);
    assert.match(imageInfo(9100) && r.t, /CC BY-SA/);
  } finally {
    await c.close();
    picky.closeAllConnections();
    await new Promise((r) => picky.close(r));
  }
});

test('the_image_folder_is_never_put_inside_itself', async () => {
  const [ref] = await refs(mcp);
  const seen = await call(mcp, 'fetch_image', { article_id: ID, image_ref: ref, folder: join(folder, 'fantasyarticles-images') });
  assert.ok(seen.d.file_path.startsWith(join(folder, 'fantasyarticles-images', ID)), seen.d.file_path);
});

test('an_empty_search_of_one_source_points_to_all_sources', async () => {
  const server = new McpServer({ name: 't', version: '0' });
  registerTools(server, createClient({ siteUrl: 'http://127.0.0.1:1', token: 'test-token-0123456789' }), { manualDir: folder,
    imagesFetch: async () => new Response('{"results":[],"collection":{"items":[]}}', { headers: { 'Content-Type': 'application/json' } }) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(c);
  assert.match((await call(client, 'find_images', { query: 'relativity', source: 'nasa' })).d.next_step, /nasa alone.*without source/);
  await client.close();
});

const plan = { message: 'Coral reefs feed a quarter of all sea life', photos_show: 'A reef with fish, and a diver measuring the coral' };

test('the_featured_image_is_designed_from_two_photos_and_credits_both', async () => {
  const [a, b] = await refs(mcp);
  const one = await call(mcp, 'fetch_image', { article_id: ID, image_ref: a, folder });
  const two = await call(mcp, 'fetch_image', { article_id: ID, image_ref: b, folder });
  const r = await call(mcp, 'design_featured_image', { article_id: ID, plan, folder, title: 'Why reefs feed the sea', label: 'Earth', highlight: ['reefs'], options: 4,
    photos: [{ file_path: one.d.file_path, subject: [30, 20, 70, 90] }, { file_path: two.d.file_path, subject: [10, 10, 90, 90] }] });
  assert.equal(r.error, false, r.t);
  assert.ok(Buffer.byteLength(r.t) < 3900, `answer too long: ${Buffer.byteLength(r.t)}`);
  assert.ok(r.image, 'the agent sees the numbered sheet');
  assert.equal(r.d.options.length, 4);
  assert.equal(new Set(r.d.options.map((o) => o.layout)).size, 4, 'four different designs');
  for (const o of r.d.options) {
    assert.ok(o.file_path.startsWith(join(folder, 'fantasyarticles-images', ID)), o.file_path);
    const meta = await sharp(o.file_path).metadata();
    assert.deepEqual([meta.width, meta.height, meta.format], [1200, 675, 'jpeg']);
    if (o.contrast) assert.ok(parseFloat(o.contrast) >= 4.5, `${o.layout}: ${o.contrast}`);
  }
  assert.match(r.d.credit, /"Reef 1" by Ann.*edited; "Reef 2" by Ann.*edited/);
  const up = await call(mcp, 'upload_image', { file_path: r.d.options[0].file_path, alt: 'A coral reef with fish' });
  assert.match(up.d.credit, /Reef 1.*Reef 2/);
});

test('the_designer_checks_what_it_is_given', async () => {
  const [a] = await refs(mcp);
  const one = await call(mcp, 'fetch_image', { article_id: ID, image_ref: a, folder });
  const base = { article_id: ID, plan, folder, title: 'Why reefs feed the sea', photos: [{ file_path: one.d.file_path, subject: [30, 20, 70, 90] }] };
  const own = join(folder, 'own-reef.jpg');
  writeFileSync(own, await sharp(photo).negate().jpeg().toBuffer());
  for (const [wrong, why] of [
    [{ photos: [{ file_path: one.d.file_path, subject: [70, 20, 30, 90] }] }, /left, top, right, bottom/],
    [{ layout: 'duo' }, /needs 2 photos/],
    [{ layout: 'trio' }, /needs 3 photos/],
    [{ title: undefined, layout: 'overlay' }, /needs a title/],
    [{ plan: { message: 'short', photos_show: 'x' } }, /./],
    [{ photos: [{ file_path: 'reef.jpg', subject: [1, 1, 90, 90] }] }, /absolute/],
    [{ photos: [{ file_path: one.d.file_path.replace(/\.jpg$/, '.gif'), subject: [1, 1, 90, 90] }] }, /jpg/],
    [{ article_id: 'art_nope' }, /unknown article_id/],
  ]) {
    const r = await call(mcp, 'design_featured_image', { ...base, ...wrong });
    assert.equal(r.error, true, JSON.stringify(wrong));
    assert.match(r.t, why, r.t);
  }
  const mine = await call(mcp, 'design_featured_image', { ...base, photos: [{ file_path: own, subject: [5, 5, 95, 95] }], options: 1 });
  assert.equal(mine.error, false, mine.t);
  assert.match(mine.d.credit, /give upload_image a credit/);
  const plain = await call(mcp, 'design_featured_image', { ...base, title: undefined, options: 2 });
  assert.equal(plain.error, false, plain.t);
  assert.equal(plain.d.options[0].layout, 'photo', 'without a title the photo itself comes first');
});
