// The research tools with faked services: results, receipts, paid search and failures.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { registerResearch } from '../../src/research.mjs';
import { newArticleId, getArticle, receiptsOf } from '../../src/session.mjs';

const calls = [];
const REPLIES = [
  [/wikipedia\.org\/w\/api/, { query: { search: [{ title: 'Printing press', snippet: 'A <span>printing</span> press' }] } }],
  [/api\.openalex\.org/, { results: [{ title: 'Presses', doi: 'https://doi.org/10.1/x', publication_year: 1972, authorships: [{ author: { display_name: 'J. Moran' } }] }] }],
  [/api\.search\.brave/, { web: { results: [{ title: 'B', url: 'https://b.example/', description: 'x' }] } }],
  [/pageviews\/top/, { items: [{ articles: [{ article: 'Main_Page', views: 9 }, { article: 'Octopus', views: 500 }] }] }],
  [/onthisday/, { events: [{ year: 1926, text: 'Something began' }, { year: 1925, text: 'Not round' }] }],
  [/frankfurter/, { base: 'USD', date: '2026-12-22', rates: { EUR: 0.93545 } }],
];
const fakeFetch = async (url, opts) => {
  calls.push({ url: String(url), headers: opts.headers });
  if (/crossref/.test(url)) return new Response('busy', { status: 429 });
  const hit = REPLIES.find(([re]) => re.test(url));
  return new Response(JSON.stringify(hit ? hit[1] : {}), { status: hit ? 200 : 500 });
};
const fetchPage = async (url) => (url.includes('js-only') ? { ok: true, finalUrl: url, text: 'Loading' }
  : url.includes('blocked') ? { ok: false, reason: 'the page answered HTTP 403' }
    : { ok: true, finalUrl: url, text: `${'Intro text. '.repeat(900)}The press began in 1440 in Mainz.` });

const connect = async (opts) => {
  const server = new McpServer({ name: 't', version: '0' });
  registerResearch(server, { fetchPage, fetchImpl: fakeFetch, env: {}, ...opts });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(c);
  return client;
};
let mcp; let paid; let remote;
before(async () => { mcp = await connect({}); paid = await connect({ env: { BRAVE_SEARCH_API_KEY: 'secret-brave-key' } }); remote = await connect({ remote: true, env: { BRAVE_SEARCH_API_KEY: 'k' } }); });
after(() => Promise.all([mcp.close(), paid.close(), remote.close()]));
const call = async (c, name, args) => { const r = await c.callTool({ name, arguments: args }); const t = r.content[0].text; return { error: Boolean(r.isError), t, d: r.isError ? null : JSON.parse(t) }; };

test('research_returns_results_reports_problems_and_leaves_receipts', async () => {
  const id = newArticleId('article_of_the_day');
  const r = await call(mcp, 'research', { article_id: id, query: 'printing press', sources: ['wikipedia', 'openalex', 'crossref'] });
  assert.equal(r.d.results.wikipedia[0].url, 'https://en.wikipedia.org/wiki/Printing_press');
  assert.equal(r.d.results.openalex[0].type, 'scholarly');
  assert.match(r.d.problems.crossref, /busy/);
  assert.deepEqual(receiptsOf(getArticle(id)), { lookups: 2, kinds: ['encyclopedia', 'papers'], queries: 1, pages_opened: 0 });
});

test('research_needs_a_started_article', async () => {
  for (const [name, args] of [['research', { query: 'x y', sources: ['wikipedia'] }], ['find_trends', {}], ['read_source', { url: 'https://a.example/' }], ['market_data', { kind: 'exchange_rate' }]]) {
    assert.match((await call(mcp, name, { article_id: 'art_fake', ...args })).t, /start_article/, name);
  }
});

test('paid_search_needs_a_key_and_the_users_yes', async () => {
  const id = newArticleId('article_of_the_day');
  const ask = { article_id: id, query: 'press', sources: ['web_search'] };
  assert.match((await call(mcp, 'research', { ...ask, user_agreed_to_cost: true })).d.problems.web_search, /BRAVE_SEARCH_API_KEY/);
  const n = calls.length;
  assert.match((await call(paid, 'research', ask)).d.problems.web_search, /ask them first/);
  assert.equal(calls.length, n, 'nothing was sent');
  const yes = await call(paid, 'research', { ...ask, user_agreed_to_cost: true });
  assert.equal(yes.d.results.web_search.length, 1);
  assert.ok(!yes.t.includes('secret-brave-key'));
  // A remote user can't spend the server owner's key.
  const schema = (await remote.listTools()).tools.find((t) => t.name === 'research').inputSchema;
  assert.ok(!schema.properties.sources.items.enum.includes('web_search'));
});

test('read_source_opens_pages_and_finds_text', async () => {
  const id = newArticleId('article_of_the_day');
  const page = await call(mcp, 'read_source', { article_id: id, url: 'https://m.example/press' });
  assert.ok(page.d.next_offset > 0 && page.d.text.length <= 3300, 'one small part at a time');
  assert.match((await call(mcp, 'read_source', { article_id: id, url: 'https://m.example/press', find: 'mainz' })).d.parts[0], /1440 in Mainz/);
  for (const u of ['https://js-only.example/', 'https://blocked.example/']) assert.ok((await call(mcp, 'read_source', { article_id: id, url: u })).error, u);
  assert.equal(receiptsOf(getArticle(id)).pages_opened, 1, 'unreadable pages leave no receipt');
});

test('trends_and_market_data', async () => {
  const id = newArticleId('article_of_the_day');
  const t = (await call(mcp, 'find_trends', { article_id: id })).d;
  assert.deepEqual(t.most_read.map((x) => x.title), ['Octopus']);
  assert.ok(t.coming_anniversaries.every((x) => x.anniversary % 10 === 0));
  const m = (await call(mcp, 'market_data', { article_id: id, kind: 'exchange_rate', symbols: ['EUR'] })).d;
  assert.equal(m.as_of, '2026-12-22');
  assert.match(getArticle(id).data[0], /0\.93545/);
  assert.match((await call(mcp, 'market_data', { article_id: id, kind: 'fred', series: 'SP500' })).t, /FRED_API_KEY/);
});
