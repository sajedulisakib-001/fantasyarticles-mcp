// The article's notebook: the server remembers the topic, quotes, sections and pictures, and gives the agent one small step at a
// time. An agent with a small memory, or another model that takes over in the middle, only has to call next_step.
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { articleHtml } from './html.mjs';
import { creditFor, rememberCredit } from './images.mjs';
import { fetchPage as defaultFetchPage, pageText } from './netguard.mjs';
import { checkNumbers } from './numbers.mjs';
import { copiedMessage, copiedSentences } from './copied.mjs';
import { classFor, countingSources, isStrong } from './quality.mjs';
import { LIMITS, RULES } from './rules.mjs';
import { getArticle, keep, latestArticle, receiptsOf, wasOpened } from './session.mjs';
import { cutBytes } from './small.mjs';
import { sectionHtml } from './smallHtml.mjs';
import { sentencesOf } from './sentences.mjs';
import { REQUIRED_SKILLS_QUESTION, missingRequiredSkills, skillName } from './skills.mjs';
import { ARTICLE_TYPES, SUBJECTS } from './verify.mjs';
import { STRONG_SUBJECTS, STRONG_TYPES, checkArticle, datesIn, withoutExamples } from './verify.mjs';

/** No answer of these tools is longer (bytes): about 1,000 tokens. */
export const CARD_MAX = 3900;
const TYPES_FILE = fileURLToPath(new URL('../playbook/article-types.md', import.meta.url));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const cut = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const words = (html) => { const t = pageText(html); return t ? t.split(' ').length : 0; };
const siteOf = (url) => new URL(url).hostname.replace(/^www\./, '');
const text = (t, isError = false) => ({ ...(isError ? { isError } : {}), content: [{ type: 'text', text: cutBytes(t, CARD_MAX) }] });
const fail = (t) => text(t, true);
const STEPS = ['TOPIC', 'RESEARCH', 'PLAN', 'IMAGES', 'WRITE', 'POLISH', 'SAVE'];
const PLAN_FIELDS = ['title', 'focus_keyword', 'meta_title', 'meta_description', 'slug', 'summary', 'category_id', 'tags'];

