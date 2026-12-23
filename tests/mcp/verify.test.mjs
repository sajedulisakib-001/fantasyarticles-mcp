// Articles reach the site only after check_article verified them: real sources that contain the quoted text,
// a licensed image with credit, skills declared, not a repeat. create_post/update_post refuse anything else.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createClient } from '../../src/client.mjs';
import { registerTools } from '../../src/tools.mjs';
import { registerPlaybook } from '../../src/playbook.mjs';
import { rememberCredit, ownCredit } from '../../src/images.mjs';
import { recordLookup, recordOpened, recordData, newArticleId } from '../../src/session.mjs';

const TOKEN = 'test-token-0123456789abcdef0123456789';
const PAGES = {
  'https://science.example/octopus': '<html><body><p>Octopuses have three hearts and blue blood, researchers said.</p><p>Updated ' + new Date().getFullYear() + '</p></body></html>',
  'https://museum.example/cephalopods': '<p>An octopus can taste with the suckers on its arms – a “chemotactile” sense.</p>',
  'https://uni.example/brains': '<div>About two-thirds of an octopus&#8217;s neurons are in its arms.</div><i>' + new Date().getFullYear() + '</i>',
  'https://aquarium.example/care': '<p>Aquarium keepers say octopuses recognise individual people by sight.</p>',
  'https://seamuseum.org/history': '<p>Sailors told stories about giant octopuses for hundreds of years, from 1851 to 1927.</p>',
  'https://www.science.example/other': '<p>Same site, different page: octopuses are invertebrates of the sea.</p>',
};
const fakeFetchPage = async (url) => (PAGES[url] !== undefined
  ? { ok: true, status: 200, finalUrl: url, text: PAGES[url].replace(/<[^>]+>/g, ' ').replace(/&#8217;/g, '’').replace(/\s+/g, ' ').trim() }
  : { ok: false, status: 404, reason: 'the page answered HTTP 404' });

const SOURCES = [
  { url: 'https://science.example/octopus', quote: 'Octopuses have three hearts and blue blood' },
  { url: 'https://museum.example/cephalopods', quote: 'can taste with the suckers on its arms - a "chemotactile" sense' },
  { url: 'https://uni.example/brains', quote: "two-thirds of an octopus's neurons are in its arms" },
  { url: 'https://aquarium.example/care', quote: 'octopuses recognise individual people by sight' },
  { url: 'https://seamuseum.org/history', quote: 'Sailors told stories about giant octopuses for hundreds of years' },
];
const SEO = { summary: 'Octopuses have three hearts and blue blood; here is why, and what each heart does.',
  meta_description: 'Why do octopuses have three hearts? What each heart does, why their blood is blue, and what it means for them.',
  tags: ['octopus', 'animals', 'ocean'] };
const words = (n) => Array.from({ length: n }, (_, i) => `word${'abcdefghij'[i % 10]}${i % 12 === 11 ? '.' : ''}`).join(' ');
const FIGURE = '<figure><img src="https://site.example/i/902.jpg" alt="An octopus arm"><figcaption>An arm. Image: Photo by a diver.</figcaption></figure>';
const CONTENT = `<p>Octopuses are smarter than you think, and they have three hearts. ${words(560)}</p><h2>How many hearts?</h2><p>Three.</p><h2>Can it recognise people?</h2><p>Yes, by sight.</p>${FIGURE}`
  + '<h2>FAQ</h2><h3>Do octopuses have blue blood?</h3><p>Yes.</p>'
  + '<h2>Sources</h2><ul><li><a href="https://science.example/octopus">Science</a></li>'
  + '<li><a href="https://museum.example/cephalopods">Museum</a></li><li><a href="https://uni.example/brains">Uni</a></li>'
  + '<li><a href="https://aquarium.example/care">Aquarium</a></li><li><a href="https://seamuseum.org/history">Museum</a></li></ul>';

let site;
let requests = [];
let mcp;
let manualDir;
let existingTitles = [];
let failPosts = false;
let siteUrl;
let ARTICLE_ID;

before(async () => {
  site = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* none */ }
      requests.push({ method: req.method, url: req.url, body });
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && req.url.startsWith('/api/ai/v1/posts')) {
        return res.end(JSON.stringify({ ok: true, data: { items: existingTitles.map((t, i) => ({ id: 100 + i, title: t })), page: 1, has_more: false } }));
      }
      if (failPosts && req.method === 'POST' && req.url === '/api/ai/v1/posts') {
        res.statusCode = 503;
        return res.end(JSON.stringify({ ok: false, error: { code: 'server_error', message: 'Down' } }));
      }
      res.statusCode = req.method === 'POST' ? 201 : 200;
      res.end(JSON.stringify({ ok: true, data: { id: 7, status: 'draft' } }));
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  siteUrl = `http://127.0.0.1:${site.address().port}`;
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  manualDir = mkdtempSync(join(tmpdir(), 'fa-verify-'));
  const client = createClient({ siteUrl, token: TOKEN });
  registerTools(server, client, { manualDir, fetchPage: fakeFetchPage, siteUrl });
  registerPlaybook(server, { client });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  mcp = new Client({ name: 't', version: '0' });
  await mcp.connect(c);
  rememberCredit(901, ownCredit('Photo by the author'));
  rememberCredit(902, ownCredit('Photo by a diver'), { urls: ['https://site.example/i/902.jpg'], width: 1200 });
  const started = (await mcp.callTool({ name: 'start_article', arguments: { mode: 'article_of_the_day' } })).content[0].text;
  ARTICLE_ID = started.match(/art_[A-Za-z0-9_-]+/)[0];
  researched(ARTICLE_ID);
});

