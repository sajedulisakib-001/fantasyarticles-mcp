// Mistakes a real agent made while writing an article (22 December 2026): each one must now work, or explain itself.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../../src/mcpServer.mjs';
import { eventsIn, SOURCES } from '../../src/research.mjs';
import { newestDate } from '../../src/dates.mjs';
import { fetchPage } from '../../src/netguard.mjs';
import { checkArticle, closestSentence } from '../../src/verify.mjs';
import { newArticleId } from '../../src/session.mjs';

let mcp; let id;
const call = async (name, args) => { try { return (await mcp.callTool({ name, arguments: args })).content[0].text; } catch (e) { return e.message; } };
before(async () => {
  const server = createMcpServer({ siteUrl: 'http://127.0.0.1:1', token: 'test-token-0123456789' });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  mcp = new Client({ name: 't', version: '0' });
  await mcp.connect(c);
  id = (await call('start_article', { mode: 'my_article', topic: 'bank attacks' })).match(/art_[\w-]+/)[0];
});
after(() => mcp.close());

const SRC = [{ url: 'https://127.0.0.1/a', quote: 'a sentence that is long enough' }];
const base = () => ({ article_id: id, title: 'T', content: '<p>x</p>', article_type: 'news', subject: 'technology', sources: SRC, skills_used: [{ name: 'humanizer' }], required_skills_installed: ['humanizer'] });

test('lists_and_numbers_sent_as_text_are_accepted', async () => {
  for (const over of [{ sources: JSON.stringify(SRC) }, { sources: JSON.stringify(SRC[0]) }, { sources: SRC.map((s) => JSON.stringify(s)) },
    { skills_used: ['humanizer'] }, { skills_used: '["humanizer"]' }, { required_skills_installed: 'humanizer, copywriting' }, { image_id: '901' }]) {
    const d = JSON.parse(await call('check_article', { ...base(), ...over }));
    assert.equal(d.sources.length, 1, JSON.stringify(over));
    assert.ok(!d.errors.some((e) => /Run the humanizer/.test(e)), JSON.stringify(over));
  }
});

