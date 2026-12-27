// The whole internet for every article, only trusted sites, and no country forgotten (28 December 2026: an agent asked for the
// latest attacks on banks got Wikipedia again and again).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { countriesIn } from '../../src/countries.mjs';
import { fitsSearch, isTimely, isWorldwide, newsSearch } from '../../src/newsSearch.mjs';
import { trustOf } from '../../src/trust.mjs';
import { quietRegions, registerResearch } from '../../src/research.mjs';
import { getArticle, newArticleId, receiptsOf, targetsFor } from '../../src/session.mjs';
import { isClean } from '../../src/sentences.mjs';
import { registerNotebook, stepOf, forgotten, toldTwice, unusedPages } from '../../src/notebook.mjs';

const now = new Date();
const daysAgo = (n) => new Date(now - n * 86400000).toUTCString();
const RSS = `<rss><channel><item><title><![CDATA[Portugal's largest bank shuts app after cyberattack]]></title><link>https://www.bbc.co.uk/news/a</link><pubDate>${daysAgo(5)}</pubDate><description>Lisbon &amp; more</description></item>
<item><title>Bank of Example hit by cyber-attack in Kenya</title><link>https://www.bbc.co.uk/news/b</link><pubDate>${daysAgo(9)}</pubDate></item>
<item><title>Old bank cyberattack in Japan</title><link>https://www.bbc.co.uk/news/old</link><pubDate>${daysAgo(900)}</pubDate></item><item><title>Football results</title><link>https://www.bbc.co.uk/news/c</link><pubDate>${daysAgo(1)}</pubDate></item></channel></rss>`;
const fakeFetch = async (url) => {
  const u = String(url);
  if (/hn\.algolia/.test(u)) return new Response(JSON.stringify({ hits: [{ title: 'Bank cyberattack stops payments in India', url: 'https://indianexpress.com/x', created_at: daysAgo(3) }] }));
  if (/wp-json/.test(u)) return new Response('no', { status: 503 });
  if (/thehackernews/.test(u)) return new Response(JSON.stringify({ feed: {} }));
  return new Response(RSS);
};

test('countries_are_recognised_by_name_and_people', () => {
  assert.deepEqual(countriesIn('Bangladeshi banks and a South Korean lender; French officials').map((c) => c.name).sort(), ['Bangladesh', 'France', 'South Korea']);
  assert.deepEqual(countriesIn('Michael Jordan visited the Indiana bank with a Thailand flag').map((c) => c.name), ['Thailand']);
  assert.deepEqual(countriesIn('no country here, just us and them'), []);
});

test('news_search_reads_feeds_keeps_what_fits_and_sorts_by_country', async () => {
  const r = await newsSearch(['bank cyberattack'], { fetchImpl: fakeFetch, days: 90 });
  assert.deepEqual(r.items.map((i) => i.title), ['Bank cyberattack stops payments in India', 'Portugal\'s largest bank shuts app after cyberattack', 'Bank of Example hit by cyber-attack in Kenya']);
  assert.deepEqual(r.items.map((i) => i.countries[0]), ['India', 'Portugal', 'Kenya']);
  assert.ok(r.failed.includes('securityweek.com'));
  assert.equal(fitsSearch({ title: 'Bank cyber attack' }, 'recent bank cyberattacks 2026'), true);
});

test('recent_and_worldwide_are_understood', () => {
  const user = { topic: 'Global Cyber Attacks on Banks', info: 'most recent attacks, cover all the countries' };
  assert.equal(isTimely(user) && isWorldwide(user), true);
  assert.equal(isTimely({ topic: 'Why the sky is blue' }), false);
  assert.equal(isTimely({ topic: 'Anything', type: 'news' }), true);
  assert.equal(isWorldwide({ topic: 'A bank in Portugal' }), false);
});

