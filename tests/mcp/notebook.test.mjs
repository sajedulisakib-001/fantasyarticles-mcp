// A model with a small memory writes a whole article: every answer is short, and the server remembers everything.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createClient } from '../../src/client.mjs';
import { registerTools } from '../../src/tools.mjs';
import { registerImageTools } from '../../src/imageTools.mjs';
import { registerResearch } from '../../src/research.mjs';
import { registerPlaybook, reportSummary } from '../../src/playbook.mjs';
import { CARD_MAX, registerNotebook } from '../../src/notebook.mjs';
import { checkArticle } from '../../src/verify.mjs';
import { acceptTextValues } from '../../src/lenient.mjs';
import { createWorkFolder } from '../../src/workFolder.mjs';
import { classFor } from '../../src/quality.mjs';
import { sentencesOf } from '../../src/sentences.mjs';
import { ANSWER_MAX, SMALL_TOOLS, firstWords, fitAnswer, isSmall, smallByDefault } from '../../src/small.mjs';
import { createMcpServer } from '../../src/mcpServer.mjs';
import { sectionHtml } from '../../src/smallHtml.mjs';
import { getArticle, keepNotebooksIn, recordLookup } from '../../src/session.mjs';

const filler = 'This page explains the subject at length for students and other curious readers of all ages. '.repeat(120);
const PAGES = Object.fromEntries(['math.uni-a.edu', 'stats.uni-b.edu', 'www.nist.gov', 'en.wikipedia.org', 'notes.uni-c.edu'].map((h, i) => [`https://${h}/birthday`,
  `${filler}In a group of 23 people the chance that two share a birthday is about 50.${7 + i} percent. ${filler}There are 253 pairs of people in a group of ${23 + i} by this count.`]));
const fetchPage = async (url) => (PAGES[url] ? { ok: true, text: PAGES[url], finalUrl: url } : { ok: false, reason: 'the page answered HTTP 403' });
const folder = mkdtempSync(join(tmpdir(), 'fa-note-'));
const books = mkdtempSync(join(tmpdir(), 'fa-books-'));
const photo = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#a53' } }).jpeg().toBuffer();
const results = Array.from({ length: 12 }, (_, n) => ({ title: `Cake ${n}`, url: `https://img.example/${n}.jpg`, creator: 'Ann', license: 'by', license_version: '4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/', foreign_landing_url: `https://flickr.example/${n}`, filetype: 'jpg' }));
let site; let siteUrl; let saved = []; let mcp; let image = 80;