test('a_broken_list_says_what_is_wrong', async () => {
  const t = await call('check_article', { ...base(), sources: '[{"url":"https://a.example","quote":"He said "no" to it all"}]' });
  assert.match(t, /sources must be a list.*not valid JSON.*Don't send the same call again.*double quote/s);
  assert.doesNotMatch(t, /Too big/);
});

test('wrong_values_are_still_refused', async () => {
  assert.match(await call('check_article', { ...base(), sources: '[{"url":"nope","quote":"x"}]' }), /Invalid URL|url/i);
  assert.match(await call('check_article', { ...base(), image_id: 'abc' }), /image_id/);
  assert.match(await call('check_article', { ...base(), sources: undefined }), /sources/);
});

test('the_tool_descriptions_agents_see_did_not_change', async () => {
  const tool = (await mcp.listTools()).tools.find((t) => t.name === 'check_article').inputSchema;
  assert.equal(tool.properties.sources.type, 'array');
  assert.deepEqual(Object.keys(tool.properties.sources.items.properties), ['url', 'quote']);
  assert.ok(tool.properties.sources.description === undefined || tool.properties.sources.description.length > 5);
  assert.deepEqual([...tool.required].sort(), ['article_id', 'article_type', 'content', 'sources', 'subject', 'title']);
});

test('prompt_form_accepts_any_language_text', async () => {
  for (const lang_id of ['', 'en', 'Bangla', '1']) {
    const t = (await mcp.getPrompt({ name: 'write_my_article', arguments: { topic: 'x', lang_id } })).messages[0].content.text;
    assert.equal(/asked for the language "Bangla"/.test(t), lang_id === 'Bangla');
    assert.equal(/lang_id 1:/.test(t), lang_id === '1');
  }
});

test('the_checklist_gives_the_date_of_today', async () => {
  assert.ok((await call('start_article', { mode: 'article_of_the_day' })).includes(`TODAY IS ${new Date().toLocaleDateString('sv-SE')}`));
});

test('current_events_are_found_by_day', async () => {
  const pages = [{ title: 'Portal:Current events/2026 December 20', revisions: [{ slots: { main: { content: "'''Business'''\n*[[Bank run|Banks]] in [[Bangladesh]] stop services after a '''cyberattack'''. [https://a.example/1 (Reuters)]\n*Other bank news [https://a.example/2 (AP)]\n*A cyberattack without a link to bank news" } } }] },
    { title: 'Portal:Current events/2026 December 21', revisions: [{ slots: { main: { content: '*Bank cyberattack in India [https://a.example/3 (BBC)]' } } }] }];
  assert.deepEqual(eventsIn(pages, 'bank cyberattack'), [{ title: 'Bank cyberattack in India', url: 'https://a.example/3', date: '2026-12-21' },
    { title: 'Banks in Bangladesh stop services after a cyberattack.', url: 'https://a.example/1', date: '2026-12-20' }]);
  const asked = [];
  await SOURCES.current_events.find('x', { limit: 5, days: 120, fetchImpl: async (u) => { asked.push(u); return new Response('{}'); } });
  assert.equal(asked.length, 3, 'at most 50 days in one request');
});

test('newest_date_on_a_page', () => {
  const now = new Date('2026-12-23T10:00:00Z');
  assert.equal(newestDate('Published December 21, 2026. Updated 22 Dec 2026. Event on January 5, 2027. In 2026-11-30', now), '2026-12-22');
  assert.equal(newestDate('No date, version 2026', now), null);
});

test('pdf_sources_can_be_read', async () => {
  const pdf = (text) => {
    const stream = `BT /F1 12 Tf 50 700 Td (${text}) Tj ET`;
    const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
      `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
    let out = '%PDF-1.4\n'; const at = [];
    parts.forEach((p, i) => { at.push(out.length); out += `${i + 1} 0 obj${p}endobj\n`; });
    const xref = out.length;
    return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  };
  const get = (body) => fetchPage('https://bank.example/report.pdf', { lookup: async () => [{ address: '93.184.216.34', family: 4 }], fetchImpl: async () => new Response(body, { headers: { 'content-type': 'application/pdf' } }) });
  const good = await get(pdf('Eighteen incidents were reported'));
  assert.equal(good.ok, true, good.reason);
  assert.match(good.text, /Eighteen incidents were reported/);
  assert.match((await get('not a pdf')).reason, /PDF/);
});

// Mistakes of 26 December 2026: an app cut the user's sentence into the form's fields, and the agent sent Markdown with made-up quotes.
const prompt = async (name, args) => (await mcp.getPrompt({ name, arguments: args })).messages[0].content.text;

test('a_sentence_cut_into_the_form_fields_is_put_together_again', async () => {
  const t = await prompt('write_my_article', { topic: 'pic', info: 'a', angle: 'catagory', audience: 'and', tone: 'then', lang_id: 'write' });
  assert.match(t, /THE USER'S REQUEST: .*"pic a catagory and then write"/);
  assert.doesNotMatch(t, /^(Topic|Angle|Audience|Tone): /m);
  assert.doesNotMatch(t, /asked for the language|the user already chose/);
  assert.match(t, /ARTICLE ID: art_/);
  assert.match(await prompt('write_my_article', { topic: 'black', info: 'holes' }), /"black holes"/);
  assert.match(await prompt('article_of_the_day', { topic: 'black', lang_id: 'holes' }), /"black holes"/);
});

test('a_form_that_was_really_filled_in_stays_as_it_is', async () => {
  for (const args of [{ topic: 'Octopuses' }, { topic: 'Octopuses', tone: 'friendly', audience: 'students' }, { topic: 'Octopuses', info: 'They have three hearts', tone: 'friendly' },
    { topic: 'Octopuses', info: 'https://a.example/octopus' }]) {
    const t = await prompt('write_my_article', args);
    assert.match(t, /^The user's topic: "Octopuses"\. Keep it\.$/m);
    assert.doesNotMatch(t, /THE USER'S REQUEST/);
  }
  for (const lang_id of ['1', 'bn', 'Bangla', 'english', 'Bengali']) {
    assert.match(await prompt('article_of_the_day', { topic: 'Octopuses', lang_id }), /The user's topic: "Octopuses"/, lang_id);
  }
});

test('markdown_is_named_as_the_first_problem', async () => {
  const errors = async (content) => JSON.parse(await call('check_article', { ...base(), content })).errors;
  assert.match((await errors('## Why?\n\nText with [a link](https://a.example/x).'))[0], /Markdown.*<h2>/);
  assert.ok(!(await errors('<h2>Why?</h2><p>He is #1 [really] (yes).</p>')).some((e) => /Markdown/.test(e)));
});

test('a_wrong_quote_gets_the_closest_real_sentence', async () => {
  const page = 'Clocks matter. Time passes slightly more slowly when you are moving than when you are standing still. The end of it.';
  assert.equal(closestSentence(page, 'Time passes more slowly when you are moving versus standing still'), 'Time passes slightly more slowly when you are moving than when you are standing still.');
  assert.equal(closestSentence(page, 'Results confirm special relativity to one part in a million'), null);
  const deps = { client: { get: async () => ({ items: [] }) }, fetchPage: async (url) => ({ ok: true, text: page, finalUrl: url }) };
  const check = (quote) => checkArticle({ ...base(), article_id: newArticleId('my_article'), sources: [{ url: 'https://a.example/x', quote }] }, deps);
  assert.match((await check('Time passes more slowly when you are moving versus standing still')).sources[0].closest_on_page, /^Time passes slightly/);
  const made = (await check('Results confirm special relativity to one part in a million')).sources[0];
  assert.match(made.reason, /never write a quote from memory/);
  assert.equal(made.closest_on_page, undefined);
});

test('after_two_failed_checks_the_next_step_starts_from_the_sources', async () => {
  const article_id = newArticleId('my_article');
  const next = async () => JSON.parse(await call('check_article', { ...base(), article_id })).next_step;
  const first = await next();
  assert.doesNotMatch(first, /Work from the sources/);
  assert.match(first, /new start_article/);
  assert.match(await next(), /check 2 .*Work from the sources/);
});

test('a_failed_quote_never_looks_like_a_broken_website', async () => {
  const pages = { 'https://en.wikipedia.org/wiki/X': `${'Some text. '.repeat(30)}With 23 individuals, there are 253 pairs to consider.`, 'https://a.example/x': `${'Other text here. '.repeat(30)}There are 253 of them already.`, 'https://b.example/x': 'Loading' };
  const deps = { client: { get: async () => ({ items: [] }) }, fetchPage: async (url) => ({ ok: true, text: pages[url], finalUrl: url }) };
  const quote = 'With 23 individuals, there are 253 pairs to consider.';
  const r = await checkArticle({ ...base(), article_id: newArticleId('my_article'), sources: Object.keys(pages).map((url) => ({ url, quote })) }, deps);
  const [wiki, other, empty] = r.sources;
  assert.equal(wiki.status, 'verified');
  assert.match(other.reason, /the page opened and was read .*The website is not the problem/);
  assert.match(other.reason, /This sentence is on https:\/\/en\.wikipedia\.org\/wiki\/X, not here/);
  assert.doesNotMatch(other.reason, /JavaScript/);
  assert.match(empty.reason, /JavaScript/);
  assert.ok(r.errors.some((e) => /Wikipedia alone can never pass/.test(e)));
});
