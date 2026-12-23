// Mistakes a real agent made while writing an article (22 December 2026): each one must now work, or explain itself.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../../src/mcpServer.mjs';
import { eventsIn, SOURCES } from '../../src/research.mjs';
import { newestDate } from '../../src/dates.mjs';
import { fetchPage } from '../../src/netguard.mjs';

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
  assert.ok((await call('start_article', { mode: 'article_of_the_day' })).includes(`TODAY IS ${new Date().toISOString().slice(0, 10)}`));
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
