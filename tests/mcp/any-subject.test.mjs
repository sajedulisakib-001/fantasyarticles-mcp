// The server must work for every subject and type, not only the ones we happened to try.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkArticle, ARTICLE_TYPES, SUBJECTS, withoutExamples } from '../../src/verify.mjs';
import { newArticleId, recordLookup, recordOpened } from '../../src/session.mjs';
import { ownCredit, rememberCredit, searchImages } from '../../src/images.mjs';
import { politeFetch } from '../../src/polite.mjs';
import { fetchImageFile } from '../../src/netguard.mjs';

const YEAR = new Date().getFullYear();
const HOSTS = ['www.nasa.gov', 'www.britishmuseum.org', 'news.example', 'uni.example', 'reports.example'];
const PAGE = `The subject began in 1901, changed in 1950 and grew again in ${YEAR}, as the official record explains in detail.`;
const urls = HOSTS.map((h) => `https://${h}/page`);
rememberCredit(801, ownCredit('Photo by A'), { width: 1200 });
rememberCredit(802, ownCredit('Photo by B'), { urls: ['https://site.example/802.jpg'], width: 1200 });

function article({ subject = 'science', article_type = 'explainer', extra = '' } = {}) {
  const id = newArticleId('my_article', {});
  for (const [kind, source] of [['encyclopedia', 'wikipedia'], ['papers', 'openalex'], ['books', 'openlibrary']]) for (const query of ['one', 'two', 'three']) recordLookup(id, { kind, source, query });
  recordOpened(id, ...urls);
  const content = `<p>What people ask about it: it began in 1901. This is not medical advice: ask a doctor. This is not financial advice.</p><p>Verdict: true.</p><p>${'Many readers want to know this, and the answer is short and clear. '.repeat(55)}</p>`
    + `<h2>How did it begin?</h2><p>It changed in 1950 and in ${YEAR}.</p>${extra}<h2>What is it like now?</h2><p>It is widely known.</p>`
    + '<figure><img src="https://site.example/802.jpg" alt="The subject today"><figcaption>Today. Image: Photo by B.</figcaption></figure>'
    + `<h2>FAQ</h2><h3>Is it real?</h3><p>Yes.</p><h2>Sources</h2><ul>${urls.map((u) => `<li><a href="${u}">Source</a></li>`).join('')}</ul>`;
  return { article_id: id, title: 'What people ask about it', seo: { focus_keyword: 'people ask', meta_title: 'What people ask about it today', meta_description: 'What people ask about it, how it began, what changed over the years and what it is like now, with a source for every fact.', slug: 'what-people-ask' }, subject, article_type, content, image_id: 801, images_checked: [801, 802].map((image_id) => ({ image_id, shows: 'The subject itself, today' })),
    sources: urls.map((url) => ({ url, quote: 'as the official record explains in detail' })), skills_used: [{ name: 'humanizer' }], required_skills_installed: ['humanizer', 'find-skills', 'content-strategy', 'copywriting'] };
}
const check = (a) => checkArticle(a, { client: { get: async () => ({ items: [] }) }, siteUrl: 'https://site.example', fetchPage: async (url) => ({ ok: true, finalUrl: url, text: PAGE }) });

test('a_good_article_passes_in_every_subject_and_type', async () => {
  const failed = [];
  await Promise.all(SUBJECTS.flatMap((subject) => ARTICLE_TYPES.map(async (article_type) => {
    const d = await check(article({ subject, article_type }));
    if (!d.passed) failed.push(`${subject}/${article_type}: ${d.errors.join(' ')}`);
  })));
  assert.deepEqual(failed.slice(0, 5), [], `${failed.length} of ${SUBJECTS.length * ARTICLE_TYPES.length} failed`);
});

test('ancient_dates_count', async () => {
  const a = article({ subject: 'history', article_type: 'history' });
  a.content = a.content.replace(/1901/g, 'long ago').replace(`1950 and in ${YEAR}`, 'AD 79, the 9th century and 312 BC');
  assert.ok(!(await check(a)).errors.some((e) => /real dates/.test(e)));
});

