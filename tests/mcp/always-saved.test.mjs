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
import { registerNotebook } from '../../src/notebook.mjs';
import { createWorkFolder } from '../../src/workFolder.mjs';
import { getArticle, newArticleId } from '../../src/session.mjs';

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
