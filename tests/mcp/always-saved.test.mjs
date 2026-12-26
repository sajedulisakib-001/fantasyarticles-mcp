// 27 December 2026: an agent wrote the article into a file, never saved it on the site, and asked the user what to do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { decide } from '../../hooks/unfinished.mjs';
import { readLinks, takeApart } from '../../src/importArticle.mjs';
import { registerNotebook, isWorkNote, sourcesOf } from '../../src/notebook.mjs';
import { createWorkFolder } from '../../src/workFolder.mjs';
import { getArticle, newArticleId, recordOpened } from '../../src/session.mjs';
import { localArticle } from '../../src/localArticle.mjs';
import { isClean, sentencesOf } from '../../src/sentences.mjs';

const work = realpathSync(mkdtempSync(join(tmpdir(), 'fa-w-')));
const other = realpathSync(mkdtempSync(join(tmpdir(), 'fa-o-')));
const setup = (over = {}, age = 0) => {
  const dir = mkdtempSync(join(tmpdir(), 'fa-n-'));
  const file = join(dir, 'art_abcdefghijklmnop.json');
  writeFileSync(file, JSON.stringify({ folder: work, notes: { topic: 'Global Cyber Attacks on Banks' }, now: { step: 5, last: 8, need: 'section "1"' }, ...over }));
  if (age) { const t = new Date(Date.now() - age * 60000); utimesSync(file, t, t); }
  return dir;
};
const stop = (dir, cwd = work) => decide({ hook_event_name: 'Stop', cwd }, dir);
const write = (dir, path, content) => decide({ hook_event_name: 'PreToolUse', cwd: work, tool_name: 'Write', tool_input: { file_path: path, content } }, dir);
const LONG = `# Global Cyber Attacks on Banks (2026)\n\n${'A sentence about the attacks on banks this year. '.repeat(40)}`;

