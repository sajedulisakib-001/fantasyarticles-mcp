// The article's notebook: the server remembers the topic, quotes, sections and pictures, and gives the agent one small step at a
// time. An agent with a small memory, or another model that takes over in the middle, only has to call next_step.
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { articleHtml } from './html.mjs';
import { creditFor, rememberCredit } from './images.mjs';
import { fetchPage as defaultFetchPage, pageText } from './netguard.mjs';
import { countWords, depthNeeds, minSection, readerSentences } from './depth.mjs';
import { MAX_FAILS, claimsOf, newReview, nextPage, pageLines, reviewState, takeAnswers } from './review.mjs';
import { readArticleFile, readLinks } from './importArticle.mjs';
import { reportHtml, reportName, verdictOf } from './report.mjs';
import { checkNumbers, soundWorkings } from './numbers.mjs';
import { copiedMessage, copiedSentences } from './copied.mjs';
import { classFor, countingSources, isStrong } from './quality.mjs';
import { LIMITS, RULES } from './rules.mjs';
import { getArticle, keep, latestArticle, receiptsOf, wasOpened, recordLookup, recordOpened } from './session.mjs';
import { cutBytes } from './small.mjs';
import { isTimely, isWorldwide } from './newsSearch.mjs';
import { countriesIn } from './countries.mjs';
import { quietRegions } from './research.mjs';
import { sectionHtml } from './smallHtml.mjs';
import { isClean, sentencesOf } from './sentences.mjs';
import { installedSkills, skillName, skillsLine } from './skills.mjs';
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
const STEPS = ['TOPIC', 'RESEARCH', 'PLAN', 'IMAGES', 'WRITE', 'POLISH', 'REVIEW', 'SAVE'];
const LAST = STEPS.length;
const REPORTS = 'fantasyarticles-reports';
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

const words3 = (a) => ({ topic: a.notes.topic, angle: a.notes.angle, info: a.start?.info, type: a.notes.article_type });
/** Is it about what happened lately? Is it about the whole world? */
const newsOf = (a) => isTimely(words3(a));
const worldOf = (a) => newsOf(a) && isWorldwide(words3(a));
/** Countries with a report that the article neither names nor leaves out with a reason. */
const forgotten = (a) => {
  if (!worldOf(a) || !a.sweep) return [];
  const named = new Set(countriesIn(pageText(rawHtml(a))).map((c) => c.name));
  const out = new Set((a.notes.left_out || []).flatMap((x) => countriesIn(`in ${x.country}`).map((c) => c.name)));
  return Object.keys(a.sweep.countries).filter((c) => !named.has(c) && !out.has(c));
};
const sourcesOf = (a) => { // one entry for each page, numbered in the order it was first used
  const about = [a.notes.topic, a.notes.angle, ...a.facts.map((f) => f.quote)].join('\n');
  const out = [];
  for (const f of a.facts) if (!out.some((s) => s.url === f.url)) out.push({ n: out.length + 1, url: f.url, site: siteOf(f.url), class: classFor(f.url, about), trust: f.trust });
  return out;
};
const sectionKeys = (a) => Object.keys(a.sections).sort((x, y) => { const v = (k) => (k === 'intro' ? 0 : k === 'faq' ? 99 : Number(k)); return v(x) - v(y); });