test('the_server_decides_which_site_is_trusted', async () => {
  const answers = (hits, born) => async (u) => new Response(JSON.stringify(/rdap/.test(u) ? { events: [{ eventAction: 'registration', eventDate: born }] } : { query: { searchinfo: { totalhits: hits } } }));
  assert.equal((await trustOf('https://www.reuters.com/a')).level, 'trusted');
  assert.equal((await trustOf('https://www.cisa.gov/a')).level, 'trusted');
  for (const u of ['https://www.dailymail.co.uk/a', 'https://me.blogspot.com/a', 'https://x.com/a']) assert.equal((await trustOf(u)).level, 'refused', u);
  assert.equal((await trustOf('https://www.known-paper.example/a', { fetchImpl: answers(3390) })).level, 'trusted');
  assert.equal((await trustOf('https://small-site.example/a', { fetchImpl: answers(12) })).level, 'weak');
  assert.equal((await trustOf('https://old-unknown.example/a', { fetchImpl: answers(0, '2009-01-01') })).level, 'weak');
  assert.equal((await trustOf('https://brand-new.example/a', { fetchImpl: answers(0, new Date(now - 30 * 86400000).toISOString()) })).level, 'refused');
  assert.equal((await trustOf('https://no-answer.example/a', { fetchImpl: async () => { throw new Error('down'); } })).level, 'unknown');
  assert.equal((await trustOf('https://no-answer.example/a', { fetchImpl: answers(500) })).level, 'trusted', 'a failed check is not remembered');
});