async function connect() {
  const server = new McpServer({ name: 't', version: '0' });
  acceptTextValues(server);
  const client = createClient({ siteUrl, token: 'test-token-0123456789' });
  const workFolder = createWorkFolder(null, { folders: [folder] });
  const { createPost } = registerTools(server, client, { siteUrl, manualDir: folder, workFolder, fetchPage, imagesFetch: async () => new Response(JSON.stringify({ results }), { headers: { 'Content-Type': 'application/json' } }) });
  registerResearch(server, { fetchPage });
  registerImageTools(server, { workFolder, fetchFile: async () => ({ ok: true, data: photo, type: 'image/jpeg' }) });
  registerPlaybook(server, { client, notebook: registerNotebook(server, { client, siteUrl, fetchPage, createPost, workFolder, report: reportSummary, check: (i, d) => checkArticle(i, { ...d, fetchPage }) }) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const it = new Client({ name: 't', version: '0' });
  await it.connect(c);
  return it;
}
before(async () => {
  site = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const path = req.url.replace('/api/ai/v1', '').split('?')[0];
      const base = siteUrl;
      let data = {};
      if (path === '/posts' && req.method === 'POST') { saved.push(JSON.parse(Buffer.concat(chunks))); data = { id: 555, image_id: 81, image_url: 'x', content: saved.at(-1).content }; }
      else if (path === '/posts') data = { items: [{ id: 31, title: 'Why light is fast', status: 'published' }, { id: 32, title: 'The number pi', status: 'published' }, { id: 33, title: 'Zero', status: 'published' }] };
      else if (/^\/posts\/\d+$/.test(path)) data = { id: 31, title: 'Why light is fast, told 7654321 times', url: `${base}/post-${path.split('/')[2]}` };
      else if (path === '/categories') data = Array.from({ length: 54 }, (_, i) => ({ id: i + 1, name: `Category number ${i}`, parent_id: i > 10 ? 1 : 0 })); // a plain list, as the site sends it
      else if (path === '/images') { const n = ++image; data = { id: n, url_big: `${base}/i/${n}.jpg` }; }
      else if (path === '/insights') data = { top_posts: [{ title: 'A' }], recommendations: ['Write more mathematics.'], data: {} };
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, data }));
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  siteUrl = `http://127.0.0.1:${site.address().port}`;
  keepNotebooksIn(books);
  mcp = await connect();
});
after(async () => { await mcp.close(); await new Promise((r) => site.close(r)); });
let longest = 0;
const call = async (name, args) => {
  const r = await mcp.callTool({ name, arguments: args });
  const t = r.content[0].text;
  longest = Math.max(longest, Buffer.byteLength(t));
  return t;
};
let seed = 7;
const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const made = () => ['ba', 'ko', 'ri', 'mu', 'te', 'sa', 'lo', 'ne'].reduce((w, x, i, all) => (i < 3 ? w + all[rnd(8)] : w), 'x');
/** A text of new, plain sentences: no numbers, no names, no repeats. */
const para = (s, n = 38) => `${s} ${Array.from({ length: n }, () => `For example, a ${made()} ${made()} ${made()} makes the ${made()} ${made()} grow ${made()}.`).join(' ')}`;
/** Answers a review page. careful: compares; careless: accepts everything. */
const reviewPages = [];
async function review(article_id, careful = true) {
  let t = await call('review_article', { article_id });
  for (let i = 0; i < 200 && !/REVIEW FINISHED|can't do the review|STEP \d/.test(t); i++) {
    if (/^REVIEW, /m.test(t)) reviewPages.push(t);
    if (/BEGINNER/.test(t)) { t = await call('review_article', { article_id, unclear: [], short_answer: t.split('---')[2].split('. ').slice(0, 4).join('. ').slice(0, 390) }); continue; }
    const items = [...t.matchAll(/^(\d+)\. (.*)\n((?: {3}.*\n?)*)/gm)].map(([, n, claim, lines]) => ({ n: Number(n), claim, lines: [...lines.matchAll(/^ {3}([abc])\) (.*)$/gm)].map((m) => [m[1], m[2]]) }));
    const own = Object.values(getArticle(article_id).sections).map((x) => x.html.replace(/\s*\[source \d+\]/g, '').replace(/\[post \d+[:\s]*([^\]]*)\]/g, '$1').replace(/<[^>]+>/g, '')).join('\n');
    const answers = items.map(({ n, claim, lines }) => {
      const nums = claim.match(/\d[\d.]*\d/g) || [];
      if (!careful) return { n, answer: 'proved', line: 'a' };
      if (!own.includes(claim)) return { n, answer: 'no' };
      const fits = lines.find(([, l]) => nums.length && nums.every((x) => l.includes(x)));
      return fits ? { n, answer: 'proved', line: fits[0] } : { n, answer: nums.length ? 'no' : 'explains' };
    });
    t = await call('review_article', { article_id, answers });
  }
  return t;
}

