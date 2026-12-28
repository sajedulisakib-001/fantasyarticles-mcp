// The context-mode way inside this server: long answers are kept word for word, come back short with part markers,
// and the right part can be found again or read back exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../../src/mcpServer.mjs';
import { createKnowledge, keepKnowledgeIn, partsOf, PART } from '../../src/knowledge.mjs';

const work = realpathSync(mkdtempSync(join(tmpdir(), 'fa-kb-')));
async function connect(remote = false, siteUrl = 'http://127.0.0.1:9') {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ siteUrl, token: 'test-token-0123456789', manualDir: work, folders: [work], remote }).connect(a);
  const c = new Client({ name: 't', version: '0' }); await c.connect(b);
  const call = async (name, args) => (await c.callTool({ name, arguments: args })).content.map((x) => x.text || '').join('\n');
  return { c, call };
}
const readAll = (kb, id) => { let out = ''; let ref = id; for (let i = 0; ref && i < 500; i++) { const r = kb.read(ref); out += r.text; ref = r.next; } return out; };
const essay = (n) => Array.from({ length: n }, (_, i) => `## Part ${i}\n\nThe walrus number ${i} swims in cold water near island ${i * 7}. `
  + `${'Krill and clams are eaten in large amounts by every walrus herd. '.repeat(6)}Its tusk length is ${100 + i} centimetres.\n`).join('\n');

test('the_right_rule_is_found_in_the_guide', async () => {
  const { c, call } = await connect();
  for (const [q, expect] of [
    ['how many images does an article need', /2 to 4 in all/],
    ['can I download a picture with curl', /Never download a web image with curl/i],
    ['subject box for the featured image', /\[left, top, right, bottom\]/],
    ['minimum image width pixels', /600 pixels/],
    ['subjct boxx featurd image', /\[left, top, right, bottom\]/], // typos
  ]) {
    const r = JSON.parse(await call('search_knowledge', { query: q, limit: 3 }));
    assert.ok(r.results.some((x) => expect.test(x.text)), `${q}: ${r.results.map((x) => `${x.ref}/${x.section}`).join(', ')}`);
    assert.ok(Buffer.byteLength(JSON.stringify(r)) < 3900);
  }
  await c.close();
});

// A stand-in site with 60 posts: list_posts gives a long answer, the kind of material that is kept and shortened.
async function withSite(fn) {
  const posts = Array.from({ length: 60 }, (_, i) => ({ id: 100 + i, title: i === 41 ? 'Why octopuses have three hearts' : `Post ${i} about rivers and mountains`,
    status: 'draft', summary: `A short summary of post ${i} that says what readers will learn about the topic. `.repeat(2), url: `https://site.example/post-${i}` }));
  const site = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.url.startsWith('/api/ai/v1/posts') ? { ok: true, data: { items: posts, page: 1, has_more: false } } : { ok: false, error: { code: 'not_found', message: 'no' } }));
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  try { await fn(`http://127.0.0.1:${site.address().port}`); } finally { site.close(); site.closeAllConnections(); }
}
const size = (t) => Buffer.byteLength(t);