async function tools() {
  const server = new McpServer({ name: 't', version: '0' });
  const text = `${'Filler words that fill the page nicely for this test. '.repeat(8)}The bank in Lisbon closed its app on 21 December after an attack on its systems.`;
  const fetchPage = async (url) => ({ ok: true, text, finalUrl: url });
  const trust = async (url) => (/bad\.example/.test(url) ? { level: 'refused', why: 'test' } : /small\.example/.test(url) ? { level: 'weak', why: 'test' } : { level: 'trusted', why: 'test' });
  registerResearch(server, { fetchPage, fetchImpl: fakeFetch, trust });
  registerNotebook(server, { client: { get: async () => ({ items: [] }) }, fetchPage, trust, report: async () => '', createPost: async () => ({}) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const it = new Client({ name: 't', version: '0' });
  await it.connect(c);
  return async (name, args) => (await it.callTool({ name, arguments: args })).content[0].text;
}

test('a_worldwide_news_article_searches_the_web_and_forgets_no_country', async () => {
  const call = await tools();
  const id = newArticleId('my_article', { start: { topic: 'Global Cyber Attacks on Banks', info: 'the most recent attacks in all countries' } });
  let t = await call('save_notes', { article_id: id, article_type: 'news', subject: 'technology' });
  assert.match(t, /YOUR OWN WEB SEARCH/);
  assert.doesNotMatch(t, /"sources":\["wikipedia"/);
  const n = JSON.parse(await call('news_search', { article_id: id, queries: ['bank cyberattack'] }));
  assert.equal(n.by_country.length, 3);
  assert.ok(n.nothing_found_for.includes('Latin America') && !n.nothing_found_for.includes('Europe'));
  t = await call('next_step', { article_id: id });
  assert.match(t, /your own web search for North America, Latin America/);
  assert.match(t, /DO NOW: search with your app's own web search.*North America/s);
  await call('save_notes', { article_id: id, regions_searched: [{ region: 'North America', found: 'nothing' }] });
  assert.deepEqual(quietRegions(getArticle(id).sweep, getArticle(id).notes.regions_searched)[0], 'Latin America');
  // Pages from the agent's own search count, one for each website; refused sites don't.
  const before = receiptsOf(getArticle(id)).lookups;
  await call('read_source', { article_id: id, url: 'https://paper.example/1' });
  await call('read_source', { article_id: id, url: 'https://paper.example/2' });
  assert.match(await call('read_source', { article_id: id, url: 'https://bad.example/1' }), /^NOT A TRUSTED SOURCE: bad\.example/);
  assert.equal(receiptsOf(getArticle(id)).lookups, before + 1);
  const page = JSON.parse(await call('read_source', { article_id: id, url: 'https://small.example/1', find: 'Lisbon' }));
  assert.match(page.trust, /^weak/);
});

test('a_country_with_a_report_is_written_about_or_left_out_with_a_reason', () => {
  const facts = Array.from({ length: 6 }, (_, i) => ({ n: i + 1, url: `https://paper${i}.example/a`, quote: 'A quote.', trust: { level: 'trusted', why: 'x' } }));
  const a = { start: { topic: 'Global attacks on banks', info: 'latest, all countries' }, notes: { topic: 'Global attacks on banks', article_type: 'news', subject: 'technology', title: 't', focus_keyword: 'k', meta_title: 'm', meta_description: 'd', slug: 's', summary: 's', category_id: 1, tags: ['a', 'b', 'c'], terms: [],
    regions_searched: ['North America', 'Latin America', 'Middle East', 'Africa', 'South Asia', 'East and Southeast Asia', 'Oceania', 'Europe'].map((region) => ({ region, found: 'x' })) },
  targets: { sources: 5, sites: 4, lookups: 1, kinds: 1, imagesMin: 1 }, facts, images: [{ id: '1' }], lookups: [{ kind: 'web', query: 'a' }], opened: new Set(), few_posts: true,
  sweep: { countries: { Portugal: [{ title: 'Bank in Lisbon' }], France: [{ title: 'French blood banks' }], Kenya: [{ title: 'Kenyan lender' }] } }, sections: { intro: { heading: '', html: '<p>In Portugal a bank closed its app.</p>' } } };
  const need = () => stepOf(a).need.join(' | ');
  assert.equal(stepOf(a).step, 5);
  assert.match(need(), /these countries.*France \("French blood banks"\), Kenya/);
  assert.doesNotMatch(need(), /Portugal \(/);
  assert.match(need(), /this article needs 1500/, 'the whole world needs a long article, also as news');
  a.notes.left_out = [{ country: 'France', why: 'blood banks, not money banks' }];
  a.sections['1'] = { heading: 'Africa?', html: '<p>A Kenyan lender lost money.</p>' };
  assert.doesNotMatch(need(), /these countries/);
  facts.forEach((f) => { f.trust = { level: 'weak', why: 'x' }; });
  assert.equal(stepOf(a).step, 2, 'little-known sites do not count');
});

test('menu_text_is_not_a_clean_sentence', () => {
  assert.equal(isClean('The bank closed its app on 21 December.'), true);
  for (const t of ['Story continues below. Go Ad Lite Home india PREMIUM Pune cyber fraud', 'cyber-attack warning Image source, Getty Images By A B Published 24 December 2026 Some Canadians left.', '2026 Email This Subscribe to Newsletter Article 0 Comments Redsys said so.']) assert.equal(isClean(t), false, t);
});

// 27 December 2026: 29 quotes from 8 trusted websites were not enough, because "one more kind of lookup" was missing, while the
// next call the server gave could never bring one.
test('enough_trusted_quotes_from_web_searches_alone_finish_the_research', () => {
  const facts = Array.from({ length: 8 }, (_, i) => ({ n: i + 1, url: `https://paper${i}.example/a`, quote: 'The bank closed its app in Portugal.', trust: { level: 'trusted', why: 'x' } }));
  const a = { start: {}, notes: { topic: 'How banks stop thieves', article_type: 'explainer', subject: 'technology' }, targets: targetsFor({ effort: 'maximum' }), facts, images: [], sections: {}, opened: new Set(), lookups: facts.map((f) => ({ kind: 'web', query: f.url })) };
  assert.equal(stepOf(a).step, 3, stepOf(a).need.join('; '));
  assert.doesNotMatch(stepOf({ ...a, facts: [] }).need.join(' '), /kind|lookup/);
});

test('news_search_forgives_long_searches', () => {
  const item = { title: 'Portugal\'s largest bank shuts app after cyberattack' };
  for (const q of ['bank cyber attack', 'global bank cyberattack incidents 2026', 'major bank cyber attacks December 2026 overview']) assert.equal(fitsSearch(item, q), true, q);
  assert.equal(fitsSearch({ title: 'Football bank holiday' }, 'bank cyberattack'), false);
  assert.equal(isTimely({ topic: 'Global Cyber Attacks on Banks', angle: 'attacks on banks worldwide in ' + now.getFullYear() }), true);
  assert.equal(isTimely({ topic: 'The iPhone, 2007 to ' + now.getFullYear(), type: 'history' }), false);
});

// The bank article left out Portugal's largest bank with "Only a headline was seen; the full page was not read".
test('an_unread_report_is_no_reason_to_leave_a_country_out', () => {
  const url = 'https://news.example/portugal';
  const a = { start: {}, notes: { topic: 'Cyber attacks on banks worldwide', article_type: 'news', subject: 'technology', left_out: [{ country: 'Portugal', why: 'Only a headline was seen; the full page was not read, so no claim is made.' }] }, targets: targetsFor({}), sweep: { countries: { Portugal: [{ title: "Portugal's largest bank shuts app", url }] } }, opened: new Set(), facts: [], images: [], sections: { 1: { html: '<p>Kenya</p>' } }, lookups: [] };
  assert.deepEqual(forgotten(a), ['Portugal']);
  assert.deepEqual(forgotten({ ...a, tried: ['news.example/portugal'] }), ['Portugal'], 'one refused page is not enough: search for the country first');
  const searched = { countries: a.sweep.countries, queries: ['Portugal bank cyberattack'] };
  assert.deepEqual(forgotten({ ...a, sweep: searched, tried: ['news.example/portugal'] }), []);
  // The bank's home page had been opened, and The Independent's report about the attack had not.
  const more = { ...searched, countries: { Portugal: [{ title: 'x', url: 'https://www.cgd.pt/' }, { title: 'y', url }] } };
  const why = "The only page opened was the bank's public homepage, which does not describe any attack, so it cannot be used";
  assert.deepEqual(forgotten({ ...a, sweep: more, tried: ['cgd.pt'], notes: { ...a.notes, left_out: [{ country: 'Portugal', why }] } }), ['Portugal']);
  assert.deepEqual(forgotten({ ...a, notes: { ...a.notes, left_out: [{ country: 'Portugal', why: 'The report is about a football club, not a bank.' }] } }), []);
});

test('blood_banks_are_no_banks', () => {
  assert.equal(fitsSearch({ title: 'French blood banks hacked in latest cyber-attack on Europe' }, 'banks cyber attack'), false);
  assert.equal(fitsSearch({ title: 'French blood banks hacked in cyber-attack' }, 'blood banks cyber attack'), true);
});

// The second bank article had read about Portugal, France and Spain, promised Spain in its summary, and wrote about none of them.
test('a_country_with_kept_proof_or_a_promise_in_the_summary_is_in_the_text', () => {
  const fact = (n, quote) => ({ n, url: `https://news${n}.example/a`, quote, trust: { level: 'trusted', why: 'x' } });
  const a = { start: {}, notes: { topic: 'Cyber attacks on banks worldwide', article_type: 'news', subject: 'technology', left_out: [{ country: 'Portugal', why: 'The page could not be opened.' }] }, targets: targetsFor({}), sweep: { countries: {}, queries: ['Portugal bank'] }, opened: new Set(), images: [], lookups: [], sections: { 1: { html: '<p>Kenya lost money.</p>' } },
    facts: [fact(1, 'The largest bank of Portugal suspended its website after the attack.'), fact(2, 'Spain, Italy, France, Greece and Malta reported incidents.')] };
  assert.deepEqual(forgotten(a), ['Portugal']);
  assert.deepEqual(forgotten({ ...a, notes: { ...a.notes, left_out: [{ country: 'Portugal', why: 'The report is about a football club.' }] } }), []);
  assert.deepEqual(forgotten({ ...a, sections: { 1: { html: '<p>Portugal closed its largest bank app.</p>' } } }), []);
  assert.deepEqual(forgotten({ ...a, notes: { ...a.notes, left_out: [{ country: 'Portugal', why: 'The figures in this report could not be matched to the source text, so it is left out.' }] } }), ['Portugal']);
  const cgd = { ...a, facts: [fact(1, 'CGD said on Monday that it had suspended its website and app.')], sweep: { countries: { Portugal: [{ title: 'x', url: 'https://news1.example/a' }] }, queries: ['Portugal bank'] } };
  assert.deepEqual(forgotten({ ...cgd, opened: new Set(['news1.example/a']) }), ['Portugal'], 'the sentence names only the bank');
});

// Kenya's 6.48 million shillings were proven and vanished from the article: the sentence named no country.
test('a_kept_report_is_used_or_removed_in_a_worldwide_article', () => {
  const fact = (n, quote) => ({ n, url: `https://news${n}.example/a`, quote });
  const a = { start: {}, notes: { topic: 'Cyber attacks on banks worldwide', article_type: 'news', subject: 'technology' }, targets: targetsFor({}), opened: new Set(), images: [], lookups: [],
    facts: [fact(1, 'The bank closed its app on Monday.'), fact(2, 'A bank lost Kshs6.48 million within 17 minutes.'), fact(3, 'The bank closed its app on Monday.')], sections: { 1: { html: '<p>An app was closed. [source 1]</p>' } } };
  assert.deepEqual(unusedPages(a).map((s) => s.url), ['https://news2.example/a']);
  assert.deepEqual(unusedPages({ ...a, notes: { ...a.notes, topic: 'How a bank vault works', article_type: 'explainer' } }), []);
});

// "The report is about an electricity company" was true for one of four South Korean reports; three were about the banks.
test('every_report_about_the_subject_is_opened_before_a_country_is_left_out', () => {
  const l = [{ title: 'Data breach at South Korean electric company', url: 'https://a.example/1' }, { title: 'AI agents used in cyberattacks on South Korean banks', url: 'https://b.example/2' }];
  const a = { start: {}, notes: { topic: 'Cyber attacks on banks worldwide', article_type: 'news', subject: 'technology', left_out: [{ country: 'South Korea', why: 'The report is about an electricity company, not a bank.' }] }, targets: targetsFor({}), opened: new Set(['a.example/1']), images: [], lookups: [], facts: [], sections: { 1: { html: '<p>Kenya</p>' }, faq: { html: '<p>In South Korea too.</p>' } }, sweep: { countries: { 'South Korea': l }, queries: ['bank cyberattack'] } };
  assert.deepEqual(forgotten(a), ['South Korea']);
  assert.deepEqual(forgotten({ ...a, opened: new Set(['b.example/2']) }), [], 'the electricity report needs no reading');
});

test('no_section_is_told_twice', () => {
  const a = { sections: { 1: { heading: 'What should customers do now?', html: '<p>Wait.</p>' }, 2: { heading: 'Ghana', html: '<p>GH¢22.5 million, then GH¢209.7 million in 2026.</p>' }, 3: { heading: 'What should customers do now', html: '<p>Call.</p>' }, 4: { heading: 'Losses', html: '<p>From 22.5 to 209.7 million.</p>' }, 5: { heading: 'Spain', html: '<p>In 2026: 397,000 cards.</p>' } } };
  assert.deepEqual(toldTwice(a), [['1', '3'], ['2', '4']]);
});