test('a_small_model_writes_the_whole_article_in_small_steps', async () => {
  let t = await call('start_article', { mode: 'my_article', topic: 'The birthday paradox' });
  const article_id = t.match(/art_[\w-]+/)[0];
  assert.match(t, /STEP 1 OF 8: TOPIC/);
  t = await call('save_notes', { article_id, topic: 'The birthday paradox', angle: 'Counts the pairs', article_type: 'explainer', subject: 'mathematics' });
  assert.match(t, /STEP 2 OF 8: RESEARCH/);
  for (const [i, kind] of ['trends', 'papers', 'encyclopedia', 'papers', 'news', 'papers'].entries()) recordLookup(article_id, { kind, source: `s${i}`, query: `question ${i}` });

  assert.match(await call('save_notes', { article_id, keep: [{ url: Object.keys(PAGES)[0], sentence: 1 }] }), /open it with read_source first/);
  for (const url of Object.keys(PAGES)) {
    const page = JSON.parse(await call('read_source', { article_id, url, find: '23 people' }));
    const n = Number(page.parts.find((p) => /share a birthday/.test(p)).match(/^\[(\d+)\]/)[1]);
    t = await call('save_notes', { article_id, keep: JSON.stringify([{ url, sentence: n, why: 'the chance for 23 people' }]) });
  }
  assert.match(t, /STEP 3 OF 8: PLAN/);
  const kept = getArticle(article_id).facts[0];
  assert.match(await call('save_notes', { article_id, keep: [{ url: kept.url, sentence: sentencesOf(PAGES[kept.url]).find((x) => x.text === kept.quote).n }] }), /already kept as fact 1/);
  assert.match(t, /54 Category number 53/, 'the whole category list fits');
  t = await call('save_notes', { article_id, title: 'Birthday Paradox: Why Only 23 People Are Enough', focus_keyword: 'birthday paradox', meta_title: 'Birthday Paradox: Why 23 People Are Enough',
    meta_description: 'The birthday paradox says 23 people are enough for a shared birthday in half of all groups. See why, step by step, with the pairs counted for you.', slug: 'birthday-paradox-23-people',
    summary: 'In a group of 23 people a shared birthday is more likely than not. Here is why.', tags: ['math', 'probability', 'birthday'], category_id: 12, outline: ['What is the birthday paradox?', 'Why are 23 people enough?', 'How many pairs are there?'] });
  assert.match(t, /STEP 4 OF 8: IMAGES/);
  // On this computer the featured image is designed, not just uploaded.
  assert.match(t, /DO NOW: the featured image first: .*design_featured_image/s);
  assert.match(t, /Featured image: design it with design_featured_image/);
  const found = JSON.parse(await call('find_images', { query: 'cake' })).images;
  for (const i of [0, 1]) {
    await call('fetch_image', { article_id, image_ref: found[i].image_ref });
    t = await call('upload_image', { article_id, image_ref: found[i].image_ref, alt: `A birthday cake with candles number ${i}`, caption: 'A cake' });
    assert.doesNotMatch(t, /"html"/);
  }
  t = await call('next_step', { article_id });
  assert.match(t, /STEP 5 OF 8: WRITE/);

  // Another model takes over after a restart: nothing in memory, no id.
  await mcp.close();
  getArticle(article_id).topicLost = true;
  mcp = await connect();
  t = await call('next_step', {});
  assert.ok(t.includes(article_id) && /STEP 5 OF 8/.test(t), t);

  t = await call('save_section', { article_id, section: '1', content: 'In 1987 there were 98765 people. [source 9]' });
  assert.match(t, /FIX NOW.*\[source 9\] doesn't exist.*98765/s);
  await call('save_section', { article_id, section: 'intro', content: para('The birthday paradox is a surprise of chance: 23 people are enough. [source 1]') });
  await call('save_section', { article_id, section: '1', content: `## What is it?\n\n${para('It is a **surprise** of chance. [source 2]')}\n\n[image 82]\n\n- one\n- two` });
  assert.match(await call('save_section', { article_id, section: '2', content: 'Too short.' }), /./);
  await call('save_section', { article_id, section: '2', content: `<p>${para('A group of 23 is enough. [source 3] The oldest cake weighed 4411 grams. See [post 31: why light is fast].', 40)}</p>` });
  await call('save_notes', { article_id, terms: [{ term: 'birthday paradox', meaning: 'a surprise of chance' }], derived_numbers: [{ value: '4411', working: '23 people times 191.78 grams' }] });
  await call('save_section', { article_id, section: '3', content: para('There are many pairs. [source 4] Read [post 32] too.', 39) });
  assert.match(await call('save_section', { article_id, section: '3', content: para('There are many pairs. [source 4]') }), /1 more link\(s\) to our own posts/);
  await call('save_section', { article_id, section: '3', content: para('There are many pairs. [source 4] Read [post 32] too.', 39) });
  t = await call('save_section', { article_id, section: 'faq', content: '### Is it a real paradox?\nNo, it only feels like one. [source 5]\n\n### Do leap years matter?\nVery little.' });
  assert.match(t, /STEP 6 OF 8: POLISH/);
  assert.match(await call('save_article', { article_id }), /NOT SAVED/);
  assert.match(await call('next_step', { article_id, show: 'section 1' }), /<strong>surprise<\/strong>/);
  t = await call('save_notes', { article_id, skills_used: ['humanizer', 'copywriting'] });
  assert.match(t, /STEP 7 OF 8: REVIEW/);
  assert.match(await call('save_article', { article_id }), /NOT SAVED/, 'no saving without the review');
  // A careless reader falls for the wrong statements and gets nowhere.
  assert.match(await review(article_id, false), /can't do the review.*stronger model/s);
  assert.equal(Object.values(getArticle(article_id).review.verdicts).filter((v) => v.answer === 'proved' && !v.lines.length).length, 0);
  getArticle(article_id).review = null;
  // A statement without proof has to go.
  t = await review(article_id);
  assert.match(t, /no proof on your pages.*The oldest cake weighed 4411 grams/s, t);
  await call('save_section', { article_id, section: '2', content: `<p>${para('A group of 23 is enough. [source 3] See [post 31: why light is fast].', 40)}</p>` });
  t = await review(article_id);
  assert.match(t, /REVIEW FINISHED/, t);
  // The full rules come first and after a mistake; while answers are accepted, a short reminder saves tokens.
  const easy = reviewPages.filter((p) => /^Page kept/.test(p));
  const full = reviewPages.filter((p) => !/^Page kept/.test(p));
  assert.ok(easy.length && full.some((p) => /^THROWN AWAY/.test(p)), `${easy.length} ${full.length}`);
  for (const p of full) assert.match(p, /Judge only by these lines.*\n.*answer "proved" \+ line/s);
  for (const p of easy) assert.match(p, /^REVIEW, \d+ statement\(s\) left\. Same rules: .*wrong on purpose\.$/m);
  for (const p of easy) assert.doesNotMatch(p, /Judge only by these lines/);
  assert.ok(Math.max(...easy.map((p) => p.split('\n').find((l) => l.startsWith('REVIEW,')).length)) < 260);
  t = await call('save_article', { article_id });
  assert.match(t, /DRAFT SAVED: post 555/, t);
  const file = t.match(/browser: (\/.*?\.html)/)[1];
  assert.ok(file.startsWith(join(realpathSync(folder), 'fantasyarticles-reports')));
  const page = readFileSync(file, 'utf8');
  assert.match(page, /Passed every check|look at this first/);
  assert.match(page, /#:~:text=/);
  assert.doesNotMatch(page, /<script/i);

  const post = saved.at(-1);
  assert.match(post.content, /^<p>/);
  assert.match(post.content, /<h2>What is the birthday paradox\?<\/h2>/);
  assert.match(post.content, /<figure><img src="[^"]+\/i\/82\.jpg"/);
  assert.match(post.content, /<a href="http:\/\/127\.0\.0\.1:\d+\/post-31">why light is fast<\/a>/);
  assert.equal((post.content.match(/<h2>Sources<\/h2>/g) || []).length, 1);
  assert.doesNotMatch(post.content, /\[(source|image|post) |##|\*\*/);
  assert.equal(post.image_id, 81);
  assert.equal(post.meta_keywords, 'birthday paradox, math, probability, birthday');
  await call('save_article', { article_id });
  assert.equal(saved.length, 1, 'the same article is never saved twice');
  assert.ok(longest <= 4096, `the longest answer has ${longest} bytes`);
});

test('the_notebook_file_is_private_and_strange_ids_are_refused', async () => {
  const [file] = readdirSync(books);
  if (process.platform !== 'win32') assert.equal(statSync(join(books, file)).mode & 0o077, 0);
  for (const id of ['../../etc/passwd', 'art_x', '']) assert.equal(getArticle(id), null);
});

test('sentences_are_exact_pieces_of_the_page', () => {
  const page = `Dr. Smith said so in 1999. ${'word '.repeat(200)}end. আমি বাংলায় গান গাই এবং সেটি অনেক দীর্ঘ একটি বাক্য। Last one here is short but still long enough to be kept.`;
  const list = sentencesOf(page);
  assert.ok(list.every((s) => page.includes(s.text) && s.text.length <= 290));
  assert.deepEqual(list.map((s) => s.n), list.map((_, i) => i + 1));
});

test('markdown_becomes_html', () => {
  assert.equal(sectionHtml('| A | B |\n|---|---|\n| 1 | **2** |'), '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td><strong>2</strong></td></tr></table>');
  assert.equal(sectionHtml('### Why?\nBecause.\n1. one\n2. two'), '<h3>Why?</h3>\n<p>Because.</p>\n<ol><li>one</li><li>two</li></ol>');
  assert.equal(sectionHtml('<h2>X</h2><p>Kept</p>'), '<p>Kept</p>');
});

test('small_mode_offers_a_short_list_of_tools', async () => {
  const size = async (small) => {
    if (small) process.env.SMALL_CONTEXT = 'on'; else delete process.env.SMALL_CONTEXT;
    const server = createMcpServer({ siteUrl: 'http://127.0.0.1:1', token: 'test-token-0123456789' });
    delete process.env.SMALL_CONTEXT;
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    const it = new Client({ name: 't', version: '0' });
    await it.connect(c);
    const { tools } = await it.listTools();
    await it.close();
    return { names: tools.map((t) => t.name).sort(), size: JSON.stringify(tools).length };
  };
  const [all, small] = [await size(false), await size(true)];
  assert.deepEqual(small.names, [...SMALL_TOOLS].sort());
  // A fixed budget: the full list itself gets shorter, as long notes move to search_knowledge.
  assert.ok(small.size < 26000 && small.size < all.size * 0.55, `${small.size} of ${all.size}`);
  assert.equal(firstWords('One sentence here. Another one follows that is long.', 30), 'One sentence here.');
});

test('answers_fit_before_an_app_cuts_them', () => {
  const items = Array.from({ length: 60 }, (_, i) => ({ id: i, title: `আমার লেখা ${i}`, url: `https://site.example/${'x'.repeat(130)}${i}`, summary: 'long words '.repeat(60), license_url: 'x' }));
  const t = fitAnswer(JSON.stringify({ items, page: 1 }));
  const d = JSON.parse(t);
  assert.ok(Buffer.byteLength(t) <= ANSWER_MAX && d.items.length > 5 && d.shortened);
  assert.equal(d.items[0].url, items[0].url, 'addresses stay whole');
  assert.ok(Buffer.byteLength(fitAnswer('ক'.repeat(5000))) <= ANSWER_MAX);
  assert.equal(fitAnswer('{"a": 1}'), '{"a": 1}');
});

test('the_company_s_own_site_is_an_original_source_about_that_company', () => {
  const about = 'In 2007 Apple showed the phone. The press said Apple had changed it. Today space and history matter, says history.';
  assert.equal(classFor('https://www.apple.com/newsroom/2007/x', about), 'primary');
  assert.equal(classFor('https://www.apple.com/newsroom/2007/x', 'A text on bread.'), 'other');
  assert.equal(classFor('https://www.history.com/x', about), 'other');
  assert.equal(classFor('https://www.macrumors.com/x', about), 'other');
  assert.equal(classFor('https://www.tata.co.in/x', 'In 1868 the founder of Tata began, and later Tata grew.'), 'primary');
  assert.equal(classFor('https://www.computerhistory.org/x'), 'primary');
});

test('a_strange_slug_or_a_link_cannot_move_the_report', async () => {
  const outside = mkdtempSync(join(tmpdir(), 'fa-out-'));
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'fa-in-')));
  const w = createWorkFolder(null, { folders: [work] });
  symlinkSync(join(outside, 'x.html'), join(work, 'a-check-report.html'));
  writeFileSync(join(outside, 'x.html'), 'mine');
  await assert.rejects(w.allow(join(work, 'a-check-report.html')), /outside_working_folder/);
  assert.equal(readFileSync(join(outside, 'x.html'), 'utf8'), 'mine');
});

test('an_agent_that_asks_again_and_again_is_stopped_with_the_next_call', async () => {
  // 26 December 2026: after "Yes, install them" a weak model called next_step eight times and got the same text eight times.
  let t = await call('start_article', { mode: 'my_article', topic: 'Global Cyber Attacks on Banks', angle: 'Recent attacks, by country' });
  const article_id = t.match(/art_[\w-]+/)[0];
  assert.doesNotMatch(t, /install them|npx/i);
  await call('next_step', { article_id });
  await call('next_step', { article_id });
  t = await call('next_step', { article_id });
  assert.match(t, /^STOP CALLING next_step: you called it 3 times/);
  assert.match(t, /still needed: article_type; subject\)/, 'the topic of the user is already kept');
  assert.match(t, /DO NOW: call save_notes with \{"article_id":"art_/);
  t = await call('save_notes', { article_id, article_type: 'news', subject: 'technology' });
  assert.match(t, /STEP 2 OF 8.*Wikipedia does not count.*DO NOW: call news_search with/s);
  assert.ok(Buffer.byteLength(t) <= 4096);
});

test('a_forgotten_article_id_is_filled_in_on_the_users_own_computer', async () => {
  for (const [remote, ok] of [[false, true], [true, false]]) {
    const server = createMcpServer({ siteUrl: 'http://127.0.0.1:1', token: 'test-token-0123456789', remote });
    const [c, s2] = InMemoryTransport.createLinkedPair();
    await server.connect(s2);
    const it = new Client({ name: 't', version: '0' });
    await it.connect(c);
    const r = await it.callTool({ name: 'save_notes', arguments: { angle: 'kept without an id' } }).catch((e) => ({ content: [{ text: e.message }] }));
    assert.equal(/angle saved/.test(r.content[0].text), ok, r.content[0].text);
    await it.close();
  }
});

test('with_context_mode_small_mode_is_on_unless_the_user_said_no', () => {
  const home = mkdtempSync(join(tmpdir(), 'fa-cm-'));
  const env = {};
  assert.equal(smallByDefault(env, home), false);
  mkdirSync(join(home, '.claude', 'plugins', 'cache', 'context-mode'), { recursive: true });
  assert.equal(smallByDefault(env, home), true);
  assert.equal(env.SMALL_CONTEXT, 'on');
  const off = { SMALL_CONTEXT: 'off' };
  assert.equal(smallByDefault(off, home), false);
  assert.equal(isSmall(off), false);
});