test('worked_examples_may_use_made_up_numbers_but_facts_may_not', async () => {
  const errors = async (subject, extra) => (await check(article({ subject, extra }))).errors.filter((e) => /numbers or dates/.test(e)).join();
  assert.equal(await errors('money', '<p>Suppose you save $1,234 at 7% for 25 years.</p>'), '');
  assert.equal(await errors('mathematics', '<p>17 × 23 = 391</p><pre>4096 / 64</pre>'), '');
  assert.match(await errors('money', '<p>Suppose you save $1,234.</p><p>Prices rose 47% that year.</p>'), /47%/);
  assert.match(await errors('history', '<p>Suppose 4,321 soldiers came.</p>'), /4,321/);
  assert.equal(withoutExamples('<p>Imagine 77.</p>', 'sports'), '<p>Imagine 77.</p>');
});

const json = (d, status = 200, headers = {}) => new Response(JSON.stringify(d), { status, headers });
const COMMONS = { query: { pages: [
  { index: 2, title: 'File:Second.png', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Second.png', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Second.png', width: 900, height: 600, extmetadata: { License: { value: 'pd' } } }] },
  { index: 1, title: 'File:Pizza_oven.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Pizza_oven.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Pizza_oven.jpg', width: 3000, height: 2000,
    extmetadata: { License: { value: 'cc-by-sa-3.0-de' }, LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/3.0/de/' }, Artist: { value: '<a href="x">Ann &amp; Bo</a>' } } }] },
  { index: 3, title: 'File:Other.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/x.jpg', descriptionurl: 'https://commons.wikimedia.org/x', width: 900, height: 600, extmetadata: { License: { value: 'gfdl' } } }] }] } };

test('commons_is_used_when_openverse_is_busy_or_empty', async () => {
  for (const first of [() => json({}, 429, { 'retry-after': '3600' }), () => json({ results: [] })]) {
    const found = await searchImages('pizza oven', { fetchImpl: async (u) => (u.includes('openverse') ? first() : json(COMMONS)) });
    assert.deepEqual(found.map((i) => i.credit), ['"Pizza oven" by Ann & Bo, CC BY-SA 3.0', '"Second" , Public Domain Mark'.replace(' ,', ',')]);
    assert.equal(found[0].license_url, 'https://creativecommons.org/licenses/by-sa/3.0/de/');
    assert.match(found[0].image_url, /1280px-Pizza_oven\.jpg$/);
  }
  await assert.rejects(searchImages('x', { fetchImpl: async () => json({}, 429, { 'retry-after': '3600' }) }), /HTTP 429/);
});

test('busy_services_are_asked_once_more_and_one_request_at_a_time', async () => {
  let asked = 0; let running = 0; let most = 0; const waits = [];
  const fetchImpl = async () => { asked++; most = Math.max(most, ++running); await new Promise((r) => setTimeout(r, 5)); running--; return json({}, asked === 1 ? 429 : 200, { 'retry-after': '2' }); };
  const wait = async (ms) => { waits.push(ms); };
  const all = await Promise.all(['en', 'bn', 'fr'].map((l) => politeFetch(`https://${l}.wikipedia.org/x`, {}, { fetchImpl, wait })));
  assert.deepEqual(all.map((r) => r.status), [200, 200, 200]);
  assert.deepEqual([asked, most, waits], [4, 1, [2000]]);
  const long = await politeFetch('https://a.example/x', {}, { fetchImpl: async () => json({}, 429, { 'retry-after': '3600' }), wait: async () => { throw new Error('must not wait'); } });
  assert.equal(long.status, 429);
});