/** The rules of one article type, from the playbook. */
function typeRules(type) {
  const s = readFileSync(TYPES_FILE, 'utf8').split(/^## /m).find((x) => x.split('\n')[0].includes(`(\`${type}\`)`)) || '';
  return cut(s.split('\n').slice(1).join(' '), 900);
}
const SUBJECT_RULES = {
  health: 'Say plainly that this is not medical advice and that readers should ask a doctor or pharmacist.',
  money: 'Say plainly that this is not financial advice. Give every price or rate its date.',
  law_politics: 'Stay neutral: official sources first, both sides, no predictions.',
};

const sourcesOf = (a) => { // one entry for each page, numbered in the order it was first used
  const about = [a.notes.topic, a.notes.angle, ...a.facts.map((f) => f.quote)].join('\n');
  const out = [];
  for (const f of a.facts) if (!out.some((s) => s.url === f.url)) out.push({ n: out.length + 1, url: f.url, site: siteOf(f.url), class: classFor(f.url, about) });
  return out;
};
const sectionKeys = (a) => Object.keys(a.sections).sort((x, y) => { const v = (k) => (k === 'intro' ? 0 : k === 'faq' ? 99 : Number(k)); return v(x) - v(y); });

/** Where the article stands: the step to do now and what it still needs. Worked out from what is saved, never from what the agent says. */
export function stepOf(a) {
  const n = a.notes;
  const need = [];
  if (a.post_id) return { step: 8, need };
  if (!n.topic) need.push('topic');
  if (!n.article_type) need.push('article_type');
  if (!n.subject) need.push('subject');
  const skills = missingRequiredSkills(n.required_skills_installed);
  if (skills.length) need.push(`required_skills_installed (${skills.join(', ')})`);
  if (need.length) return { step: 1, need };
  const r = receiptsOf(a);
  const counting = countingSources(sourcesOf(a));
  const sites = new Set(counting.map((s) => s.site)).size;
  if (counting.length < a.targets.sources) need.push(`quotes from ${a.targets.sources - counting.length} more good source(s) (videos and social posts don't count, and only one encyclopaedia page does)`);
  if (sites < a.targets.sites) need.push(`${a.targets.sites - sites} more different website(s)`);
  if ((STRONG_SUBJECTS.includes(n.subject) || STRONG_TYPES.includes(n.article_type)) && !counting.some((s) => isStrong(s.class))) need.push('a quote from an official or scholarly source: the website of the company or organisation the article is about, a .gov or .edu page, a museum, an archive, or a paper (research with openalex, crossref, pubmed, internet_archive). None of the pages kept so far counts as one: open a different website');
  if (r.lookups < a.targets.lookups) need.push(`${a.targets.lookups - r.lookups} more lookup(s) with find_trends or research, each a new question`);
  if (r.kinds.length < a.targets.kinds) need.push(`lookups of ${a.targets.kinds - r.kinds.length} more kind(s); so far: ${r.kinds.join(', ') || 'none'}`);
  if (need.length) return { step: 2, need };
  need.push(...PLAN_FIELDS.filter((f) => !n[f] || (Array.isArray(n[f]) && !n[f].length)));
  if (need.length) return { step: 3, need };
  if (a.images.length < a.targets.imagesMin) return { step: 4, need: [`${a.targets.imagesMin - a.images.length} more image(s)`] };
  const keys = sectionKeys(a);
  if (!keys.includes('intro')) need.push('section "intro"');
  const numbered = keys.filter((k) => /^\d+$/.test(k)).length;
  if (numbered < LIMITS.sections) need.push(`${LIMITS.sections - numbered} more numbered section(s)`);
  if (!['news', 'fact_check'].includes(n.article_type) && !keys.includes('faq')) need.push('section "faq"');
  const total = keys.reduce((sum, k) => sum + words(a.sections[k].html), 0);
  if (total < LIMITS.words) need.push(`${LIMITS.words - total} more words`);
  const all = keys.map((k) => a.sections[k].html).join(' ');
  const own = new Set([...all.matchAll(/\[post (\d+)/gi)].map((m) => m[1])).size;
  if (own < LIMITS.internalLinks && !a.few_posts) need.push(`${LIMITS.internalLinks - own} more link(s) to our own posts with [post N] inside a sentence`);
  const dates = datesIn(pageText(all.replace(/\[(?:source|image|post) \d+/gi, ' '))).size;
  if (STRONG_TYPES.includes(n.article_type) && dates < LIMITS.historyYears) need.push(`${LIMITS.historyYears - dates} more different year(s): add a short timeline with dates from your facts`);
  for (const i of a.images.filter((x) => x.id !== featuredOf(a))) if (!new RegExp(`\\[image ${i.id}\\]`, 'i').test(all)) need.push(`[image ${i.id}] in the section it belongs to`);
  if (need.length) return { step: 5, need };
  if (!(n.skills_used || []).some((s) => skillName(s) === 'humanizer')) return { step: 6, need: ['humanizer in skills_used, after you really ran it on the sections'] };
  return { step: 7, need };
}
const featuredOf = (a) => String(a.notes.image_id ?? a.images[0]?.id ?? '');

const factLine = (f, a) => `${f.n}. [source ${sourcesOf(a).find((s) => s.url === f.url).n}] "${f.quote}"${f.why ? ` (${cut(f.why, 90)})` : ''}`;
function head(id, a, step) {
  const n = a.notes;
  const keys = sectionKeys(a);
  return [`ARTICLE ID: ${id} · ${step > 7 ? 'SAVED' : `STEP ${step} OF 7: ${STEPS[step - 1]}`}`,
    'All your work is kept here. Lost the thread, or a new model? Call next_step with this id; never start again.',
    n.topic && `Topic: ${cut(n.topic, 160)}${n.angle ? ` · Angle: ${cut(n.angle, 160)}` : ''}`,
    n.article_type && `Type: ${n.article_type} · Subject: ${n.subject}`,
    a.facts.length && `Kept: ${a.facts.length} quotes from ${sourcesOf(a).length} pages · ${a.images.length} images · sections: ${keys.join(', ') || 'none'} (${keys.reduce((s, k) => s + words(a.sections[k].html), 0)} words)`,
  ].filter(Boolean);
}

/**
 * @param {{client, siteUrl?, fetchPage?, remote?: boolean, report?: (client, langId) => Promise<string>, createPost: Function, workFolder?, note?: Function}} deps
 */
export function registerNotebook(server, { client, siteUrl, fetchPage = defaultFetchPage, report, createPost, check = checkArticle }) {
  const ids = { article_id: z.string().max(100).describe('The ARTICLE ID') };
  const lost = 'validation_failed: unknown article_id. Call next_step without an id to find the last article, or start_article for a new one.';
  const open = (id) => {
    const a = getArticle(id);
    // After a restart the credits of uploaded images come back from the notebook.
    if (a) for (const i of a.images) if (!creditFor(i.id)) rememberCredit(i.id, i.credit, i.info || {});
    return a;
  };
  const pageOf = async (a, url) => {
    if (!a.pages.has(url)) {
      const p = await fetchPage(url);
      if (!p.ok) return null;
      a.pages.set(url, p.text);
    }
    return a.pages.get(url);
  };
  const quietly = async (fn, other = '') => { try { return await fn(); } catch { return other; } };

  async function categoryLines() {
    const items = (await client.get('/categories'))?.items || [];
    const inside = (p) => items.filter((c) => String(c.parent_id || 0) === String(p));
    const known = new Set(items.map((c) => String(c.id)));
    const top = items.filter((c) => !c.parent_id || !known.has(String(c.parent_id)));
    return top.map((c) => `${c.id} ${c.name}${inside(c.id).length ? `: ${inside(c.id).map((x) => `${x.id} ${x.name}`).join(', ')}` : ''}`).join(' | ');
  }
  async function ownPosts(a) {
    const search = [...new Set(`${a.notes.focus_keyword || ''} ${a.notes.topic}`.match(/[\p{L}]{4,}/gu) || [])].sort((x, y) => y.length - x.length).slice(0, 3);
    const found = new Map();
    const latest = await client.get('/posts').catch(() => null);
    if (latest && (latest.items || []).length < 3) { a.few_posts = true; return 'none that fit yet'; }
    for (const l of await Promise.all([...search.map((q) => client.get('/posts', { q }).catch(() => null)), latest])) {
      for (const p of l?.items || []) if (found.size < 8 && (!p.status || p.status === 'published')) found.set(p.id, p.title);
    }
    return [...found].map(([i, t]) => `[post ${i}] ${cut(t, 80)}`).join(' | ');
  }

  /** The card for the step the article is at. */
  async function card(id) {
    const a = open(id);
    const { step, need } = stepOf(a);
    const out = head(id, a, step);
    const missing = need.length ? `STILL NEEDED: ${need.join('; ')}.` : '';
    if (step === 1) {
      out.push(missing);
      if (a.start.cut) out.push(a.start.cut);
      else if (a.start.topic) out.push(`The user's topic: "${cut(a.start.topic, 300)}". Keep it.`);
      if (a.start.language) out.push(`The user asked for the language "${cut(a.start.language, 40)}": write in it.`);
      if (a.start.langId) out.push(`Write for lang_id ${a.start.langId}: pass it to list_posts.`);
      for (const k of ['angle', 'audience', 'tone']) if (a.start[k]) out.push(`The user's ${k}: ${cut(a.start[k], 150)}`);
      if (a.start.info) out.push(`The user's own notes (use and check them; next_step show "material" gives all): ${cut(a.start.info, 500)}`);
      out.push(`1. Skills: humanizer, find-skills, content-strategy and copywriting must be installed. If all are there, ask nothing. If one is missing, ask the user "${REQUIRED_SKILLS_QUESTION}" (Yes / No). No: stop. Yes: get_playbook part "skills" says how.`);
      if (!a.start.topic) {
        out.push('2. Topic: find_trends and your own web search show what people look up now. Take one clear question with good sources, on a subject the site has little about, that list_posts shows we don\'t have yet.');
        out.push(cut(await quietly(() => report(client, a.start.langId)), 700));
      } else out.push('2. Angle: find what the top results leave out.');
      out.push(`3. save_notes: topic, angle (what this article gives that others don't), article_type (${ARTICLE_TYPES.join(', ')}), subject (one of its list), required_skills_installed.`);
      out.push(`${RULES.religion.text} ${RULES.workingFolder.text}`);
    } else if (step === 2) {
      out.push(missing);
      out.push('Repeat until nothing is needed: a) research (2 to 5 words; try wikipedia, openalex, crossref, pubmed, news …) or your own web search; b) read_source on one good page, with find for the fact you need; '
        + 'c) at once save_notes keep [{url, sentence, why}] with the numbers of the 1 to 3 sentences you will use. Then forget the page.');
      out.push('Prefer official bodies, universities, papers and established news. Keep at least 2 sentences with concrete numbers: the article may only use numbers from kept pages. A page that can\'t be read: take another, never a way around.');
      out.push(`Rules of this type: ${typeRules(a.notes.article_type)}`);
      if (a.facts.length) out.push('Kept so far:', ...a.facts.slice(-6).map((f) => cut(factLine(f, a), 170)));
    } else if (step === 3) {
      out.push(missing, 'Use the copywriting skill. save_notes:');
      out.push('- focus_keyword: the 2 to 5 words a reader would type. Its words must be in title, meta_title, meta_description, slug and the first 100 words.');
      out.push('- title 50 to 65 characters, true, no clickbait; meta_title 25 to 60; meta_description 120 to 160; slug like "why-time-slows-down"; summary 1 to 2 sentences (at least 40 characters); 3 to 6 tags; category_id.');
      out.push('- outline: the questions of your 3 to 6 sections, in order.');
      out.push(`Categories: ${cut(await quietly(categoryLines, 'could not be read: use list_categories'), 1500)}`);
      out.push('Your facts:', ...a.facts.map((f) => cut(`${f.n}. ${f.quote}`, 110)));
    } else if (step === 4) {
      out.push(missing, `For each image: find_images with 1 to 3 words for a thing a camera can see (without source: it searches all); fetch_image to look at one; upload_image with image_ref, article_id "${id}", alt (what it really shows) and caption.`);
      out.push(`The first is the featured image, the others go inside the text. Each must show this article's subject, not only something near it. ${RULES.imageDownload.text}`);
      if (a.images.length) out.push(...a.images.map((i) => `Have: [image ${i.id}] ${cut(i.alt, 120)}`));
    } else if (step === 5) {
      out.push(missing, `Title: ${a.notes.title} · Focus keyword: ${a.notes.focus_keyword}${a.notes.outline ? ` · Outline: ${cut(a.notes.outline.join(' | '), 400)}` : ''}`);
      out.push('Write ONE section, save_section, then the next. Sections: "intro" (no heading: a surprising fact, then the direct answer, with the keyword in the first 100 words), "1", "2", "3" … (heading = the reader\'s question; 120 to 250 words each), "faq" (3 to 5 questions as ### headings with short answers). The Sources list and all links are made for you.');
      out.push('Cite with [source N] after the sentence, each source once per paragraph. Put [image N] on its own line. Link 2 of our posts with [post N]. Say facts in your own words: a sentence copied from a page is refused. Use only numbers from your facts; for one you calculated, first save_notes derived_numbers. Plain words, short paragraphs, no "delve", "testament to", "in today\'s world".');
      if (SUBJECT_RULES[a.notes.subject]) out.push(SUBJECT_RULES[a.notes.subject]);
      out.push(`Images: ${a.images.map((i) => `[image ${i.id}]${i.id === featuredOf(a) ? ' (featured, not in the text)' : ''} ${cut(i.alt, 50)}`).join(' | ')}`);
      out.push(`Our posts: ${cut(await quietly(() => ownPosts(a), 'use list_posts'), 480)}`);
      out.push('FACTS (all: next_step show "facts"):');
      for (const f of a.facts) { const l = factLine(f, a); if (Buffer.byteLength(`${out.join('\n')}${l}`) > CARD_MAX - 60) break; out.push(l); }
    } else if (step === 6) {
      out.push(missing, 'Open the humanizer skill\'s SKILL.md. Then for each section: next_step show "section 1" gives its text; rewrite what sounds machine-made, without changing facts, numbers or [marks]; save_section again with the same section name.');
      out.push(`Sections: ${sectionKeys(a).join(', ')}. When all are done: save_notes skills_used ["humanizer", "copywriting", …], only the skills you really used.`);
    } else if (step === 7) {
      out.push(`Call save_article with this article_id. It puts the article together, checks everything and saves the draft. If it lists errors, fix only those (save_section, save_notes) and call it again.${a.checks ? ` Checks so far: ${a.checks}.` : ''}`);
    } else {
      out.push(`The draft is saved as post ${a.post_id}. Tell the user its id and title, the sources, the images and the skills you used, and that they publish it in the admin. If you have create_social_image, offer a picture for Facebook and Instagram. ${RULES.reportOnly.text}`);
    }
    return out.filter(Boolean).join('\n');
  }

  server.registerTool('next_step', {
    title: 'What to do now',
    description: 'Your memory for the article: says which step to do now, what is still needed and what is already kept. Call it after start_article, after every step, and whenever you are unsure, '
      + 'your context was cut, or you took over from another model (without article_id it opens the last article). show gives kept things back.',
    inputSchema: { article_id: z.string().max(100).optional().describe('The ARTICLE ID; leave out if you lost it'),
      show: z.string().max(40).optional().describe('"facts", "facts 2" (next page), "section intro", "section 1", "faq", "material" or "material 2"') },
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ article_id: given, show }) => {
    const id = given || latestArticle();
    const a = id && open(id);
    if (!a) return fail(given ? lost : 'There is no unfinished article on this computer. Don\'t look for one anywhere else: call start_article now with mode "article_of_the_day", or "my_article" and the user\'s topic.');
    const [, what, page] = String(show || '').toLowerCase().match(/^\s*(?:section\s+)?(\w+)(?:\s+(\d+))?\s*$/) || [];
    if (what === 'facts' || what === 'material') {
      const all = what === 'facts' ? a.facts.map((f) => factLine(f, a)).join('\n') : a.start.info || 'The user gave no notes.';
      const size = 3500;
      const n = Number(page || 1);
      return text(`${all.slice((n - 1) * size, n * size) || 'Nothing more.'}${all.length > n * size ? `\n(more: show "${what} ${n + 1}")` : ''}`);
    }
    if (what) {
      const s = a.sections[what];
      if (!s) return fail(`There is no "${what}". Sections: ${sectionKeys(a).join(', ') || 'none yet'}.`);
      return { content: [{ type: 'text', text: `Section "${what}"${s.heading ? `, heading: ${s.heading}` : ''}\n${s.html}` }] };
    }
    return text(await card(id));
  });

  const short = (max, min = 1) => z.string().min(min).max(max).optional();
  server.registerTool('save_notes', {
    title: 'Keep something for the article',
    description: 'Write into the article\'s notebook, so you never have to remember it: decisions, quotes, search fields. Send only the fields you have now; the others stay. '
      + 'keep: sentences of a page you opened with read_source, by their number: the server stores the exact words.',
    inputSchema: {
      ...ids,
      keep: z.array(z.object({ url: z.string().url(), sentence: z.number().int().min(1).describe('The [number] read_source showed'), why: z.string().max(200).optional().describe('What it proves') })).max(10).optional(),
      drop: z.array(z.number().int()).max(40).optional().describe('Numbers of kept facts to remove'),
      topic: short(300), angle: short(500),
      article_type: z.enum(ARTICLE_TYPES).optional(), subject: z.enum(SUBJECTS).optional(),
      required_skills_installed: z.array(z.string().max(100)).max(20).optional(), skills_used: z.array(z.string().max(100)).max(20).optional(),
      title: short(255), focus_keyword: short(80, 2), meta_title: short(255), meta_description: short(500), slug: short(255),
      summary: short(1000, 40), category_id: z.number().int().positive().optional(), tags: z.array(z.string().min(1).max(50)).min(LIMITS.tagsMin).max(LIMITS.tagsMax).optional(),
      outline: z.array(z.string().max(200)).max(12).optional(), image_id: z.number().int().positive().optional().describe('The featured image, when it is not the first one'),
      derived_numbers: z.array(z.object({ value: z.string().min(1).max(60), working: z.string().min(3).max(300) })).max(30).optional().describe('Numbers you calculated, with the working from kept numbers'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ article_id: id, keep: sentences, drop, ...fields }) => {
    const a = open(id);
    if (!a) return fail(lost);
    const before = stepOf(a).step;
    const said = [];
    const problems = [];
    if (drop?.length) a.facts = a.facts.filter((f) => !drop.includes(f.n));
    for (const k of sentences || []) {
      if (!wasOpened(a, k.url)) { problems.push(`${k.url}: open it with read_source first.`); continue; }
      const page = await pageOf(a, k.url);
      const s = page && sentencesOf(page).find((x) => x.n === k.sentence);
      if (!s) { problems.push(`${k.url}: no sentence ${k.sentence} on this page.`); continue; }
      if (s.text.length < 20) { problems.push(`Sentence ${k.sentence} is too short to prove anything: take another.`); continue; }
      const twin = a.facts.find((f) => f.url === k.url && f.quote === s.text);
      if (twin) { problems.push(`already kept as fact ${twin.n}; saving it again changes nothing.`); continue; }
      const fact = { n: Math.max(0, ...a.facts.map((f) => f.n)) + 1, url: k.url, quote: s.text, why: k.why };
      a.facts.push(fact);
      said.push(`Kept as fact ${fact.n}: "${cut(s.text, 160)}"`);
    }
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) { a.notes[k] = v; said.push(`${k} saved`); }
    keep(id);
    const { step, need } = stepOf(a);
    const top = [...said, ...problems.map((p) => `NOT KEPT: ${p}`)].join('\n') || 'Nothing to save: send at least one field.';
    if (step !== before) return text(`${cut(said.join(' · '), 300)}\n\n${await card(id)}`);
    return text(`${top}\nSTEP ${step} OF 7: ${STEPS[step - 1] || 'DONE'}. ${need.length ? `STILL NEEDED: ${need.join('; ')}.` : 'Call next_step.'}`, !said.length && problems.length > 0);
  });

  server.registerTool('save_section', {
    title: 'Save one section',
    description: 'Save one section of the article as you write it (HTML or Markdown). It is checked at once. Marks: [source 2] cites a kept source, [image 80] shows an image, [post 31] links our post. '
      + 'Saving the same section again replaces it. Never send the whole article.',
    inputSchema: { ...ids, section: z.string().regex(/^(intro|faq|[1-9]|1[0-2])$/i).describe('"intro", "1" to "12", or "faq"'),
      heading: z.string().max(200).optional().describe('The heading, a reader\'s question; not for intro'), content: z.string().min(1).max(12000).describe('The text of this section only') },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ article_id: id, section, heading, content }) => {
    const a = open(id);
    if (!a) return fail(lost);
    const key = section.toLowerCase();
    const old = a.sections[key];
    const title = key === 'intro' ? '' : key === 'faq' ? 'FAQ' : heading?.trim() || old?.heading || a.notes.outline?.[Number(key) - 1];
    if (key !== 'intro' && !title) return fail(`Give section "${key}" a heading: the question it answers.`);
    const html = sectionHtml(articleHtml(content));
    if (!words(html)) return fail('This section has no text.');
    const fix = [];
    const sources = sourcesOf(a);
    for (const [, n] of html.matchAll(/\[source (\d+)\]/gi)) if (!sources.some((s) => s.n === Number(n))) fix.push(`[source ${n}] doesn't exist (there are ${sources.length})`);
    for (const [, n] of html.matchAll(/\[image (\d+)\]/gi)) if (!a.images.some((i) => i.id === n)) fix.push(`[image ${n}] was not uploaded for this article`);
    if (/<img\b/i.test(html)) fix.push('no img tags: write [image N]');
    const links = [...html.matchAll(/<a\b[^>]*href="(https?:[^"]+)"/gi)].map((m) => m[1]).filter((l) => !sources.some((s) => s.url === l) && !(siteUrl && siteOf(l) === siteOf(siteUrl)));
    if (links.length) fix.push(`these links are not kept sources: ${links.slice(0, 3).join(', ')}`);
    const texts = (await Promise.all(sources.map(async (s) => ({ url: s.url, text: await quietly(() => pageOf(a, s.url), null) })))).filter((p) => p.text);
    const pages = texts.map((p) => p.text);
    const copied = copiedSentences(html.replace(/\[(?:source|image|post) \d+[^\]]*\]/gi, ' '), texts);
    if (copied.length) fix.push(copiedMessage(copied));
    const plain = pageText(withoutExamples(html, a.notes.subject).replace(/\[(?:source|image|post) \d+[^\]]*\]/gi, ' '));
    const numbers = checkNumbers(`${title}. ${plain}`, { pages: [...pages, ...a.data], material: a.material, derived: a.notes.derived_numbers });
    if (numbers.unknown.length) fix.push(`these numbers are on none of your kept pages: ${numbers.unknown.slice(0, 12).join(', ')} (use a number from your facts, remove it, or save_notes derived_numbers with the working)`);
    a.sections[key] = { heading: title, html };
    keep(id);
    const { step, need } = stepOf(a);
    const done = `Section "${key}" saved (${words(html)} words).`;
    if (fix.length) return text(`${done}\nFIX NOW and save it again: ${fix.join('; ')}.`);
    return text(step === 5 ? `${done} No problems.\nSTILL NEEDED: ${need.join('; ')}. Write the next one now.` : `${done} No problems.\n\n${await card(id)}`);
  });

  /** The whole article from the notebook: sections, pictures, links and the Sources list. */
  async function build(a) {
    const sources = sourcesOf(a);
    const problems = [];
    let html = sectionKeys(a).map((k) => `${a.sections[k].heading ? `<h2>${esc(a.sections[k].heading)}</h2>\n` : ''}${a.sections[k].html}`).join('\n');
    const image = (n) => { const i = a.images.find((x) => x.id === n); if (!i?.html) { problems.push(`[image ${n}] can't be shown inside the text`); return ''; } return i.html; };
    html = html.replace(/<p>\s*\[image (\d+)\]\s*<\/p>|\[image (\d+)\]/gi, (m, x, y) => image(x || y));
    html = html.replace(/\[source (\d+)\]/gi, (m, n) => { const s = sources[Number(n) - 1]; return s ? `(<a href="${esc(s.url)}">${esc(s.site)}</a>)` : ''; });
    const posts = new Map();
    for (const [, n] of html.matchAll(/\[post (\d+)[^\]]*\]/gi)) if (!posts.has(n)) posts.set(n, await quietly(() => client.get(`/posts/${n}`), null));
    html = html.replace(/\[post (\d+)[:\s]*([^\]]*)\]/gi, (m, n, label) => { const p = posts.get(n); if (!p?.url) { problems.push(`[post ${n}] was not found`); return ''; } return `<a href="${esc(p.url)}">${esc(label.trim() || p.title)}</a>`; });
    const list = sources.map((s) => `<li><a href="${esc(s.url)}">${esc(s.site)}</a>: “${esc(cut(a.facts.find((f) => f.url === s.url).quote, 160))}”</li>`).join('\n');
    return { content: `${html}\n<h2>Sources</h2>\n<ul>\n${list}\n</ul>`, problems };
  }

  server.registerTool('save_article', {
    title: 'Check and save the article',
    description: 'The last step: puts the sections of the notebook together, runs the full article check and, when it passes, saves the draft on the site. You send nothing but the id. If something is wrong it says what to fix.',
    inputSchema: { ...ids, check_only: z.boolean().optional().describe('true: only check, don\'t save') },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ article_id: id, check_only: only }) => {
    const a = open(id);
    if (!a) return fail(lost);
    if (a.post_id) return text(`Already saved as post ${a.post_id}. ${await card(id)}`);
    if (stepOf(a).step < 7) return fail(`Not ready.\n${await card(id)}`);
    const n = a.notes;
    const { content, problems } = await build(a);
    if (problems.length) return fail(`Not saved. Fix first: ${problems.join('; ')}.`);
    const image_id = Number(featuredOf(a));
    const shown = a.images.filter((i) => i.id === String(image_id) || content.includes(i.html));
    const seo = { focus_keyword: n.focus_keyword, meta_title: n.meta_title, meta_description: n.meta_description, slug: n.slug };
    const input = { article_id: id, title: n.title, article_type: n.article_type, subject: n.subject, content, seo, image_id,
      images_checked: shown.map((i) => ({ image_id: Number(i.id), shows: `${i.alt}${i.caption ? `. ${i.caption}` : ''}` })), sources: a.facts.map((f) => ({ url: f.url, quote: f.quote })),
      derived_numbers: n.derived_numbers, skills_used: (n.skills_used || []).map((name) => ({ name })), required_skills_installed: n.required_skills_installed };
    const r = await check(input, { client, siteUrl, fetchPage });
    keep(id);
    if (!r.passed) {
      const bad = r.sources.filter((s) => s.status !== 'verified').slice(0, 5).map((s) => `- ${s.url}: ${cut(s.reason, 200)}`);
      return fail([`NOT SAVED. Check ${r.checks}: ${r.quality.total} of 100 points (needs ${r.quality.needed}). Fix only these, then save_article again:`,
        ...r.errors.slice(0, 9).map((e) => `- ${cut(e, 330)}`), ...(bad.length ? ['Sources that failed (drop those facts with save_notes and keep others):', ...bad] : [])].join('\n'));
    }
    if (only) return text(`The check passed with ${r.quality.total} of 100 points. Call save_article without check_only to save the draft.`);
    const saved = await createPost({ title: n.title, content, summary: n.summary, category_id: n.category_id, tags: n.tags, image_id, meta_title: n.meta_title, meta_description: n.meta_description, slug: n.slug, verification_id: r.verification_id });
    const answer = saved.content[0].text;
    if (saved.isError) return text(answer, true);
    a.post_id = JSON.parse(answer).id;
    keep(id);
    return text(`DRAFT SAVED: post ${a.post_id}, "${n.title}", ${r.quality.total} of 100 points.\n${await card(id)}`);
  });

  return { card };
}