after(async () => {
  await mcp.close();
  await new Promise((r) => site.close(r));
});

beforeEach(() => { requests = []; existingTitles = []; failPosts = false; });

/** Receipts of an agent that did its research. */
function researched(id) {
  for (const [kind, source] of [['encyclopedia', 'wikipedia'], ['papers', 'openalex'], ['books', 'openlibrary'], ['news', 'news']]) {
    for (const query of ['octopus hearts', 'octopus intelligence']) recordLookup(id, { kind, source, query });
  }
  recordOpened(id, ...Object.keys(PAGES));
}

const text = (r) => r.content.map((c) => c.text).join('\n');
const json = (r) => JSON.parse(text(r));
const SEEN = [{ image_id: 901, shows: 'A common octopus resting on a reef' }, { image_id: 902, shows: 'One arm of an octopus with its suckers' }];
const SEARCH = { focus_keyword: 'octopus hearts', meta_title: 'Why octopuses have three hearts', slug: 'octopus-three-hearts',
  meta_description: 'Why does an octopus have three hearts? How each heart works, why its blood is blue and what that means for life in cold water.' };
const article = (over = {}) => ({ title: 'Why octopuses have three hearts', seo: SEARCH, content: CONTENT, image_id: 901, images_checked: SEEN, sources: SOURCES,
  skills_used: [{ name: 'humanizer', purpose: 'final edit' }], required_skills_installed: ['humanizer', 'find-skills', 'content-strategy', 'copywriting'],
  article_type: 'explainer', subject: 'science', article_id: ARTICLE_ID, ...over });
const check = async (over) => json(await mcp.callTool({ name: 'check_article', arguments: article(over) }));

test('good_article_passes_and_gets_an_id', async () => {
  const d = await check();
  assert.equal(d.passed, true, JSON.stringify(d.errors));
  assert.match(d.verification_id, /^ver_/);
  assert.equal(d.sources.filter((s) => s.status === 'verified').length, 5);
});

test('made_up_quote_fails', async () => {
  const d = await check({ sources: [SOURCES[0], SOURCES[1], SOURCES[3], SOURCES[4], { url: 'https://uni.example/brains', quote: 'octopuses can solve calculus problems easily' }] });
  assert.equal(d.passed, false);
  assert.ok(d.errors.some((e) => /5 sources/.test(e)), JSON.stringify(d.errors));
  assert.equal(d.sources.find((s) => s.url === 'https://uni.example/brains').status, 'failed');
});

test('missing_page_and_short_quote_fail', async () => {
  const d = await check({ sources: [SOURCES[0], SOURCES[1], { url: 'https://gone.example/x', quote: 'anything at all here for the check' }] });
  assert.equal(d.passed, false);
  const short = await check({ sources: [SOURCES[0], SOURCES[1], { url: 'https://uni.example/brains', quote: 'neurons' }] });
  assert.equal(short.passed, false);
  assert.match(short.sources[2].reason, /20/);
});