/** Where the article stands: the step to do now and what it still needs. Worked out from what is saved, never from what the agent says. */
export function stepOf(a) {
  const n = a.notes;
  const need = [];
  if (a.post_id) return { step: LAST + 1, need };
  if (!n.topic) need.push('topic');
  if (!n.article_type) need.push('article_type');
  if (!n.subject) need.push('subject');
  if (need.length) return { step: 1, need };
  const r = receiptsOf(a);
  const counting = countingSources(sourcesOf(a).filter((s) => !s.trust || s.trust.level === 'trusted' || isStrong(s.class)));
  const sites = new Set(counting.map((s) => s.site)).size;
  if (counting.length < a.targets.sources) need.push(`quotes from ${a.targets.sources - counting.length} more good source(s) (videos and social posts don't count, and only one encyclopaedia page does)`);
  if (worldOf(a)) {
    if (!a.sweep) need.push('news_search with 3 to 6 wordings, to see every country with a report');
    else {
      const quiet = quietRegions(a.sweep, n.regions_searched);
      if (quiet.length) need.push(`your own web search for ${quiet.join(', ')} (then save_notes regions_searched)`);
    }
  }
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
  const thin = keys.filter((k) => /^\d+$/.test(k) && words(a.sections[k].html) < minSection(n.article_type));
  if (thin.length) need.push(`longer section(s) ${thin.map((k) => `"${k}" (${words(a.sections[k].html)} words)`).join(', ')}: at least ${minSection(n.article_type)} words each`);
  if (!n.terms) need.push('terms (save_notes): every word a beginner may not know, with its meaning; [] when there is none');
  need.push(...depthNeeds(rawHtml(a), { type: n.article_type, terms: n.terms, wide: worldOf(a) }));
  const gone = forgotten(a);
  if (gone.length) need.push(`these countries, for which news_search found reports: ${gone.map((c) => `${c} ("${cut(a.sweep.countries[c][0].title, 60)}")`).slice(0, 6).join(', ')}${gone.length > 6 ? ` and ${gone.length - 6} more` : ''}. Write about them, or save_notes left_out [{country, why}] when the report is about something else`);
  const all = keys.map((k) => a.sections[k].html).join(' ');
  const own = new Set([...all.matchAll(/\[post (\d+)/gi)].map((m) => m[1])).size;
  if (own < LIMITS.internalLinks && !a.few_posts) need.push(`${LIMITS.internalLinks - own} more link(s) to our own posts with [post N] inside a sentence`);
  const dates = datesIn(pageText(all.replace(/\[(?:source|image|post) \d+/gi, ' '))).size;
  if (STRONG_TYPES.includes(n.article_type) && dates < LIMITS.historyYears) need.push(`${LIMITS.historyYears - dates} more different year(s): add a short timeline with dates from your facts`);
  for (const i of a.images.filter((x) => x.id !== featuredOf(a))) if (!new RegExp(`\\[image ${i.id}\\]`, 'i').test(all)) need.push(`[image ${i.id}] in the section it belongs to`);
  if (need.length) return { step: 5, need };
  if (!(n.skills_used || []).some((s) => skillName(s) === 'humanizer')) return { step: 6, need: ['humanizer in skills_used, after you really ran it on the sections'] };
  const r2 = reviewNeeds(a);
  if (r2.length) return { step: 7, need: r2 };
  return { step: LAST, need };
}

/** The article's own text for the review: the sections with their headings, or the text sent to check_article. */
const rawHtml = (a) => (Object.keys(a.sections).length ? sectionKeys(a).map((k) => `${a.sections[k].heading ? `<h2>${esc(a.sections[k].heading)}</h2>\n` : ''}${a.sections[k].html}`).join('\n') : a.draft || '');
/** The parts a beginner reads one by one: [{ name, html }]. */
const partsOf = (a) => rawHtml(a).split(/(?=<h2\b)/i).map((html) => ({ name: pageText(html.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || '') || 'intro', html }))
  .filter((p) => !/^(sources|references)$/i.test(p.name) && countWords(p.html) > 12);
const mark = (html) => createHash('sha256').update(pageText(html)).digest('hex').slice(0, 16);
const READS = 3; // after this many readings of one part the wording is accepted
const toRead = (a) => partsOf(a).filter((p) => a.review?.read[p.name]?.done !== mark(p.html) && (a.review?.read[p.name]?.times || 0) < READS);
const waiting = (a) => partsOf(a).filter((p) => a.review?.read[p.name]?.unclear?.length && a.review.read[p.name].seen === mark(p.html));

/** What the review still needs. Empty when every statement has proof and every part is clear. */
export function reviewNeeds(a) {
  const need = [];
  const { open, unproven } = reviewState(rawHtml(a), a.review);
  if (open.length) need.push(`${open.length} statement(s) to compare with the sources (review_article)`);
  if (unproven.length) need.push(`${unproven.length} statement(s) without proof to correct or delete`);
  if (!open.length && !unproven.length) {
    const unclear = waiting(a);
    if (unclear.length) need.push(`clearer wording in: ${unclear.map((p) => `"${p.name}" (${a.review.read[p.name].unclear.join('; ')})`).join(', ')}`);
    else if (toRead(a).length) need.push(`${toRead(a).length} part(s) to read as a beginner (review_article)`);
  }
  return need;
}
const featuredOf = (a) => String(a.notes.image_id ?? a.images[0]?.id ?? '');

const factLine = (f, a) => `${f.n}. [source ${sourcesOf(a).find((s) => s.url === f.url).n}] "${f.quote}"${f.why ? ` (${cut(f.why, 90)})` : ''}`;
function head(id, a, step) {
  const n = a.notes;
  const keys = sectionKeys(a);
  return [`ARTICLE ID: ${id} · ${step > LAST ? 'SAVED' : `STEP ${step} OF ${LAST}: ${STEPS[step - 1]}`}`,
    step > LAST ? '' : 'NOT ON THE SITE YET. Go on until save_article says DRAFT SAVED; don\'t ask whether to save it, don\'t write it into a file. Lost the thread, or a new model? Call next_step with this id.',
    n.topic && `Topic: ${cut(n.topic, 160)}${n.angle ? ` · Angle: ${cut(n.angle, 160)}` : ''}`,
    n.article_type && `Type: ${n.article_type} · Subject: ${n.subject}`,
    a.facts.length && `Kept: ${a.facts.length} quotes from ${sourcesOf(a).length} pages · ${a.images.length} images · sections: ${keys.join(', ') || 'none'} (${keys.reduce((s, k) => s + words(a.sections[k].html), 0)} words)`,
  ].filter(Boolean);
}

/**
 * @param {{client, siteUrl?, fetchPage?, remote?: boolean, report?: (client, langId) => Promise<string>, createPost: Function, workFolder?, note?: Function}} deps
 */
export function registerNotebook(server, { skillsOn = installedSkills, client, siteUrl, fetchPage = defaultFetchPage, report, createPost, trust, workFolder, gate, check = checkArticle }) {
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
  /** One call to make now, ready to fill in: weak models follow an example better than a rule. */
  function doNow(id, a, step, need) {
    const n = a.notes;
    const say = (tool, args, more = '') => `DO NOW: call ${tool} with ${JSON.stringify({ article_id: id, ...args })}${more}. If you don't see the tool ${tool}, search your app's tools for "${tool}" first.`;
    if (step === 1) return say('save_notes', { ...(n.topic ? {} : { topic: '…' }), ...(n.angle ? {} : { angle: 'what this article gives that others do not' }), article_type: newsOf(a) ? 'news' : 'explainer', subject: 'technology' }, ' (choose the right article_type and subject)');
    if (step === 2) {
      if (a.opened.size > sourcesOf(a).length + 1 && !a.facts.length) return say('save_notes', { keep: [{ url: 'the page you read', sentence: 12, why: 'what it proves' }] });
      const about = cut(n.topic, 80);
      if (newsOf(a) && !a.sweep) return say('news_search', { queries: ['2 or 3 words for the event', 'the same in other words', 'a third wording'] });
      const quiet = worldOf(a) ? quietRegions(a.sweep, n.regions_searched)[0] : null;
      return `DO NOW: search with your app's own web search (WebSearch): "${about}${quiet ? ` ${quiet}` : ''}${newsOf(a) ? ` ${new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}` : ''}", then read_source with article_id "${id}" on the best trusted result.${quiet ? ` Afterwards save_notes regions_searched [{"region":"${quiet}","found":"what you found, or nothing"}].` : ''} No web search in your app? Use ${newsOf(a) ? 'news_search' : 'research'} with other words.`;
    }
    if (step === 3) return say('save_notes', Object.fromEntries(need.filter((f) => /^[a-z_]+$/.test(f)).map((f) => [f, f === 'tags' ? ['…', '…', '…'] : f === 'category_id' ? 0 : '…'])));
    if (step === 4) return 'DO NOW: call find_images with {"query":"1 to 3 words"}, then fetch_image, then upload_image.';
    if (step === 5) { const key = ['intro', '1', '2', '3', '4', '5', '6', 'faq'].find((k) => !a.sections[k]) || '1'; return say('save_section', { section: key, ...(/^\d$/.test(key) ? { heading: n.outline?.[Number(key) - 1] || '…?' } : {}), content: '…' }); }
    if (step === 6) return say('save_notes', { skills_used: ['humanizer', 'copywriting'] }, ', after you improved the sections');
    if (step === 7) return say('review_article', {});
    return step === LAST ? say('save_article', {}) : '';
  }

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
    a.now = { step, last: LAST, need: need.join('; ').slice(0, 400) }; // for the plugin's hook
    keep(id);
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
      out.push(`1. ${skillsLine(workFolder ? skillsOn(await workFolder.folders().catch(() => [])) : [])} Use content-strategy for the topic and angle.`);
      if (!a.start.topic) {
        out.push('2. Topic: find_trends and your own web search show what people look up now. Take one clear question with good sources, on a subject the site has little about, that list_posts shows we don\'t have yet.');
        out.push(cut(await quietly(() => report(client, a.start.langId)), 700));
      } else out.push('2. Angle: find what the top results leave out.');
      out.push(`3. save_notes: topic, angle (what this article gives that others don't), article_type (${ARTICLE_TYPES.join(', ')}), subject (one of its list).`);
      out.push(`${RULES.religion.text} ${RULES.workingFolder.text}`);
    } else if (step === 2) {
      out.push(missing);
      const now = new Date();
      const month = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      out.push(newsOf(a)
        ? `This is about recent events. Wikipedia does not count. Search the whole internet: 1) YOUR OWN WEB SEARCH, with "${month}" and the months before in the words, for each country, also in its language; 2) news_search for reports by country; 3) read_source on the report itself.`
        : 'Search the whole internet: 1) YOUR OWN WEB SEARCH first, several different questions; 2) research for papers, books and archives, news_search for what is new; 3) read_source on the page itself. Never start with Wikipedia: use it only to find names and dates.');
      out.push('After each page, at once: save_notes keep [{url, sentence, why}] with the numbers of the 1 to 3 sentences you will use. Then forget the page.');
      out.push('Only trusted sources: official bodies, the organisation itself, universities, papers, established newspapers. The server checks every website: a refused one can\'t be used, a little-known one doesn\'t count. Keep at least 2 sentences with concrete numbers. A page that can\'t be read: take another, never a way around.');
      out.push(`Rules of this type: ${typeRules(a.notes.article_type)}`);
      if (a.facts.length) out.push('Kept so far:', ...a.facts.slice(-6).map((f) => cut(factLine(f, a), 170)));
    } else if (step === 3) {
      out.push(missing, 'Use the copywriting skill (or get_playbook part "copywriting"). save_notes:');
      out.push('- focus_keyword: the 2 to 5 words a reader would type. Its words must be in title, meta_title, meta_description, slug and the first 100 words.');
      out.push('- terms: the words a beginner may not know, each with its meaning in plain words: [{term, meaning}].\n- title 50 to 65 characters, true, no clickbait; meta_title 25 to 60; meta_description 120 to 160; slug like "why-time-slows-down"; summary 1 to 2 sentences (at least 40 characters); 3 to 6 tags; category_id.');
      out.push('- outline: the questions of your sections, in order: 6 to 8 for an explainer, history, biography or guide (1,500 words), 4 to 6 for the others. Start with what the thing is, then why, how, and what it means for the reader.');
      out.push(`Categories: ${cut(await quietly(categoryLines, 'could not be read: use list_categories'), 1500)}`);
      out.push('Your facts:', ...a.facts.map((f) => cut(`${f.n}. ${f.quote}`, 110)));
    } else if (step === 4) {
      out.push(missing, `For each image: find_images with 1 to 3 words for a thing a camera can see (without source: it searches all); fetch_image to look at one; upload_image with image_ref, article_id "${id}", alt (what it really shows) and caption.`);
      out.push(`The first is the featured image, the others go inside the text. Each must show this article's subject, not only something near it. ${RULES.imageDownload.text}`);
      if (a.images.length) out.push(...a.images.map((i) => `Have: [image ${i.id}] ${cut(i.alt, 120)}`));
    } else if (step === 5) {
      out.push(missing, `Title: ${a.notes.title} · Focus keyword: ${a.notes.focus_keyword}${a.notes.outline ? ` · Outline: ${cut(a.notes.outline.join(' | '), 400)}` : ''}`);
      out.push('Write ONE section, save_section, then the next. Sections: "intro" (no heading: a surprising fact, then the direct answer, with the keyword in the first 100 words), "1", "2", "3" … (heading = the reader\'s question; 180 to 280 words each: answer first, then why, then an everyday example), "faq" (3 to 5 questions as ### headings with short answers). The Sources list and all links are made for you.');
      out.push('Cite with [source N] after the sentence, each source once per paragraph. Put [image N] on its own line. Link 2 of our posts with [post N]. Say facts in your own words: a sentence copied from a page is refused. Use only numbers from your facts; for one you calculated, first save_notes derived_numbers. Write for someone who knows nothing about this: explain each term where it first appears, and never repeat a point. Plain words, short paragraphs, no "delve", "testament to", "in today\'s world".');
      if (SUBJECT_RULES[a.notes.subject]) out.push(SUBJECT_RULES[a.notes.subject]);
      out.push(`Images: ${a.images.map((i) => `[image ${i.id}]${i.id === featuredOf(a) ? ' (featured, not in the text)' : ''} ${cut(i.alt, 50)}`).join(' | ')}`);
      out.push(`Our posts: ${cut(await quietly(() => ownPosts(a), 'use list_posts'), 480)}`);
      out.push('FACTS (all: next_step show "facts"):');
      for (const f of a.facts) { const l = factLine(f, a); if (Buffer.byteLength(`${out.join('\n')}${l}`) > CARD_MAX - 60) break; out.push(l); }
    } else if (step === 6) {
      out.push(missing, 'Use the humanizer skill (or read get_playbook part "humanizer", page 1, 2, 3 …). In short: no "not X, it\'s Y", no forced groups of three, no dramatic one-line endings, few dashes, no inflated words, no sentence that only announces the next one; vary the length of sentences. For each section: next_step show "section 1" gives its text; rewrite what sounds machine-made, without changing facts, numbers or [marks]; save_section again with the same section name.');
      out.push(`Sections: ${sectionKeys(a).join(', ')}. When all are done: save_notes skills_used ["humanizer", "copywriting", …], only the skills you really used.`);
    } else if (step === 7) {
      out.push(missing);
      const { open: left, unproven } = reviewState(rawHtml(a), a.review);
      if (!left.length && unproven.length) {
        out.push('These statements have no proof on your pages. For each: correct it, delete it, or keep a sentence that proves it (read_source, save_notes keep). Then save_section again, and review_article.');
        for (const c of unproven) { const l = `- ${partsOf(a).find((p) => claimsOf(p.html, a.review.ownSite).some((x) => x.id === c.id))?.name || 'text'}: "${cut(c.text, 220)}"${a.review.verdicts[c.id].why ? ` (${a.review.verdicts[c.id].why})` : ''}`; if (Buffer.byteLength(`${out.join('\n')}${l}`) > CARD_MAX - 60) break; out.push(l); }
      } else if (!left.length && waiting(a).length) out.push('A beginner did not understand the words in brackets. Explain them in that section with simpler words or an example, save_section, then review_article.');
      else out.push('Now the article is checked by a fresh reader. If your app can start a subagent, give it only this task: "Call review_article with this article_id and follow it until it says finished." Otherwise do it yourself: call review_article, and forget what you meant to say.');
    } else if (step === LAST) {
      out.push(`Call save_article with this article_id. It puts the article together, checks everything and saves the draft. If it lists errors, fix only those (save_section, save_notes) and call it again.${a.checks ? ` Checks so far: ${a.checks}.` : ''}`);
    } else {
      out.push(`The draft is saved as post ${a.post_id}.${a.report ? ` CHECK REPORT for the user: ${a.report.verdict}. Give them this file to open in a browser: ${a.report.path}. Say only this verdict, never your own opinion of the quality.` : ''} Tell the user its id and title, the sources, the images and the skills you used, and that they publish it in the admin. If you have create_social_image, offer a picture for Facebook and Instagram. ${RULES.reportOnly.text}`);
    }
    const now = doNow(id, a, step, need);
    return now ? `${cutBytes(out.filter(Boolean).join('\n'), CARD_MAX - Buffer.byteLength(now) - 2)}\n${now}` : out.filter(Boolean).join('\n');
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
      const size = 2700;
      const n = Number(page || 1);
      return text(`${all.slice((n - 1) * size, n * size) || (page ? 'That was the last page.' : 'No facts are kept yet.')}${all.length > n * size ? `\n(more: show "${what} ${n + 1}")` : ''}\n\nThe article is ${a.post_id ? `saved as draft ${a.post_id}` : 'NOT on the site yet'}. ${doNow(id, a, stepOf(a).step, stepOf(a).need)}`);
    }
    if (what) {
      const s = a.sections[what];
      if (!s) return fail(`There is no "${what}". Sections: ${sectionKeys(a).join(', ') || 'none yet'}.`);
      return { content: [{ type: 'text', text: `Section "${what}"${s.heading ? `, heading: ${s.heading}` : ''}\n${s.html}` }] };
    }
    // The same question again and again changes nothing: say so, shorter each time, with the one call that helps.
    const now = createHash('sha256').update(JSON.stringify([a.notes, a.facts.length, a.lookups.length, a.opened.size, a.images.length, Object.values(a.sections).map((s) => s.html), Object.keys(a.review?.verdicts || {}).length, a.review?.read, a.post_id])).digest('hex');
    a.asked = a.asked?.state === now ? { state: now, times: a.asked.times + 1 } : { state: now, times: 1 };
    keep(id);
    const { step, need } = stepOf(a);
    if (a.asked.times >= 3 && step <= LAST) return fail(`STOP CALLING next_step: you called it ${a.asked.times} times and nothing was saved in between, so the answer stays the same (article ${id}, step ${step} of ${LAST}, still needed: ${cut(need.join('; '), 400) || 'nothing'}).\n${doNow(id, a, step, need)}\nIf you can't do that, tell the user in one sentence what stops you, and end your turn.`);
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
      skills_used: z.array(z.string().max(100)).max(20).optional(),
      title: short(255), focus_keyword: short(80, 2), meta_title: short(255), meta_description: short(500), slug: short(255),
      summary: short(1000, 40), category_id: z.number().int().positive().optional(), tags: z.array(z.string().min(1).max(50)).min(LIMITS.tagsMin).max(LIMITS.tagsMax).optional(),
      terms: z.array(z.object({ term: z.string().min(2).max(60), meaning: z.string().min(5).max(300) })).max(20).optional().describe('Words a beginner may not know; each must be explained where it first appears'),
      regions_searched: z.array(z.object({ region: z.string().max(40), found: z.string().max(300) })).max(12).optional().describe('Parts of the world you searched yourself, and what you found'),
      left_out: z.array(z.object({ country: z.string().max(60), why: z.string().min(8).max(200) })).max(60).optional().describe('Countries with a report that doesn\'t belong in this article, and why'),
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
    if (sentences?.length) for (const [k, v] of Object.entries(a.review?.verdicts || {})) if (v.answer === 'no') delete a.review.verdicts[k]; // new proof: look again
    if (drop?.length) a.facts = a.facts.filter((f) => !drop.includes(f.n));
    for (const k of sentences || []) {
      if (!wasOpened(a, k.url)) { problems.push(`${k.url}: open it with read_source first.`); continue; }
      const page = await pageOf(a, k.url);
      const s = page && sentencesOf(page).find((x) => x.n === k.sentence);
      if (!s) { problems.push(`${k.url}: no sentence ${k.sentence} on this page.`); continue; }
      if (s.text.length < 20) { problems.push(`Sentence ${k.sentence} is too short to prove anything: take another.`); continue; }
      const twin = a.facts.find((f) => f.url === k.url && f.quote === s.text);
      if (twin) { problems.push(`already kept as fact ${twin.n}; saving it again changes nothing.`); continue; }
      const reputation = trust ? await trust(k.url).catch(() => null) : null;
      if (reputation?.level === 'refused' && !isStrong(classFor(k.url, `${a.notes.topic} ${s.text}`))) { problems.push(`${siteOf(k.url)} is not a trusted source (${reputation.why}): find the fact elsewhere.`); continue; }
      const fact = { ...(reputation ? { trust: reputation } : {}), n: Math.max(0, ...a.facts.map((f) => f.n)) + 1, url: k.url, quote: s.text, why: k.why };
      a.facts.push(fact);
      said.push(`Kept as fact ${fact.n}: "${cut(s.text, 160)}"${isClean(s.text) ? '' : ' (it has menu text in it: take a cleaner sentence of this page if there is one)'}`);
    }
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) { a.notes[k] = ['regions_searched', 'left_out'].includes(k) ? [...(a.notes[k] || []), ...v] : v; said.push(`${k} saved`); }
    keep(id);
    const { step, need } = stepOf(a);
    const top = [...said, ...problems.map((p) => `NOT KEPT: ${p}`)].join('\n') || 'Nothing to save: send at least one field.';
    if (step !== before) return text(`${cut(said.join(' · '), 300)}\n\n${await card(id)}`);
    return text(`${top}\nSTEP ${step} OF ${LAST}: ${STEPS[step - 1] || 'DONE'}. ${need.length ? `STILL NEEDED: ${need.join('; ')}.` : 'Call next_step.'}`, !said.length && problems.length > 0);
  });

  if (workFolder) server.registerTool('import_article', {
    title: 'Take an article from a file',
    description: 'For an article that already exists as a .md, .txt or .html file in the working folder: puts its sections into the notebook, opens the pages it links to, and keeps the sentences that prove it. '
      + 'Then next_step says what is still needed before the draft can be saved on the site.',
    inputSchema: { ...ids, file_path: z.string().min(3).max(1000).describe('The file in the working folder') },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ article_id: id, file_path: file }) => {
    const a = open(id);
    if (!a) return fail(lost);
    if (a.post_id) return fail(`Already saved as post ${a.post_id}.`);
    let parts;
    try { parts = await readArticleFile(await workFolder.allow(file)); } catch (err) { return fail(err.message); }
    if (!parts.sections.length) return fail('No text was found in this file.');
    const own = siteUrl ? new URL(siteUrl).host.replace(/^www\./, '') : '';
    const r = await readLinks(parts.sections, { fetchPage, trust, ownSite: own });
    for (const [url, p] of r.pages) { a.pages.set(url, p.text); recordOpened(id, url); recordLookup(id, { kind: 'web', source: siteOf(url), query: siteOf(url) }); }
    for (const f of r.facts) if (!a.facts.some((x) => x.url === f.url && x.quote === f.quote)) a.facts.push({ ...(f.trust ? { trust: f.trust } : {}), n: Math.max(0, ...a.facts.map((x) => x.n)) + 1, url: f.url, quote: f.quote });
    const number = new Map(sourcesOf(a).map((x) => [x.url, x.n]));
    let n = 0;
    parts.sections.slice(0, 13).forEach((sec, i) => {
      const html = r.html[i].replace(/⟦([^⟧]+)⟧/g, (m, url) => (number.has(url) ? `[source ${number.get(url)}]` : ''));
      const key = !sec.heading && !i ? 'intro' : /^(?:faq|frequently asked questions)$/i.test(sec.heading) ? 'faq' : String(++n);
      if (key === 'intro' || key === 'faq' || n <= 12) a.sections[key] = { heading: key === 'intro' ? '' : key === 'faq' ? 'FAQ' : sec.heading || `Part ${n}`, html };
    });
    if (parts.title && !a.notes.title) a.notes.title = parts.title.slice(0, 255);
    if (!a.notes.topic) a.notes.topic = (parts.title || 'Imported article').slice(0, 300);
    keep(id);
    const bad = r.bad.slice(0, 14).map((b) => `- ${cut(b.url, 90)}: ${cut(b.why, 90)}`);
    return text([`IMPORTED into article ${id}: ${Object.keys(a.sections).length} sections, ${r.facts.length} proofs from ${new Set(r.facts.map((f) => f.url)).size} pages.`,
      ...(r.bad.length ? [`${r.bad.length} link(s) were removed. Find a trusted report for what they said, or delete it:`, ...bad] : []), 'This text has not been checked yet: next_step leads through the rest.', '', doNow(id, a, stepOf(a).step, stepOf(a).need)].join('\n'));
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
    const before = stepOf(a).step;
    a.sections[key] = { heading: title, html };
    keep(id);
    const { step, need } = stepOf(a);
    const done = `Section "${key}" saved (${words(html)} words).`;
    if (fix.length) return text(`${done}\nFIX NOW and save it again: ${fix.join('; ')}.`);
    return text(step === 5 && before <= 5 ? `${done} No problems.\nSTILL NEEDED: ${need.join('; ')}. Write the next one now.` : `${done} No problems.\n\n${await card(id)}`);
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
    const list = sources.map((s) => { const clean = a.facts.find((f) => f.url === s.url && isClean(f.quote)); return `<li><a href="${esc(s.url)}">${esc(s.site)}</a>${clean ? `: “${esc(cut(clean.quote, 160))}”` : ''}</li>`; }).join('\n');
    return { content: `${html}\n<h2>Sources</h2>\n<ul>\n${list}\n</ul>`, problems };
  }

  /** Writes the owner's report into the working folder and remembers its verdict. */
  async function writeReport(a, { score } = {}) {
    if (!workFolder) return null;
    const { claims, open: left, unproven } = reviewState(rawHtml(a), a.review);
    const count = (x) => claims.filter((c) => a.review.verdicts[c.id]?.answer === x).length;
    const verdict = verdictOf({ proved: count('proved'), explains: count('explains'), unproven: unproven.length, open: left.length, review: a.review, subject: a.notes.subject, locked: a.review.locked });
    const [first] = await workFolder.folders();
    const dir = await workFolder.allow(first ? join(first, REPORTS) : join(await workFolder.imagesFolder(), REPORTS));
    await mkdir(dir, { recursive: true });
    const path = await workFolder.allow(join(dir, reportName(a.notes.slug))); // also refuses a link that leads out of the folder
    await writeFile(path, reportHtml({ title: a.notes.title, postId: a.post_id, claims, verdicts: a.review.verdicts, verdict, review: a.review, score, words: countWords(rawHtml(a)), sources: sourcesOf(a).length, sites: sourcesOf(a).map((x) => ({ site: x.site, url: x.url, why: isStrong(x.class) && x.trust?.level !== 'trusted' ? 'the organisation\'s own site or an official one' : x.trust?.why, level: isStrong(x.class) ? 'trusted' : x.trust?.level })),
      coverage: worldOf(a) && a.sweep ? { countries: Object.keys(a.sweep.countries), leftOut: a.notes.left_out || [], regions: a.notes.regions_searched || [] } : null,
      date: new Date().toLocaleDateString('sv-SE'), images: a.images.map((i) => ({ alt: i.alt, src: i.html?.match(/src="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') || '' })) }));
    a.report = { path, verdict: `${verdict.colour.toUpperCase()}: ${verdict.title}` };
    return a.report;
  }

  server.registerTool('review_article', {
    title: 'Check the article as a fresh reader',
    description: 'Compares every statement of the finished article with the source pages, a few at a time, then reads each part as a beginner. Without answers it gives the next page; send the answers and it gives the one after. '
      + 'Some statements are wrong on purpose, to test the reader.',
    inputSchema: { ...ids,
      answers: z.array(z.object({ n: z.number().int().min(1), answer: z.enum(['proved', 'explains', 'no']), line: z.string().max(10).optional().describe('The letter(s) of the line that says it, e.g. "b"') })).max(12).optional(),
      unclear: z.array(z.string().max(120)).max(10).optional().describe('Beginner page: words or sentences you did not understand; [] when all is clear'),
      short_answer: z.string().max(400).optional().describe('Beginner page: the main point of this part in one sentence of your own') },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ article_id: id, answers, unclear, short_answer: summary }) => {
    const a = open(id);
    if (!a) return fail(lost);
    if (a.post_id) return text(`Already saved as post ${a.post_id}.`);
    if (Object.keys(a.sections).length && stepOf(a).step < 7) return fail(`Not ready for the review.\n${await card(id)}`);
    if (!rawHtml(a)) return fail('There is no text to review yet.');
    a.review ||= newReview();
    const rv = a.review;
    if (siteUrl) rv.ownSite = new URL(siteUrl).host.replace(/^www\./, '');
    // Links to our own posts used to need a source: look at those again.
    for (const c of claimsOf(rawHtml(a), rv.ownSite)) if (c.own && rv.verdicts[c.id]?.answer === 'no' && !rv.verdicts[c.id].own) delete rv.verdicts[c.id];
    const out = [];
    if (answers?.length) {
      const r = takeAnswers(rv, answers);
      out.push(r.message);
      if (r.trapped && rv.fails % MAX_FAILS === 0) {
        rv.locked = true;
        await writeReport(a).catch(() => null);
        keep(id);
        return fail(`${r.message}\nThis happened ${rv.fails} times, so this model can't do the review. Stop, and tell the user: "The checking AI is too weak for this article. Please choose a stronger model, then say: continue the review." Nothing is lost.`);
      }
      if (r.ok) rv.locked = false;
    }
    const part = rv.reading && partsOf(a).find((p) => p.name === rv.reading);
    if (part && (unclear || summary)) {
      const same = new Set(pageText(part.html).toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) || []);
      const said = (String(summary || '').toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) || []).filter((w) => same.has(w));
      if (!unclear?.length && new Set(said).size < 3) out.push('Read it again: short_answer must say in one sentence what this part explains.');
      else {
        const seen = mark(part.html);
        const old = rv.read[part.name] || { times: 0 };
        const real = (unclear || []).map((u) => cut(u, 80)).filter((u) => pageText(part.html).toLowerCase().includes(u.toLowerCase().replace(/…$/, '').slice(0, 30)));
        rv.read[part.name] = { times: old.times + 1, seen, unclear: real, done: real.length ? undefined : seen };
        rv.reading = null;
        out.push(real.length ? `Noted: ${real.join('; ')}.` : 'Clear.');
      }
    }
    const { open: left, unproven } = reviewState(rawHtml(a), rv);
    if (left.length) {
      const texts = (await Promise.all((sourcesOf(a).length ? sourcesOf(a).map((s) => s.url) : [...a.opened_urls || []]).map(async (url) => ({ url, text: await quietly(() => pageOf(a, url), null) })))).filter((p) => p.text);
      const sources = sourcesOf(a);
      const batch = nextPage(rawHtml(a), rv, texts, { facts: a.facts.map((f) => ({ ...f, source: sources.find((s) => s.url === f.url)?.n })), derived: soundWorkings(a.notes.derived_numbers || a.draft_numbers || [], { pages: [...texts.map((p) => p.text), ...a.data], material: a.material }) });
      keep(id);
      out.push(`REVIEW, ${left.length} statement(s) left. Under each statement are lines from the source pages. Judge only by these lines, not by what you know. At least one statement of most pages is wrong on purpose.`,
        'answer "proved" + line (one letter, or two such as "a,c" when both are needed): the lines say the same, with the same numbers and names. "explains": no fact, only an explanation, example, advice or link, and it makes sense. "no": the lines don\'t say it, or something is different.',
        ...pageLines(batch), `Send: review_article with article_id "${id}" and answers [{n, answer, line}] for all ${batch.length}.`);
      return text(out.join('\n'));
    }
    if (!unproven.length && !waiting(a).length) {
      const [next] = toRead(a);
      if (next) {
        rv.reading = next.name;
        keep(id);
        out.push(`BEGINNER, ${toRead(a).length} part(s) left. You are 14 and know nothing about this subject. Read this part:`, `--- ${next.name} ---`, cutBytes(readerSentences(next.html).join(' '), 2700), '---',
          `Send: review_article with article_id "${id}", unclear [the words or sentences you can't follow from this text alone, copied exactly; [] if none] and short_answer (what it explains, in one sentence).`);
        return text(out.join('\n'));
      }
    }
    keep(id);
    if (reviewNeeds(a).length) return text(`${out.join('\n')}\n${Object.keys(a.sections).length ? await card(id) : `Fix the text, then check_article again: ${unproven.map((c) => `"${cut(c.text, 200)}"`).join('; ') || waiting(a).map((p) => `${p.name}: ${rv.read[p.name].unclear.join('; ')}`).join('; ')}`}`);
    return text(`${out.join('\n')}\nREVIEW FINISHED: every statement has proof and every part is clear. ${Object.keys(a.sections).length ? 'Call save_article.' : 'Call check_article again with exactly the same content.'}`);
  });

  // An article sent whole (check_article) goes through the same length rules and the same review.
  if (gate) {
    gate.check = async (input) => {
      const a = open(input.article_id);
      if (!a || input.post_id) return { errors: [] };
      a.draft = articleHtml(input.content);
      a.opened_urls = [...new Set((input.sources || []).map((s) => s.url))];
      a.draft_numbers = input.derived_numbers;
      a.facts = a.facts.length ? a.facts : (input.sources || []).map((s, i) => ({ n: i + 1, url: s.url, quote: s.quote }));
      a.notes = { ...a.notes, title: input.title, subject: input.subject, article_type: input.article_type, slug: input.seo?.slug };
      keep(input.article_id);
      const errors = depthNeeds(a.draft, { type: input.article_type }).map((n) => `For a beginner this article still needs: ${n}.`);
      const need = errors.length ? [] : reviewNeeds(a);
      if (need.length) errors.push(`REVIEW: ${need.join('; ')}. Call review_article with this article_id and follow it until it says finished; then check_article again.`);
      return { errors, report: errors.length ? null : await writeReport(a).catch(() => null) };
    };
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
    if (stepOf(a).step < LAST) return fail(`Not ready.\n${await card(id)}`);
    const n = a.notes;
    const { content, problems } = await build(a);
    if (problems.length) return fail(`Not saved. Fix first: ${problems.join('; ')}.`);
    const image_id = Number(featuredOf(a));
    const shown = a.images.filter((i) => i.id === String(image_id) || content.includes(i.html));
    const seo = { focus_keyword: n.focus_keyword, meta_title: n.meta_title, meta_description: n.meta_description, slug: n.slug };
    const input = { article_id: id, title: n.title, article_type: n.article_type, subject: n.subject, content, seo, image_id,
      images_checked: shown.map((i) => ({ image_id: Number(i.id), shows: `${i.alt}${i.caption ? `. ${i.caption}` : ''}` })), sources: a.facts.map((f) => ({ url: f.url, quote: f.quote })),
      derived_numbers: n.derived_numbers, skills_used: (n.skills_used || []).map((name) => ({ name })) };
    const r = await check(input, { client, siteUrl, fetchPage, trust });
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
    await writeReport(a, { score: r.quality.total }).catch(() => null);
    keep(id);
    return text(`DRAFT SAVED: post ${a.post_id}, "${n.title}", ${r.quality.total} of 100 points.\n${await card(id)}`);
  });

  return { card };
}