test('a_long_list_comes_back_short_and_reads_back_word_for_word', () => withSite(async (url) => {
  const disk = join(realpathSync(mkdtempSync(join(tmpdir(), 'fa-kbs-'))), 'knowledge');
  keepKnowledgeIn(disk);
  const { c, call } = await connect(false, url);
  keepKnowledgeIn(null);
  const whole = JSON.parse(await call('list_posts', { status: 'all' })); // fetched again below: the same text is kept once
  const short = await call('list_posts', { status: 'all' });
  assert.ok(size(short) < 3900, `still ${size(short)} bytes`);
  const d = JSON.parse(short);
  const source = d.kept?.match(/"(k[0-9a-f]{8})"/)?.[1];
  assert.ok(source && d.items.length < 60, short.slice(-300));
  const hit = JSON.parse(await call('search_knowledge', { query: 'octopus hearts', source })).results[0];
  assert.match(hit.text, /three hearts/); assert.match(hit.section, /octopuses/);
  let all = ''; let ref = source;
  for (let i = 0; ref && i < 50; i++) { const x = JSON.parse(await call('search_knowledge', { ref })); all += x.text; ref = x.next; }
  assert.equal(JSON.parse(all).items.length, 60);
  assert.equal(whole.kept, d.kept);
  assert.throws(() => readdirSync(disk), 'the site\'s own posts are never written to disk');
  // Rules and checks always come back whole.
  const guide = await call('get_playbook', { part: 'skills' });
  assert.ok(size(guide) > 3900 && !/Kept word for word/.test(guide));
  // Long tool descriptions are short now, and their full text reads back.
  const research = (await c.listTools()).tools.find((t) => t.name === 'research');
  assert.ok(research.description.length <= 560 && /search_knowledge ref "tool:research"/.test(research.description));
  assert.match(JSON.parse(await call('search_knowledge', { ref: 'tool:research' })).text, /^# research\n/);
  await c.close();
}));

test('a_remote_server_keeps_nothing_it_could_not_find_again', () => withSite(async (url) => {
  const { c, call } = await connect(true, url);
  const list = await call('list_posts', { status: 'all' });
  assert.ok(!/Kept word for word/.test(list) && JSON.parse(list).items.length === 60);
  assert.ok(JSON.parse(await call('search_knowledge', { query: 'how many images' })).results.length, 'the guide can still be searched');
  await c.close();
}));

test('parts_join_back_to_the_exact_text', () => {
  const json = JSON.stringify({ query: 'x', results: Array.from({ length: 40 }, (_, i) => ({ title: `Page ${i}`, quote: `"quoted" text ${i} `.repeat(20) })) });
  for (const t of [essay(30), json, 'ক'.repeat(5000), '😀'.repeat(3000), 'short']) {
    const parts = partsOf(t);
    assert.equal(parts.map(([a, e]) => t.slice(a, e)).join(''), t);
    assert.ok(parts.every(([a, e]) => e - a <= PART.max + 1));
  }
  const kb = createKnowledge();
  for (const t of [essay(30), json, 'ক'.repeat(5000), '😀'.repeat(3000)]) assert.equal(readAll(kb, kb.add('t', t)), t, 'lossless');
});

test('ranking_finds_lists_exact_codes_and_close_words', () => {
  const kb = createKnowledge();
  const research = kb.add('research', JSON.stringify({ query: 'octopus', results: Array.from({ length: 30 }, (_, i) => ({ title: `Page ${i}`, url: `https://x.example/${i}`,
    quote: i === 17 ? 'Octopuses have three hearts that pump blue blood.' : `Arms and suckers number ${i} help the animal feel the sea floor and taste prey.` })) }));
  const hit = kb.search('how many hearts does an octopus have', { source: research }).results[0];
  assert.match(hit.text, /three hearts/); assert.match(hit.section, /Page 17/);
  kb.add('launch', `${'Rockets fly. '.repeat(80)}The fifth flight was called IFT-5 and the booster was caught. ${'More rockets. '.repeat(80)}`);
  assert.match(kb.search('"IFT-5"').results[0].text, /IFT-5/);
  // Words that stand together beat the same words far apart.
  const far = kb.add('far', `Hearts are mentioned here. ${'Filler words about the sea and fish and boats. '.repeat(14)} The octopus lives alone.`);
  const near = kb.add('near', `${'Other words about weather and wind and clouds. '.repeat(14)} The octopus hearts beat slowly.`);
  const order = kb.search('octopus hearts').results.map((x) => x.ref.split('#')[0]);
  assert.ok(order.indexOf(near) >= 0 && (order.indexOf(far) < 0 || order.indexOf(near) < order.indexOf(far)), order.join());
  const none = kb.search('walrsu tusk');
  assert.deepEqual(none.results, []); // nothing about walruses kept yet
  assert.match(none.not_found, /walrsu, tusk/);
  const w = kb.add('walrus', essay(12));
  assert.match(kb.search('walrsu tusk length centimetres 105').results.map((x) => x.text).join(' '), /105 centimetres/);
  assert.equal(kb.add('walrus again', essay(12)), w, 'the same text is kept once');
});

test('memory_makes_room_and_pinned_texts_stay', () => {
  const kb = createKnowledge({ memory: 2e6 });
  const pin = kb.add('guide', 'pinned rule about hearts', { id: 'playbook:x', pinned: true });
  const first = kb.add('old', `first text ${'a b c '.repeat(1000)}`);
  for (let i = 0; i < 12; i++) kb.add(`big ${i}`, `filler ${i} `.repeat(30000));
  assert.ok(kb.has(pin) && !kb.has(first));
  assert.ok(kb.stats().kept_chars <= 2e6);
});

test('kept_answers_survive_a_restart_as_private_files', () => {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'fa-kbd-'))), 'knowledge');
  const id = createKnowledge({ folder: dir }).add('research (walrus)', essay(8));
  const f = join(dir, `${id}.z`);
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  writeFileSync(join(dir, 'k00000000.z'), 'broken'); // a damaged file is removed, never read as an answer
  const again = createKnowledge({ folder: dir });
  assert.match(again.search('tusk length 103').results[0].text, /103 centimetres/);
  assert.equal(readAll(again, id), essay(8));
  assert.deepEqual(readdirSync(dir).sort(), [`${id}.z`]);
});

test('the_short_version_keeps_the_main_points_of_every_part', () => {
  const kb = createKnowledge();
  const text = essay(40);
  const id = kb.add('walrus', text);
  const short = kb.brief(id, 'tusk');
  assert.ok(Buffer.byteLength(short) < 3900);
  const marks = [...short.matchAll(/^\[#(\d+)\]/gm)].map((m) => Number(m[1]));
  assert.ok(marks.length >= 5 && marks.at(-1) > 20, `marks ${marks}`);
  for (const n of marks) assert.ok(kb.read(`${id}#${n}`).text.length > 100);
});