test('three_different_sites_needed', async () => {
  const same = 'https://science.example/more';
  PAGES[same] = '<p>A third page of the same site about octopuses and their blue blood.</p>';
  const d = await check({ sources: [SOURCES[0], { url: 'https://www.science.example/other', quote: 'octopuses are invertebrates of the sea' },
    { url: same, quote: 'A third page of the same site about octopuses' }, SOURCES[1], SOURCES[2]] });
  assert.equal(d.passed, false);
  assert.ok(d.errors.some((e) => /different sites/.test(e)), JSON.stringify(d.errors));
});

test('sources_must_be_linked_in_the_article', async () => {
  const d = await check({ content: CONTENT.replace('<li><a href="https://uni.example/brains">Uni</a></li>', '') });
  assert.equal(d.passed, false);
  assert.ok(d.errors.some((e) => e.includes('https://uni.example/brains')), JSON.stringify(d.errors));
});

test('required_skills_must_be_installed_and_humanizer_used', async () => {
  // A missing required skill fails, and the error names it and points to the Yes/No question.
  const missing = await check({ required_skills_installed: ['humanizer', 'find-skills', 'content-strategy'] });
  assert.equal(missing.passed, false);
  assert.ok(missing.errors.some((e) => e.includes('copywriting') && /Yes\/No/.test(e)), JSON.stringify(missing.errors));
  assert.equal((await check({ required_skills_installed: undefined })).passed, false);
  // Install names and any case are fine.
  const names = await check({ required_skills_installed: ['blader/humanizer', 'vercel-labs/skills@find-skills',
    'coreyhaines31/marketingskills@content-strategy', 'Copywriting'] });
  assert.equal(names.passed, true, JSON.stringify(names.errors));
  // The humanizer must have been run on the draft.
  const noHumanizer = await check({ skills_used: [{ name: 'copywriting', purpose: 'headline' }] });
  assert.equal(noHumanizer.passed, false);
  assert.ok(noHumanizer.errors.some((e) => /humanizer/.test(e)), JSON.stringify(noHumanizer.errors));
  // A reason is no longer a way around the skills.
  const excuse = await check({ skills_used: [], required_skills_installed: [], no_skills_reason: 'This app cannot install or run skills at all.' });
  assert.equal(excuse.passed, false);
});