test('an_agent_can_not_stop_before_the_draft_is_saved', () => {
  const dir = setup();
  const r = stop(dir);
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /not on the site yet \(step 5 of 8.*don't ask whether to save.*DRAFT SAVED/s);
  assert.equal(stop(dir).decision, 'block');
  assert.equal(stop(dir).decision, 'block');
  assert.equal(stop(dir), null, 'after three times without any change it may tell the user what is wrong');
});

test('the_guard_stays_out_of_everything_else', () => {
  assert.equal(stop(setup({ post_id: 41 })), null, 'saved');
  assert.equal(stop(setup({ review: { locked: true } })), null, 'the user has to choose a stronger model');
  assert.equal(stop(setup({}, 60)), null, 'an old article');
  assert.equal(stop(setup(), other), null, 'another folder');
  assert.equal(stop(setup({ folder: undefined })), null);
  const dir = setup();
  assert.equal(write(dir, join(work, 'notes.md'), 'Shopping list. '.repeat(200)), null, 'a file about something else');
  assert.equal(write(dir, join(work, 'app.js'), LONG), null, 'code');
  assert.equal(write(dir, join(work, 'a.md'), 'Cyber attacks on banks: short note'), null);
});

test('the_article_is_not_written_into_a_file', () => {
  const r = write(setup(), join(work, 'global-cyber-attacks-banks-2026.md'), LONG).hookSpecificOutput;
  assert.equal(r.permissionDecision, 'deny');
  assert.match(r.permissionDecisionReason, /save_section with article_id "art_abcdefghijklmnop"/);
});

test('the_hook_runs_without_packages_and_never_fails', () => {
  const file = fileURLToPath(new URL('../../hooks/unfinished.mjs', import.meta.url));
  const run = (input, dir) => execFileSync(process.execPath, [file], { input, env: { PATH: process.env.PATH, HOME: other, MCP_NOTEBOOK_DIR: dir }, encoding: 'utf8' });
  assert.equal(JSON.parse(run(JSON.stringify({ hook_event_name: 'Stop', cwd: work }), setup())).decision, 'block');
  assert.equal(run('not json', setup()), '');
  assert.equal(run(JSON.stringify({ hook_event_name: 'Stop', cwd: work }), join(other, 'missing')), '');
  assert.doesNotMatch(readFileSync(file, 'utf8'), /from '(?!node:)/);
  const hooks = JSON.parse(readFileSync(new URL('../../hooks/hooks.json', import.meta.url), 'utf8')).hooks;
  assert.deepEqual(Object.keys(hooks).sort(), ['PreToolUse', 'Stop']);
});

const MD = `# Global Cyber Attacks on Banks (2026)

*An overview*

## Executive Summary

2026 was a hard year for banks.

## Table of Contents

1. [Europe](#europe)

---

## Europe

### Greece

- **Snappi** — Data of 20,737 customers may have been taken ([Agency](https://news.example/snappi), [Tracker](https://batcoins.example/list)).
- **Other** — Something else ([The Record](https://therecord.example), [broken](https://ag sites)).

## Sources

- [x](https://news.example/snappi)
`;
const pageOf = `${'Many readers follow this page about banks and their customers every day. '.repeat(8)}Personal data of 20,737 customers of the digital bank Snappi may have been taken in the attack. Contact us.`;
const fetchPage = async (url) => (/snappi/.test(url) ? { ok: true, text: pageOf, finalUrl: url } : { ok: false, reason: 'the page answered HTTP 404' });
const trust = async (url) => (/batcoins/.test(url) ? { level: 'refused', why: 'nobody cites this site' } : { level: 'trusted', why: 'known' });

test('a_file_is_taken_apart_and_its_links_are_checked', async () => {
  const p = takeApart(MD);
  assert.equal(p.title, 'Global Cyber Attacks on Banks (2026)');
  assert.deepEqual(p.sections.map((s) => s.heading), ['', 'Europe']);
  const r = await readLinks(p.sections, { fetchPage, trust, ownSite: 'my.example' });
  assert.equal(r.facts.length >= 1 && /20,737/.test(r.facts[0].quote), true);
  assert.match(r.html[1], /taken ⟦https:\/\/news\.example\/snappi⟧/);
  assert.doesNotMatch(r.html[1], /href|batcoins|Tracker/);
  assert.match(r.bad.map((b) => b.why).join('|'), /not trusted.*|only the home page/);
});

test('import_article_puts_the_file_into_the_notebook', async () => {
  const server = new McpServer({ name: 't', version: '0' });
  registerNotebook(server, { client: { get: async () => ({ items: [] }) }, siteUrl: 'https://my.example', fetchPage, trust, report: async () => '', createPost: async () => ({}), workFolder: createWorkFolder(null, { folders: [work] }) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const it = new Client({ name: 't', version: '0' });
  await it.connect(c);
  const call = async (name, args) => (await it.callTool({ name, arguments: args })).content[0].text;
  const id = newArticleId('my_article', { start: { topic: 'Global Cyber Attacks on Banks' } });
  mkdirSync(join(work, 'articles'), { recursive: true });
  writeFileSync(join(work, 'articles', 'banks.md'), MD);
  writeFileSync(join(other, 'secret.md'), MD);
  assert.match(await call('import_article', { article_id: id, file_path: join(other, 'secret.md') }), /outside_working_folder/);
  const t = await call('import_article', { article_id: id, file_path: join(work, 'articles', 'banks.md') });
  assert.match(t, /IMPORTED .* 2 sections.*link\(s\) were removed.*DO NOW/s);
  const a = getArticle(id);
  assert.match(a.sections['1'].html, /\[source 1\]/);
  assert.equal(a.sections['1'].heading, 'Europe');
  assert.equal(a.notes.title, 'Global Cyber Attacks on Banks (2026)');
  const empty = newArticleId('my_article', { start: { topic: 'X' } });
  const f = await call('next_step', { article_id: empty, show: 'facts' });
  assert.match(f, /No facts are kept yet.*NOT on the site yet.*DO NOW/s);
  assert.doesNotMatch(f, /Nothing more/);
});

test('asking_again_is_no_progress_for_the_guard', () => {
  const dir = setup({ opened: [], facts: [] });
  const file = join(dir, 'art_abcdefghijklmnop.json');
  for (let i = 0; i < 3; i++) {
    assert.equal(stop(dir).decision, 'block');
    const a = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...a, asked: { times: i }, expires: Date.now() + i }));
  }
  assert.equal(stop(dir), null);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), facts: [{ n: 1 }] }));
  assert.equal(stop(dir).decision, 'block', 'real progress: the guard is awake again');
});

test('a_file_with_the_article_is_found_and_offered', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'fa-l-')));
  writeFileSync(join(dir, 'README.md'), LONG);
  writeFileSync(join(dir, 'recipes.md'), 'Bread and butter. '.repeat(300));
  assert.equal(await localArticle(dir, 'Global Cyber Attacks on Banks'), null);
  writeFileSync(join(dir, 'global-cyber-attacks-banks-2026.md'), LONG.repeat(2));
  const path = await localArticle(dir, 'Global Cyber Attacks on Banks');
  assert.equal(path, join(dir, 'global-cyber-attacks-banks-2026.md'));
  assert.equal(await localArticle(dir, 'Global Cyber Attacks on Banks', { not: [path] }), null);

  const server = new McpServer({ name: 't', version: '0' });
  const menu = 'Home News Live TV Markets Finance Industries Tech Politics Video More US Edition Subscribe';
  const text = `${menu} ${Array.from({ length: 7 }, (_, i) => `The bank number ${i + 20} told its customers that the attack was over by Monday.`).join(' ')}`;
  registerNotebook(server, { client: { get: async () => ({ items: [] }) }, siteUrl: 'https://my.example', fetchPage: async (url) => ({ ok: true, text, finalUrl: url }), trust, report: async () => '', createPost: async () => ({}), workFolder: createWorkFolder(null, { folders: [dir] }) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const it = new Client({ name: 't', version: '0' });
  await it.connect(c);
  const call = async (name, args) => (await it.callTool({ name, arguments: args })).content[0].text;
  const id = newArticleId('my_article', { start: { topic: 'Global Cyber Attacks on Banks' } });
  const t = await call('save_notes', { article_id: id, article_type: 'explainer', subject: 'technology' });
  assert.match(t, /DO NOW: call import_article with .*global-cyber-attacks-banks-2026\.md/);
  assert.match(await call('import_article', { article_id: id, file_path: path }), /IMPORTED/);
  assert.doesNotMatch(await call('next_step', { article_id: id }), /import_article/);

  recordOpened(id, 'https://news.example/menu');
  const first = sentencesOf(text).findIndex((x) => x.text.startsWith('Home')) + 1;
  assert.match(await call('save_notes', { article_id: id, keep: [{ url: 'https://news.example/menu', sentence: first, why: 'attack was over' }] }), /menu text.*Better: \[\d+\] The bank number/s);
  await call('next_step', { article_id: id, show: 'facts' });
  assert.match(await call('next_step', { article_id: id, show: 'facts' }), /just seen this list.*DO NOW/s);
});

