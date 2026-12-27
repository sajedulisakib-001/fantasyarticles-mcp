// 27 December 2026: Wikipedia's search refused after 10 quick questions, so good websites stayed "little known" for good. The agent
// was told "13 more good sources" without a page to open, called save_article five times and gave up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerNotebook, stepOf } from '../../src/notebook.mjs';
import { registerResearch } from '../../src/research.mjs';
import { getArticle, newArticleId, recordSweep, sourcesNeeded } from '../../src/session.mjs';
import { rememberSitesIn, trustOf } from '../../src/trust.mjs';

const REGIONS = ['North America', 'Latin America', 'Middle East', 'Africa', 'South Asia', 'East and Southeast Asia', 'Oceania', 'Europe'];
async function setup(trust, minSources) {
  const server = new McpServer({ name: 't', version: '0' });
  const text = `${'Filler words that fill the page nicely for this test. '.repeat(8)}The bank in Lisbon closed its app on 21 December after an attack on its systems.`;
  const fetchPage = async (url) => ({ ok: true, text, finalUrl: url });
  registerResearch(server, { fetchPage, trust });
  registerNotebook(server, { client: { get: async () => ({ items: [] }) }, fetchPage, trust, report: async () => '', createPost: async () => ({}) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const it = new Client({ name: 't', version: '0' });
  await it.connect(c);
  const id = newArticleId('my_article', { minSources, start: { topic: 'Global Cyber Attacks on Banks', info: 'the most recent attacks in all countries' } });
  const a = getArticle(id);
  Object.assign(a.notes, { article_type: 'news', subject: 'technology', regions_searched: REGIONS.map((region) => ({ region, found: 'x' })) });
  recordSweep(id, [{ title: 'Bank cyberattack in Kenya', url: 'https://paper.example/kenya', date: '2026-12-20', countries: ['Kenya'] }], ['bank cyberattack']);
  return { a, id, call: async (name, args) => (await it.callTool({ name, arguments: { article_id: id, ...args } })).content[0].text };
}

test('a_website_whose_check_got_no_answer_is_asked_again_and_then_counts', async () => {
  let busy = true;
  const { a, id, call } = await setup(async () => (busy ? { level: 'unknown', why: 'its reputation could not be checked just now' } : { level: 'trusted', why: 'test' }));
  for (let i = 0; i < 5; i++) a.facts.push({ n: i + 1, url: `https://paper${i}.example/a`, quote: 'The bank closed its app on 21 December.', trust: { level: i % 2 ? 'weak' : 'unknown', why: 'its reputation could not be checked just now' } });
  assert.match(await call('next_step', {}), /5 more good source\(s\).*still being checked/);
  busy = false;
  assert.doesNotMatch(await call('next_step', {}), /more good source/);
  assert.equal(getArticle(id).facts.every((f) => f.trust.level === 'trusted'), true);
});

test('every_answer_names_the_next_page_to_open', async () => {
  const { call } = await setup(async (u) => (/small/.test(u) ? { level: 'weak', why: 'test' } : { level: 'trusted', why: 'test' }));
  const next = /DO NOW: call read_source with .*https:\/\/paper\.example\/kenya/;
  const early = await call('save_article', {});
  assert.match(early, /^NOT SAVED: save_article is step 8/);
  assert.match(early, next);
  assert.ok(early.length < 2000);
  const page = await call('read_source', { url: 'https://small.example/1' });
  const n = Number(page.match(/\[(\d+)\] The bank in Lisbon/)[1]);
  const kept = await call('save_notes', { keep: [{ url: 'https://small.example/1', sentence: n, why: 'the attack' }] });
  assert.match(kept, /small\.example is little known, so it does NOT count/);
  assert.match(kept, next);
  await call('read_source', { url: 'https://paper.example/kenya' });
  assert.match(await call('save_article', {}), /DO NOW: search with your app's own web search/);
});

test('a_high_number_of_sources_is_no_dead_end', () => {
  const a = getArticle(newArticleId('my_article', { minSources: 20 }));
  assert.equal(sourcesNeeded(a), 20);
  for (let i = 0; i < 25; i++) a.opened.add(`p${i}`);
  assert.equal(sourcesNeeded(a), 12);
  const b = getArticle(newArticleId('my_article', {}));
  for (let i = 0; i < 90; i++) b.opened.add(`p${i}`);
  assert.equal(sourcesNeeded(b), 5, 'the normal number never falls');
  assert.equal(stepOf(a).step, 1);
});

test('answers_about_websites_are_kept_in_a_file_but_missing_answers_are_not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sites-'));
  try {
    const file = join(dir, 'known-sites.json');
    rememberSitesIn(file);
    await trustOf('https://filed-paper.example/a', { fetchImpl: async () => new Response(JSON.stringify({ query: { searchinfo: { totalhits: 900 } } })) });
    await trustOf('https://silent.example/a', { fetchImpl: async () => { throw new Error('down'); } });
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(kept['filed-paper.example'].level, 'trusted');
    assert.equal(kept['silent.example'], undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a_planted_statement_is_always_wrong', async () => {
  const { trapFrom } = await import('../../src/review.mjs');
  // 18 and 19 used to turn back into themselves (18 x 0.4 + 11 = 18.2).
  for (const n of [...Array(120).keys()].map((i) => i + 1).concat([1999, 2026, '18.3', '18.33', '1,113'])) {
    for (let i = 0; i < 30; i++) {
      const text = `It happened to ${n} banks.`;
      assert.notEqual(trapFrom(text), text);
      assert.notEqual(trapFrom(text).match(/[\d.,]*\d/)[0].replace(/,/g, ''), String(n).replace(/,/g, ''));
    }
  }
});

test('a_linked_source_in_another_language_is_shown', async () => {
  const { proofLines } = await import('../../src/review.mjs');
  const facts = [{ url: 'https://a.pe/1', source: 4, quote: 'Interbank indicó que desconectó sus sistemas ante una amenaza.' }];
  const pages = [1, 2, 3].map((n) => ({ url: `https://b.com/${n}`, text: `The bank said it switched off services because of a threat number ${n}, and the bank is sorry.` }));
  const claim = 'The bank said it had switched off its own services because of a threat.';
  assert.ok(proofLines(claim, pages, { facts, cites: [4] }).some((l) => l.url === 'https://a.pe/1'));
  assert.equal(proofLines(claim, pages, { facts, cites: [4] }).length, 3);
  assert.ok(!proofLines(claim, pages, { facts, cites: [] }).some((l) => l.url === 'https://a.pe/1'));
});