test('image_hosts_are_asked_one_at_a_time_and_get_the_wait_they_ask_for', async () => {
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  let host = 0;
  const run = async (answers) => {
    let n = 0; const waits = []; const url = `https://img${++host}.example/a.jpg`;
    const options = { lookup, wait: async (ms) => { waits.push(ms / 1000); }, fetchImpl: async () => { const [status, after] = answers[n++]; return new Response('x', { status, headers: { 'content-type': 'image/jpeg', ...(after ? { 'retry-after': after } : {}) } }); } };
    const r = await fetchImageFile(url, options);
    return { ok: r.ok, busy: r.busy === true, n, waits, again: () => fetchImageFile(url, options).then((x) => [x.busy, x.retryIn > 0, n]) };
  };
  const pick = ({ ok, busy, n, waits }) => [ok, busy, n, waits];
  assert.deepEqual(pick(await run([[429], [200]])), [true, false, 2, [7]]);
  assert.deepEqual(pick(await run([[429, '12'], [503], [200]])), [true, false, 3, [12, 15]]);
  assert.deepEqual(pick(await run([[404]])), [false, false, 1, []]);
  assert.deepEqual(pick(await run([[429, '300']])), [false, true, 1, []]);
  const busy = await run([[429], [429], [429]]);
  assert.deepEqual(pick(busy), [false, true, 3, [7, 15]]);
  assert.deepEqual(await busy.again(), [true, true, 3], 'a busy host is not asked again before its time');

  let running = 0; let most = 0;
  const fetchImpl = async () => { most = Math.max(most, ++running); await new Promise((r) => setTimeout(r, 5)); running--; return new Response('x', { headers: { 'content-type': 'image/png' } }); };
  const all = await Promise.all([1, 2, 3, 4, 5].map((i) => fetchImageFile(`https://many.example/${i}.png`, { lookup, fetchImpl })));
  assert.deepEqual([all.every((r) => r.ok), most], [true, 1]);

  const pauses = [];
  for (const n of [1, 2]) await fetchImageFile(`https://upload.wikimedia.org/${n}.png`, { lookup, fetchImpl, wait: async (ms) => { pauses.push(ms); } });
  assert.ok(pauses.length === 1 && pauses[0] > 6000 && pauses[0] <= 7000, 'Wikimedia: under 10 images a minute');
});

test('numbers_in_a_photo_title_are_not_claims', async () => {
  rememberCredit(803, ownCredit('"6313 bread & oven" by C'), { urls: ['https://site.example/803.jpg'], width: 1200 });
  const a = article({ subject: 'food', extra: '<figure><img src="https://site.example/803.jpg" alt="Bread in an oven"><figcaption>CAPTION Image: &quot;6313 bread &amp; oven&quot; by C.</figcaption></figure>' });
  a.images_checked.push({ image_id: 803, shows: 'Bread baking in an oven' });
  assert.deepEqual((await check(a)).errors, []);
  a.content = a.content.replace('CAPTION', 'Baked at 487 degrees.');
  assert.match((await check(a)).errors.join(), /source pages: 487\./);
});

test('commons_too_busy_is_not_taken_for_no_pictures', async () => {
  const { searchImages } = await import('../../src/images.mjs');
  const { markBusy } = await import('../../src/polite.mjs');
  for (const h of ['commons.wikimedia.org', 'api.openverse.org']) markBusy(`https://${h}`, 0); // left by the tests above
  const page = { title: 'File:Reef.jpg', index: 1, imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/Reef.jpg', width: 1000, height: 700, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Reef.jpg', extmetadata: { License: { value: 'cc0' }, Artist: { value: 'Ann' } } }] };
  const busy = { error: { code: 'cirrussearch-too-busy-error' } };
  const search = (answers) => searchImages('reef', { busyWait: 1, fetchImpl: async (u) => (new URL(u).hostname.includes('openverse') ? json({ results: [] }) : json(answers.shift())) });
  assert.equal((await search([busy, { query: { pages: [page] } }])).length, 1);
  await assert.rejects(search([busy, busy]), /too-busy/);
});

test('images_are_not_requested_compressed', async (t) => {
  // Wikimedia answers such requests with 429 (seen 2026-12-26: 3 of 3 refused, 6 of 6 without it accepted).
  const https = (await import('node:https')).default;
  const { fetchPage } = await import('../../src/netguard.mjs');
  const seen = [];
  t.mock.method(https, 'request', (u, o) => { seen.push(o.headers); throw new Error('stop'); });
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  await fetchImageFile('https://img.example/z.jpg', { lookup });
  await fetchPage('https://page.example/', { lookup });
  assert.equal(seen[0]['Accept-Encoding'], undefined);
  assert.match(seen[1]['Accept-Encoding'], /gzip/);
});