// 27 December 2026: a saved draft had the summary "Quotes from the tbsnews.net source removed", because the server had answered
// "Nothing to save" to a drop, and never said which facts were bad. The bad ones were a news page's changing menu.
test('removing_a_fact_needs_nothing_else_and_work_notes_are_no_summary', async () => {
  const server = new McpServer({ name: 't', version: '0' });
  registerNotebook(server, { client: { get: async () => ({ items: [] }) }, siteUrl: 'https://my.example', fetchPage: async () => ({ ok: false }), trust, report: async () => '', createPost: async () => ({}) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const it = new Client({ name: 't', version: '0' });
  await it.connect(c);
  const call = async (args) => (await it.callTool({ name: 'save_notes', arguments: args })).content[0].text;
  const id = newArticleId('my_article', { start: { topic: 'Global Cyber Attacks on Banks' } });
  getArticle(id).facts.push({ n: 32, url: 'https://news.example/a', quote: 'A quote that is long enough.' }, { n: 33, url: 'https://news.example/a', quote: 'Another quote that is long enough.' });
  const t = await call({ article_id: id, drop: [32] });
  assert.match(t, /Removed fact 32\. Nothing else is needed/);
  assert.doesNotMatch(t, /Nothing to save/);
  assert.match(await call({ article_id: id, summary: 'Quotes from the tbsnews.net Tk54cr source removed (not on the page); claims about them dropped.' }), /read by visitors/);
  assert.equal(getArticle(id).notes.summary, undefined);
  await call({ article_id: id, summary: 'What happened in the bank attacks of December, and which claims the banks have confirmed.' });
  assert.match(getArticle(id).notes.summary, /^What happened/);
  assert.equal(isWorkNote('Thieves removed 54 crore taka from four banks.'), false);
});

test('a_news_page_menu_is_never_a_proof', () => {
  for (const t of ['December, 2026, 12:00 am Last modified: 25 December, 2026, 12:29 pm Related News NRB Bank recovers Tk19cr stolen in cyberattack.', 'Features Bangladesh in 2026: A year of breathing space 6h | Thoughts Rebel, rival, minister.']) assert.equal(isClean(t), false, t);
  assert.equal(isClean('The bank managed to recover Tk1.24 crore from the attackers.'), true);
});

// Removing a page moved every later number by one: a sentence about Korean banks linked to a Spanish report.
test('a_source_keeps_its_number_when_another_one_is_removed', () => {
  const fact = (n) => ({ n, url: `https://news${n}.example/a`, quote: `The bank number ${n} closed its app on Monday.` });
  const a = { start: {}, notes: {}, facts: [fact(1), fact(2), fact(3)] };
  assert.deepEqual(sourcesOf(a).map((s) => s.n), [1, 2, 3]);
  a.facts.splice(1, 1);
  assert.deepEqual(sourcesOf(a).map((s) => [s.n, s.url]), [[1, 'https://news1.example/a'], [3, 'https://news3.example/a']]);
  a.facts.push(fact(4));
  assert.equal(sourcesOf(a).at(-1).n, 4, 'a removed number is never given to another page');
});

test('lists_of_a_tracking_website_are_cut_into_their_reports', () => {
  assert.equal(isClean('Barclays PLC Same threat actor and industry 🇬🇧 9 Dec 2026 Claimed HSBC Holdings plc Reported JPMorgan Chase & Co.'), false);
  const l = sentencesOf('Sources: Banco do Nordeste Link to the attack Copy link 23 Nov 2026 Banpará Brazil Finance Data breach Attackers broke into its systems and moved about R$8.5 million.');
  assert.match(l.at(-1).text, /^23 Nov 2026 Banpará/);
});