test('image_skills_length_and_repeat_rules', async () => {
  assert.ok((await check({ image_id: undefined })).errors.some((e) => /image/i.test(e)));
  assert.ok((await check({ image_id: 555 })).errors.some((e) => /upload_image/.test(e)));
  assert.ok((await check({ skills_used: [] })).errors.some((e) => /skills/i.test(e)));
  assert.ok((await check({ content: `<p>${words(100)}</p>${CONTENT.slice(CONTENT.indexOf('<h2>Sources'))}` })).errors.some((e) => /words/.test(e)));
  existingTitles = ['Why Octopuses Have Three Hearts'];
  assert.ok((await check()).errors.some((e) => /#100/.test(e)));
});

test('create_post_requires_a_matching_verification', async () => {
  const none = await mcp.callTool({ name: 'create_post', arguments: { title: 'T', content: '<p>x</p>', category_id: 1 } });
  assert.ok(none.isError);
  const fake = await mcp.callTool({ name: 'create_post', arguments: { title: 'T', content: '<p>x</p>', category_id: 1, verification_id: 'ver_nope', ...SEO } });
  assert.ok(fake.isError);
  assert.match(text(fake), /check_article/);
  const id = (await check()).verification_id;
  const changed = await mcp.callTool({ name: 'create_post', arguments: { title: 'Why octopuses have three hearts',
    content: CONTENT.replace('smarter', 'dumber'), category_id: 1, image_id: 901, verification_id: id, ...SEO } });
  assert.ok(changed.isError);
  assert.match(text(changed), /changed/);
  assert.ok(!requests.some((r) => r.method === 'POST' && r.url === '/api/ai/v1/posts'));
});

test('verified_post_is_sent_with_image_credit_and_is_single_use', async () => {
  const id = (await check()).verification_id;
  const args = { title: 'Why octopuses have three hearts', content: CONTENT, category_id: 1, verification_id: id, ...SEO };
  const r = await mcp.callTool({ name: 'create_post', arguments: args });
  assert.ok(!r.isError, text(r));
  const sent = requests.find((x) => x.method === 'POST' && x.url === '/api/ai/v1/posts').body;
  assert.equal(sent.image_id, 901);
  assert.equal(sent.image_description, 'Photo by the author');
  assert.match(sent.content, /Featured image: Photo by the author/);
  assert.ok(!('verification_id' in sent));
  const again = await mcp.callTool({ name: 'create_post', arguments: args });
  assert.ok(again.isError, 'a verification can be used once');
});

test('failed_delivery_keeps_verification_and_saves_csv', async () => {
  const id = (await check()).verification_id;
  failPosts = true;
  const r = await mcp.callTool({ name: 'create_post', arguments: { title: 'Why octopuses have three hearts', content: CONTENT, category_id: 1, verification_id: id, ...SEO } });
  assert.ok(r.isError);
  assert.match(text(r), /NOT POSTED/);
  assert.equal(readdirSync(manualDir).filter((f) => f.endsWith('.csv')).length, 1);
});

test('update_post_content_needs_verification', async () => {
  const bare = await mcp.callTool({ name: 'update_post', arguments: { id: 7, content: CONTENT } });
  assert.ok(bare.isError);
  const meta = await mcp.callTool({ name: 'update_post', arguments: { id: 7, meta_title: 'New meta title' } });
  assert.ok(!meta.isError, text(meta));
  const id = (await check()).verification_id;
  const ok = await mcp.callTool({ name: 'update_post', arguments: { id: 7, content: CONTENT, verification_id: id } });
  assert.ok(!ok.isError, text(ok));
});

test('quote_matching_ignores_footnote_markers_and_spacing', async () => {
  const { normalizeText } = await import('../../src/verify.mjs');
  const page = normalizeText('An octopus (pl.: octopuses or octopodes[a]) is a soft-bodied, eight-limbed mollusc [12] of the order');
  assert.ok(page.includes(normalizeText('An octopus (pl.: octopuses or octopodes) is a soft-bodied, eight-limbed mollusc')));
  assert.ok(page.includes(normalizeText('An octopus ( pl. : octopuses or octopodes [a] ) is a soft-bodied , eight-limbed mollusc')));
  assert.ok(!page.includes(normalizeText('An octopus is a hard-bodied, eight-limbed mollusc')));
});

test('every_quote_is_checked_and_any_failure_blocks', async () => {
  const fakeSecond = { url: 'https://science.example/octopus', quote: 'octopuses can fly and speak fluent French' };
  const d = await check({ sources: [...SOURCES, fakeSecond] });
  assert.equal(d.passed, false);
  assert.equal(d.sources.length, 6);
  assert.ok(d.errors.some((e) => /not verified/.test(e)), JSON.stringify(d.errors));
});


// ---- Article types and sensitive subjects ----
const EXTRA = { url: 'https://archive.example/1903', quote: 'The first powered flight lasted twelve seconds in December 1903' };
const DATES = 'First sale 1909. First ocean crossing 1927. Announced on 12 March 2026.';
PAGES[EXTRA.url] = `<p>The first powered flight lasted twelve seconds in December 1903, near Kitty Hawk. ${DATES}</p>`;
const withSources = (html) => CONTENT.replace('</ul>', `<li><a href="${EXTRA.url}">Archive</a></li></ul>`).replace('<h2>How many hearts?</h2>', `${html}<h2>How many hearts?</h2>`);

test('history_needs_dates_and_a_strong_source', async () => {
  const few = await check({ article_type: 'history' });
  // Without the museum there is no primary or scholarly source.
  const weak = await check({ article_type: 'history', sources: [...SOURCES.slice(0, 1), ...SOURCES.slice(2, 4)] });
  assert.ok(weak.errors.some((e) => /primary or scholarly/.test(e)), JSON.stringify(weak.errors));
  assert.ok(few.errors.some((e) => /years/.test(e)), JSON.stringify(few.errors));
  const ok = await check({ article_type: 'history', sources: [...SOURCES, EXTRA],
    content: withSources('<h2>Timeline</h2><ul><li>1903: first flight</li><li>1909: first sale</li><li>1927: first ocean crossing</li></ul>') });
  assert.equal(ok.passed, true, JSON.stringify(ok.errors));
});

test('biography_has_the_same_rules', async () => {
  assert.ok((await check({ article_type: 'biography' })).errors.some((e) => /years/.test(e)));
});

test('news_and_fact_check_rules', async () => {
  assert.ok((await check({ article_type: 'news' })).errors.some((e) => /date/i.test(e)));
  assert.equal((await check({ article_type: 'news', sources: [...SOURCES, EXTRA], content: withSources('<p>On 12 March 2026 the team announced it.</p>') })).passed, true);
  const fc = await check({ article_type: 'fact_check', sources: [...SOURCES, EXTRA], content: withSources('<p>The claim went viral in 2026.</p>') });
  assert.ok(fc.errors.some((e) => /verdict/i.test(e)), JSON.stringify(fc.errors));
  assert.equal((await check({ article_type: 'fact_check', sources: [...SOURCES, EXTRA], content: withSources('<p>Verdict: false. It started in 2026.</p>') })).passed, true);
});

test('health_and_money_need_a_not_advice_line', async () => {
  for (const subject of ['health', 'money']) {
    assert.ok((await check({ subject })).errors.some((e) => /not .*advice/i.test(e)), subject);
  }
  assert.equal((await check({ subject: 'health', sources: [...SOURCES, EXTRA], content: withSources('<p>This is not medical advice; ask a doctor.</p>') })).passed, true);
  assert.equal((await check({ subject: 'money', sources: [...SOURCES, EXTRA], content: withSources('<p>This article is not financial advice.</p>') })).passed, true);
});

test('type_and_subject_are_required_and_known', async () => {
  const r = await mcp.callTool({ name: 'check_article', arguments: { ...article(), article_type: undefined } });
  assert.ok(r.isError);
  const bad = await mcp.callTool({ name: 'check_article', arguments: { ...article(), subject: 'astrology_predictions' } });
  assert.ok(bad.isError);
});


// ---- The agent can't skip the rules ----
test('needs_article_id_from_start_article', async () => {
  const none = await mcp.callTool({ name: 'check_article', arguments: { ...article(), article_id: undefined } });
  assert.ok(none.isError);
  const fake = await check({ article_id: 'art_made_up_0123456789' });
  assert.ok(fake.errors.some((e) => /start_article/.test(e)), JSON.stringify(fake.errors));
});

test('start_article_includes_the_reader_report_summary', async () => {
  const t = (await mcp.callTool({ name: 'start_article', arguments: { mode: 'article_of_the_day' } })).content[0].text;
  assert.match(t, /ARTICLE ID: art_/);
  assert.match(t, /READER REPORT/);
});

test('structure_is_required_not_optional', async () => {
  const noFaq = await check({ content: CONTENT.replace('<h2>FAQ</h2>', '<h2>More</h2>').replace('Do octopuses have blue blood?', 'Blue blood') });
  assert.ok(noFaq.errors.some((e) => /FAQ/.test(e)), JSON.stringify(noFaq.errors));
  const noSourcesHeading = await check({ content: CONTENT.replace('<h2>Sources</h2>', '<h2>Read more</h2>') });
  assert.ok(noSourcesHeading.errors.some((e) => /Sources/.test(e)), JSON.stringify(noSourcesHeading.errors));
  const twoSections = await check({ content: CONTENT.replace('<h2>How many hearts?</h2>', '').replace('<h2>Can it recognise people?</h2>', '') });
  assert.ok(twoSections.errors.some((e) => /3 sections/.test(e)), JSON.stringify(twoSections.errors));
});

test('machine_sounding_text_is_refused', async () => {
  const one = await check({ content: CONTENT.replace('smarter than you think', 'a testament to evolution') });
  assert.equal(one.passed, true, JSON.stringify(one.errors));
  assert.ok(one.warnings.some((w) => /testament to/.test(w)));
  const many = await check({ content: CONTENT.replace('smarter than you think', "in today's fast-paced world we delve into a rich tapestry") });
  assert.ok(many.errors.some((e) => /machine/.test(e) && /delve/.test(e)), JSON.stringify(many.errors));
});

test('links_to_our_posts_required_once_the_site_has_posts', async () => {
  existingTitles = ['Squid colours', 'Coral reefs explained', 'How sharks sleep'];
  const d = await check();
  assert.ok(d.errors.some((e) => /our own posts/.test(e)), JSON.stringify(d.errors));
  const linked = CONTENT.replace('<h2>FAQ</h2>', `<p>See <a href="${siteUrl}/squid-colours">squid colours</a> and <a href="${siteUrl}/coral-reefs">coral reefs</a>.</p><h2>FAQ</h2>`);
  assert.equal((await check({ content: linked })).passed, true);
});

test('create_post_requires_summary_meta_description_and_tags', async () => {
  const id = (await check()).verification_id;
  const r = await mcp.callTool({ name: 'create_post', arguments: { title: 'Why octopuses have three hearts', content: CONTENT, category_id: 1, verification_id: id } });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /summary|meta_description|tags/);
});

// ---- Phase 2: research receipts, numbers, source quality, score ----
const fresh = (opts) => newArticleId('article_of_the_day', opts);

test('research_receipts_are_required', async () => {
  const lazy = await check({ article_id: fresh() });
  assert.equal(lazy.passed, false);
  assert.ok(lazy.errors.some((e) => /Not enough research: 0 lookups/.test(e)), JSON.stringify(lazy.errors));
  assert.ok(lazy.errors.some((e) => /read_source/.test(e) && e.includes('https://uni.example/brains')));
  // The same question asked again and again counts once.
  const id = fresh();
  for (let i = 0; i < 20; i++) recordLookup(id, { kind: 'news', source: 'news', query: 'Octopus  ' });
  assert.ok((await check({ article_id: id })).errors.some((e) => /1 lookups of 1 kind/.test(e)));
});

test('the_user_can_raise_the_effort_but_not_lower_it', async () => {
  const max = fresh({ effort: 'maximum' });
  researched(max);
  assert.ok((await check({ article_id: max })).errors.some((e) => /at least 8 sources/.test(e)));
  const seven = fresh({ minSources: 7 });
  researched(seven);
  assert.ok((await check({ article_id: seven })).errors.some((e) => /at least 7 sources/.test(e)));
  const low = fresh({ minSources: 1 });
  researched(low);
  assert.ok((await check({ article_id: low, sources: SOURCES.slice(0, 3) })).errors.some((e) => /at least 5 sources/.test(e)));
  const t = text(await mcp.callTool({ name: 'start_article', arguments: { mode: 'article_of_the_day', effort: 'maximum' } }));
  assert.match(t, /at least 8 trustworthy sources from 6 different sites/);
});

test('invented_numbers_are_refused', async () => {
  const say = (s) => CONTENT.replace('Yes, by sight.', `Yes, by sight. ${s}`);
  const bad = await check({ content: say('In 1743 about 87% of sailors agreed.') });
  assert.ok(bad.errors.some((e) => /1743/.test(e) && /87%/.test(e)), JSON.stringify(bad.errors));
  assert.equal((await check({ content: say('The stories date from 1851.') })).passed, true);
  // Worked out from numbers on a source, with the working shown.
  const derived = await check({ content: say('That is 76 years of stories.'), derived_numbers: [{ value: '76', working: '1927 - 1851 = 76' }] });
  assert.equal(derived.passed, true, JSON.stringify(derived.errors));
  const fakeWork = await check({ content: say('That is 555 years.'), derived_numbers: [{ value: '555', working: '999 - 444 = 555' }] });
  assert.ok(fakeWork.errors.some((e) => /derived_numbers must show/.test(e)));
});

test('numbers_from_market_data_and_from_the_user_count', async () => {
  const say = (s) => CONTENT.replace('Yes, by sight.', `Yes, by sight. ${s}`);
  const id = fresh({ material: 'I kept 43 octopuses.' });
  researched(id);
  recordData(id, '{"as_of":"2026-12-22","rates":{"EUR":0.93545}}');
  const d = await check({ article_id: id, content: say('One dollar bought 0.93545 euros. I kept 43 octopuses myself.') });
  assert.equal(d.passed, true, JSON.stringify(d.errors));
  assert.ok(d.warnings.some((w) => /43/.test(w)));
});

test('social_posts_and_a_second_encyclopaedia_page_do_not_count', async () => {
  const { countingSources, sourceClass } = await import('../../src/quality.mjs');
  const c = (u) => sourceClass(u);
  assert.deepEqual(['https://doi.org/10.1/x', 'https://www.nasa.gov/x', 'https://www.ox.ac.uk/x', 'https://data.gov.bd/x', 'https://www.britishmuseum.org/x', 'https://www.bbc.com/news',
    'https://bn.wikipedia.org/wiki/X', 'https://youtu.be/x', 'https://www.reddit.com/r/x', 'https://notnasa.gov.evil.com/x'].map(c),
  ['scholarly', 'primary', 'scholarly', 'primary', 'primary', 'news', 'reference', 'video', 'social', 'other']);
  const urls = ['https://en.wikipedia.org/a', 'https://en.wikipedia.org/b', 'https://x.com/a', 'https://www.nasa.gov/x'];
  assert.deepEqual(countingSources(urls.map((url) => ({ url }))).map((s) => s.url), [urls[0], urls[3]]);
});

test('check_returns_a_quality_score_with_its_parts', async () => {
  const d = await check();
  assert.ok(d.quality.total >= d.quality.needed && d.quality.total <= 100, JSON.stringify(d.quality));
  assert.deepEqual(Object.keys(d.quality.breakdown).slice(0, 4), ['sources', 'source_quality', 'research', 'numbers']);
  assert.equal(d.receipts.lookups, 8);
});

// ---- Phase 3: several images, each checked ----
test('every_image_is_uploaded_seen_credited_and_used_once', async () => {
  const errs = async (over) => (await check(over)).errors;
  const has = (list, re) => assert.ok(list.some((e) => re.test(e)), JSON.stringify(list));
  has(await errs({ content: CONTENT.replace(FIGURE, '') }), /1 image\(s\); use at least 2/);
  has(await errs({ content: CONTENT.replace('https://site.example/i/902.jpg', 'https://news.example/hotlink.jpg') }), /hotlink\.jpg was not uploaded/);
  has(await errs({ content: CONTENT.replace('alt="An octopus arm"', '') }), /alt text/);
  has(await errs({ content: CONTENT.replace('Image: Photo by a diver.', '') }), /caption with the credit/);
  has(await errs({ content: CONTENT.replace(FIGURE, FIGURE + FIGURE) }), /twice/);
  has(await errs({ image_id: 902 }), /already shown at the top/);
  has(await errs({ images_checked: SEEN.slice(0, 1) }), /image 902 shows/);
});

test('unseen_small_and_generated_images', async () => {
  const url = 'https://site.example/i/903.jpg';
  const content = CONTENT.replace('https://site.example/i/902.jpg', url).replace('by a diver', 'by X');
  const images = [SEEN[0], { image_id: 903, shows: 'Something that I did look at carefully' }];
  rememberCredit(903, ownCredit('Photo by X'), { urls: [url], viewed: false, width: 400 });
  const d = await check({ content, images_checked: images });
  assert.ok(d.errors.some((e) => /not looked at image 903/.test(e)));
  assert.ok(d.errors.some((e) => /400 pixels/.test(e)));
  rememberCredit(903, ownCredit('Photo by X'), { urls: [url], generated: true });
  assert.equal((await check({ content, images_checked: images })).passed, true);
  assert.ok((await check({ content, images_checked: images, subject: 'history' })).errors.some((e) => /AI-generated/.test(e)));
});

// ---- From a real run: sources listed but never checked, and changing a post that exists ----
test('every_outside_link_is_a_checked_source', async () => {
  const d = await check({ content: CONTENT.replace('</ul>', '<li><a href="https://unread.example/report">Never opened</a></li></ul>') });
  assert.ok(d.errors.some((e) => /not verified sources: https:\/\/unread\.example\/report/.test(e)), JSON.stringify(d.errors));
});

test('changing_a_post_is_not_a_repeat_of_itself', async () => {
  existingTitles = ['Why octopuses have three hearts'];
  assert.ok((await check()).errors.some((e) => /existing post #100/.test(e)));
  const d = await check({ post_id: 100 });
  assert.equal(d.passed, true, JSON.stringify(d.errors));
  assert.match(d.next_step, /update_post with id 100/);
});

test('the_checked_seo_fields_are_required_and_kept_for_saving', async () => {
  const none = await check({ seo: undefined });
  assert.ok(none.errors.some((e) => /pass seo/.test(e)));
  const d = await check({});
  assert.equal(d.passed, true, JSON.stringify(d.errors));
  const { peekVerification } = await import('../../src/verify.mjs');
  assert.equal(peekVerification(d.verification_id, CONTENT, 901).seo.slug, 'octopus-three-hearts');
});
