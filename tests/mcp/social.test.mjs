import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer, instructionsFor } from '../../src/mcpServer.mjs';
import { SOCIAL_TOOL_NAMES } from '../../src/social.mjs';
import { RULES } from '../../src/rules.mjs';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);
let site; let siteUrl; let mcp; let requests = []; let answers = {}; let drop = false; let pictureStatus = 200;
const picture = (id) => ({ id, post_id: 5, picture_url: `https://elsewhere.example/uploads/social/202612/social_5_${id}.jpg`, caption: 'C', facebook: { status: 'none' } });

before(async () => {
  site = http.createServer((req, res) => {
    const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => {
      const path = req.url.replace('/api/ai/v1', '');
      requests.push({ method: req.method, path, auth: req.headers.authorization, body: c.length ? JSON.parse(Buffer.concat(c)) : null });
      if (path.startsWith('/uploads/')) { res.writeHead(pictureStatus, { 'Content-Type': 'image/jpeg' }); return res.end(JPEG); }
      if (drop) return req.socket.destroy();
      const [status, json] = answers[`${req.method} ${path}`] || [404, { ok: false, error: { code: 'not_found', message: 'Unknown endpoint.' } }];
      res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json));
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  siteUrl = `http://127.0.0.1:${site.address().port}`;
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ siteUrl, token: 'tok', remote: true }).connect(b);
  mcp = new Client({ name: 't', version: '0' }); await mcp.connect(a);
});
after(async () => { await mcp.close(); await new Promise((r) => site.close(r)); });
beforeEach(() => { requests = []; answers = {}; drop = false; pictureStatus = 200; });

const call = (name, args) => mcp.callTool({ name, arguments: args });
const said = (r) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
const make = async (id) => { answers['POST /social'] = [201, { ok: true, data: picture(id) }]; return call('create_social_image', { post_id: 5, text: 'Honey **never spoils**.', caption: 'C' }); };
const publish = (id) => call('publish_social_image', { id, platforms: ['facebook'], user_approval: 'yes, post it' });
const outcome = (status) => [200, { ok: true, data: { id: 1, results: { facebook: { status, url: null, error: null } } } }];

test('social_tools_registered_with_honest_hints', async () => {
  const { tools } = await mcp.listTools();
  for (const n of SOCIAL_TOOL_NAMES) assert.ok(tools.some((t) => t.name === n), n);
  assert.equal(tools.find((t) => t.name === 'publish_social_image').annotations.destructiveHint, true);
});

test('create_shows_the_picture_from_the_own_site_without_the_key', async () => {
  const r = await make(1);
  assert.ok(!r.isError, said(r));
  assert.deepEqual(requests[0].body, { post_id: 5, text: 'Honey **never spoils**.', caption: 'C' });
  assert.equal(requests[1].path, '/uploads/social/202612/social_5_1.jpg');
  assert.equal(requests[1].auth, undefined);
  assert.equal(r.content.find((c) => c.type === 'image').mimeType, 'image/jpeg');
  assert.ok(said(r).includes(RULES.socialApproval.text));
});

test('picture_that_does_not_load_is_said', async () => {
  pictureStatus = 403;
  const r = await make(2);
  assert.ok(!r.isError); assert.ok(!r.content.some((c) => c.type === 'image')); assert.match(said(r), /ask the user to open picture_url/);
});

test('publish_needs_a_picture_shown_and_the_users_words', async () => {
  answers['POST /social/77/publish'] = outcome('published');
  assert.match(said(await publish(77)), /not shown in this session/);
  await make(3); requests = [];
  const r = await call('publish_social_image', { id: 3, platforms: ['facebook'] }).catch((e) => ({ isError: true, content: [{ type: 'text', text: e.message }] }));
  assert.ok(r.isError); assert.equal(requests.length, 0);
});

test('publish_after_looking_at_an_older_picture', async () => {
  answers['GET /social/9'] = [200, { ok: true, data: picture(9) }];
  await call('list_social_images', { id: 9 });
  answers['POST /social/9/publish'] = outcome('published');
  const r = await publish(9);
  assert.ok(!r.isError, said(r)); assert.deepEqual(requests.at(-1).body, { platforms: ['facebook'] });
});

test('each_outcome_says_what_to_do', async () => {
  await make(4);
  for (const [status, words] of [['published', /links in url/], ['processing', /once more in a minute/], ['failed', /word for word/], ['unknown', /Do not try again/]]) {
    answers['POST /social/4/publish'] = outcome(status);
    assert.match(said(await publish(4)), words);
  }
});

test('lost_connection_while_publishing_is_unclear_not_failed', async () => {
  await make(6); drop = true;
  const r = await publish(6);
  assert.ok(r.isError); assert.match(said(r), /not clear whether the picture was published/);
});

test('older_site_and_missing_permission_are_explained', async () => {
  assert.match(said(await call('create_social_image', { post_id: 5, text: 'x' })), /older than version 3\.3\.0/);
  answers['POST /social'] = [403, { ok: false, error: { code: 'forbidden', message: 'No.' } }];
  assert.match(said(await call('create_social_image', { post_id: 5, text: 'x' })), /My AI keys/);
  answers['POST /social'] = [404, { ok: false, error: { code: 'not_found', message: 'Post not found.' } }];
  assert.doesNotMatch(said(await call('create_social_image', { post_id: 5, text: 'x' })), /older than/);
});

test('rules_reach_every_agent', () => {
  for (const r of [RULES.socialTemplate, RULES.socialApproval]) {
    assert.ok(instructionsFor({ remote: true }).includes(r.text));
    assert.ok(readFileSync(new URL('../../playbook/article-of-the-day.md', import.meta.url), 'utf8').includes(r.text));
  }
});
