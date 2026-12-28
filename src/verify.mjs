// check_article: verifies an article before it may be saved on the site. Each source page is opened and must
// contain the exact quote the agent gives for it, so invented facts and links fail. Passing articles get a
// verification_id that create_post/update_post require; it is tied to the checked content and image.
import { checkSeo } from './seo.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { articleHtml } from './html.mjs';
import { pageText, fetchPage as defaultFetchPage } from './netguard.mjs';
import { creditFor, imageInfo, imageByUrl } from './images.mjs';
import { getArticle, receiptsOf, sourcesNeeded, targetsFor, wasOpened } from './session.mjs';
import { checkNumbers } from './numbers.mjs';
import { copiedMessage, copiedSentences } from './copied.mjs';
import { classFor, countingSources, isStrong, qualityScore } from './quality.mjs';
import { missingSkillFiles, skillName } from './skills.mjs';
import { LIMITS } from './rules.mjs';
import { subjectChecks } from './subjects.mjs';
import { newestDate, daysSince } from './dates.mjs';

/** Article types (playbook part "article_types") and subject keys (part "subjects"). */
export const ARTICLE_TYPES = ['history', 'biography', 'explainer', 'news', 'fact_check', 'how_to', 'list', 'comparison', 'guide'];
export const SUBJECTS = ['technology', 'artificial_intelligence', 'science', 'space', 'mathematics', 'history', 'business', 'biographies',
  'entertainment', 'movies_tv', 'music', 'gaming', 'viral_trends', 'world_news', 'health', 'money', 'sports', 'travel_places', 'food',
  'culture_society', 'environment_nature', 'education_careers', 'lifestyle_home', 'automotive', 'art_books', 'myths_fun_facts', 'law_politics'];
/** Phrases that make text sound machine-written (the humanizer edit removes them). */
const AI_PHRASES = ['delve', "in today's fast-paced world", "in today's digital age", 'rich tapestry', 'tapestry of', 'testament to',
  "it's important to note", 'it is important to note', "it's worth noting", 'navigate the complexities', 'ever-evolving',
  'ever-changing landscape', 'game-changer', 'unlock the power', 'unleash the', 'embark on a journey', 'in the realm of',
  'a myriad of', 'plays a crucial role', 'in conclusion', 'seamlessly', 'look no further', 'harness the power', "let's dive",
  'dive into the world', 'at the end of the day', 'stands as a', 'serves as a beacon', 'the world of', 'buckle up'];
const YEAR = /\b(1[0-9]{3}|20[0-9]{2})\b/g;
/** Dates of any era: "312 BC", "AD 79", "the 9th century", "66 million years ago". */
const OLD_DATE = /\b\d[\d,.]*\s?(?:BCE?|CE|AD)\b|\bAD\s?\d{1,4}\b|\b(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth)[- ](?:century|millennium)(?:\s(?:BCE?|CE|AD))?|\b\d[\d,.]*\s(?:(?:thousand|million|billion)\s)?years ago\b/gi;
const MONTH = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
const NOT_ADVICE = {
  health: /not (?:medical|health) advice|(?:ask|consult|see|talk to) (?:a|your) (?:doctor|pharmacist|health ?care|gp|physician)/i,
  money: /not (?:financial|investment) advice|(?:ask|consult|talk to) (?:a|an|your) (?:financial|independent) ?(?:adviser|advisor|professional)/i,
};
const QUOTE_MIN = 20;
const QUOTE_MAX = 300;
const VERIFY_TTL = 3 * 60 * 60 * 1000;
const MAX_VERIFICATIONS = 1000;

const verifications = new Map(); // shared by every MCP server in this process

/** Text normalised for quote matching: quotes, dashes, apostrophes, spaces and case don't matter. */
export function normalizeText(s) {
  return String(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[“”«»„‟″"]/g, '"')
    .replace(/[‘’‚‛′`´']/g, "'")
    .replace(/[‐‑‒–—―−-]/g, '-')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/…/g, '...')
    // Footnote markers ([1], [a], [note 3], [citation needed]) and spacing around punctuation don't matter.
    .replace(/\[\s*(?:\d{1,3}|[a-z]|note \d+|nb \d+|citation needed)\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .trim();
}

const siteOf = (url) => new URL(url).hostname.toLowerCase().replace(/^www\./, '');
const sameUrl = (a, b) => {
  const n = (u) => { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); };
  try { return n(a) === n(b); } catch { return false; }
};
const hashOf = (content) => createHash('sha256').update(content).digest('hex');
const titleWords = (t) => new Set(normalizeText(t).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean));

const COMMON = new Set('what when where which with that this from have does your their they about into more most than then there these those were will would could should just also make made every after before over under between really explained guide inside work need know mean happen thing'.split(' '));
// One word in two forms (octopus, octopuses): the same start, at most two letters more.
const sameWord = (x, y) => x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)) && Math.abs(x.length - y.length) <= 2);
const keyWords = (t) => new Set([...titleWords(t)].map((w) => w.replace(/(’s|'s|s)$/u, '')).filter((w) => w.length >= 4 && !COMMON.has(w)));

/**
 * Posts on the site, drafts too, that look like the same article: most key words of the shorter title are in both.
 * Catches other wordings of one topic, which similarTitle (nearly the same title) lets through.
 */
export async function likelyRepeats(client, text, { except } = {}) {
  const mine = keyWords(text);
  if (mine.size < 2) return [];
  const asks = [String(text).slice(0, 100), ...[...mine].sort((x, y) => y.length - x.length).slice(0, 3)];
  const found = new Map();
  for (const l of await Promise.all(asks.map((q) => client.get('/posts', { q }).catch(() => null)))) for (const p of l?.items || []) found.set(String(p.id), p);
  return [...found.values()].filter((p) => String(p.id) !== String(except ?? '')).map((p) => {
    const theirs = keyWords(p.title);
    const both = [...mine].filter((w) => [...theirs].some((v) => sameWord(w, v))).length;
    return { p, both, share: theirs.size ? both / Math.min(mine.size, theirs.size) : 0 };
  }).filter((x) => x.both >= 2 && x.share >= 0.6).sort((x, y) => y.share - x.share).slice(0, 3)
    .map(({ p }) => ({ id: p.id, title: String(p.title || ''), status: p.status || 'published' }));
}

const STOP = new Set('because while other people being first years still might until since through without another around often called which there those'.split(' '));
const wordsOf = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/**
 * How alike two article texts are. wording: the share of the new text's 5-word runs that are also in the old one
 * (copied or lightly reworded text). topic: the cosine of their content words (how much the same ground they cover).
 */
export function textOverlap(newHtml, oldHtml) {
  const a = wordsOf(newHtml);
  const b = wordsOf(oldHtml);
  const runs = (w) => { const r = new Set(); for (let i = 0; i + 5 <= w.length; i++) r.add(w.slice(i, i + 5).join(' ')); return r; };
  const ra = runs(a);
  const rb = runs(b);
  let same = 0;
  for (const r of ra) if (rb.has(r)) same++;
  const bag = (w) => { const m = new Map(); for (const x of w) if (x.length >= 5 && !COMMON.has(x) && !STOP.has(x)) { const k = x.replace(/(es|s)$/u, ''); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const ba = bag(a);
  const bb = bag(b);
  let dot = 0; let na = 0; let nb = 0;
  for (const [k, v] of ba) { na += v * v; dot += v * (bb.get(k) || 0); }
  for (const v of bb.values()) nb += v * v;
  return { wording: ra.size ? same / ra.size : 0, topic: na && nb ? dot / Math.sqrt(na * nb) : 0 };
}

/**
 * Compares a finished article with the site's posts whose titles look alike, by their text: one subject can make two
 * different articles, so only real repeats are refused. A nearly identical title is refused even with another text.
 */
export async function repeatCheck(client, { title, content, post_id: self }) {
  const errors = [];
  const warnings = [];
  try {
    const found = await client.get('/posts', { q: String(title).slice(0, 100) });
    const near = new Map((found?.items || []).filter((p) => String(p.id) !== String(self ?? '') && similarTitle(p.title, title)).map((p) => [String(p.id), p]));
    for (const p of await likelyRepeats(client, title, { except: self })) if (!near.has(String(p.id))) near.set(String(p.id), p);
    for (const p of [...near.values()].slice(0, 4)) {
      const old = await client.get(`/posts/${p.id}`).catch(() => null);
      const body = old?.content ?? old?.data?.content;
      const sameTitle = similarTitle(p.title, title);
      if (!body) {
        if (sameTitle) errors.push(`Too similar to existing post #${p.id} "${p.title}": choose a new angle and title.`);
        continue;
      }
      const o = textOverlap(content, body);
      const pct = (x) => `${Math.round(x * 100)}%`;
      if (o.wording >= 0.2 || o.topic >= 0.85) errors.push(`Repeats existing post #${p.id} "${p.title}": ${pct(o.wording)} of the wording and ${pct(o.topic)} of the subject matter are the same. Write about what it does not cover, or improve that post instead.`);
      else if (sameTitle) errors.push(`The text is different from existing post #${p.id}, but the title "${p.title}" is nearly the same: give this article its own title, so readers and search engines can tell them apart.`);
      else if (o.topic >= 0.6) warnings.push(`Close to existing post #${p.id} "${p.title}" (${pct(o.topic)} of the subject matter): make sure this article adds what that one does not, and link to it.`);
    }
  } catch {
    warnings.push('Could not check the site for a post with the same title.');
  }
  return { errors, warnings };
}

function similarTitle(a, b) {
  const x = titleWords(a);
  const y = titleWords(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
}

/** The sentence of a page that shares the most words with a quote that is not on it, or null when nothing is close. */
export function closestSentence(page, quote) {
  const words = (t) => new Set(normalizeText(t).match(/[\p{L}\p{N}]{3,}/gu) || []);
  const wanted = words(quote);
  let best = null;
  let most = 0.5; // half of the quote's words, or it is another sentence
  for (const s of String(page).split(/(?<=[.!?])\s+|\n+/)) {
    if (s.length < QUOTE_MIN || s.length > 500) continue;
    const have = words(s);
    const share = [...wanted].filter((w) => have.has(w)).length / (wanted.size || 1);
    if (share > most) { most = share; best = s.trim(); }
  }
  return best;
}

async function checkSource(src, { fetchPage, ownSite }) {
  const out = { url: src.url, status: 'failed', reason: '' };
  let site;
  try {
    site = siteOf(src.url);
  } catch {
    return { ...out, reason: 'not a valid address' };
  }
  if (ownSite && site === ownSite) return { ...out, reason: 'our own site does not count as a source' };
  const quote = normalizeText(src.quote || '');
  if (quote.length < QUOTE_MIN || quote.length > QUOTE_MAX) {
    return { ...out, reason: `the quote must be ${QUOTE_MIN}–${QUOTE_MAX} characters copied exactly from the page` };
  }
  const page = await fetchPage(src.url);
  if (!page.ok) return { ...out, reason: page.reason || 'the page could not be opened' };
  if (!normalizeText(page.text).includes(quote)) {
    const near = closestSentence(page.text, src.quote);
    return { ...out, reason: (page.text.length < 200
      ? 'the quote was not found on the page, which shows almost no text without JavaScript: use another source. '
      : `the page opened and was read (${page.text.length} characters), but your quote is not on it. The website is not the problem, so changing to other websites won't help: copy one whole sentence exactly as it stands there, with nothing left out, joined or reworded. `)
      + (near ? 'The closest sentence there is in closest_on_page: quote it only if it says what your article says.' : 'Nothing on the page is close to it: never write a quote from memory or from a summary. Open the page with read_source (find jumps to a word) and copy from there, or drop this source and its claims.'),
    ...(near ? { closest_on_page: near } : {}) };
  }
  return { url: src.url, status: 'verified', site, class: classFor(page.finalUrl || src.url), final_url: page.finalUrl };
}

/** Subjects and types where at least one source must be primary or scholarly. */
export const STRONG_SUBJECTS = ['history', 'science', 'space', 'mathematics', 'health', 'environment_nature'];
export const STRONG_TYPES = ['history', 'biography'];

/** The different years and older dates in a text: a history or biography needs some. */
export const datesIn = (text) => new Set([...(text.match(YEAR) || []), ...(text.match(OLD_DATE) || []).map((d) => d.toLowerCase())]);

/** The article's text without its Sources list (addresses and titles there are not claims). */
const claimsText = (content) => pageText(content.replace(/<h2\b[^>]*>\s*(?:<[^>]+>)*\s*(?:sources|references)\b[\s\S]*?<\/h2>[\s\S]*?(?=<h2\b|$)/i, ''));

/** Subjects where a writer makes up numbers to explain something. */
const EXAMPLE_SUBJECTS = ['mathematics', 'money', 'business', 'science', 'education_careers', 'technology', 'artificial_intelligence'];
/**
 * The content without its worked examples: paragraphs, rows and list items that say "suppose", "imagine" or "worked example",
 * and in mathematics also calculations (with "=") and code. Their numbers are invented to explain and are on no source.
 */
export function withoutExamples(content, subject) {
  if (!EXAMPLE_SUBJECTS.includes(subject)) return content;
  return content.replace(/<(p|li|tr|pre|blockquote|figcaption)\b[^>]*>[\s\S]*?<\/\1>/gi, (block, tag) => {
    const t = pageText(block);
    return /\b(?:suppose|imagine|let['’]s say|worked example)\b/i.test(t) || (subject === 'mathematics' && (tag.toLowerCase() === 'pre' || /[=≈<>≤≥]/.test(t))) ? ' ' : block;
  });
}

/**
 * @param {{title, content, image_id?, sources, skills_used?, required_skills_installed?, derived_numbers?}} input
 * @param {{client, siteUrl?, fetchPage?}} deps
 */
export async function checkArticle(input, { client, siteUrl, fetchPage = defaultFetchPage, trust = null }) {
  const errors = [];
  const warnings = [];
  const content = articleHtml(input.content);
  const text = pageText(content);
  const ownSite = siteUrl ? siteOf(siteUrl) : null;

  // The article must have been started with start_article (so the agent received the checklist and rules).
  const article = getArticle(input.article_id);
  if (!article) errors.push('Unknown article_id: call start_article first, follow its checklist, and pass the ARTICLE ID it gives you.');
  const targets = article ? { ...article.targets, sources: sourcesNeeded(article) } : targetsFor();

  // Markdown instead of HTML: headings, lists and links would all be missed below, and shown as raw signs on the site.
  if (/^\s{0,3}#{1,6}\s+\S/m.test(content) || /\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)/.test(content)) {
    errors.push('The content is Markdown. Send HTML: <h2>, <h3>, <p>, <ul><li>, <table> and <a href="…">, without the title. Until then headings, links and images can\'t be found, so fix this first: some errors below come from it.');
  }

  // Sources: open each page and find each quote (a page may be given more than once, with different quotes).
  const pages = new Map();
  const cachedFetch = (url) => {
    if (!pages.has(url)) pages.set(url, fetchPage(url));
    return pages.get(url);
  };
  const sources = await Promise.all((input.sources || []).map((s) => checkSource(s, { fetchPage: cachedFetch, ownSite })));
  // A real sentence credited to the wrong page.
  await Promise.all(sources.map(async (s, i) => {
    const quote = normalizeText(input.sources[i].quote || '');
    if (s.status === 'verified' || quote.length < QUOTE_MIN) return;
    for (const other of input.sources) {
      if (sameUrl(other.url, s.url) || !/^https?:/i.test(other.url)) continue;
      const page = await cachedFetch(other.url);
      if (page.ok && normalizeText(page.text).includes(quote)) { s.reason += ` This sentence is on ${other.url}, not here: never credit a page with another page's words.`; return; }
    }
  }));
  const verified = [];
  for (const s of sources) if (s.status === 'verified' && !verified.some((v) => v.url === s.url)) verified.push(s);
  const failed = sources.filter((s) => s.status !== 'verified');
  if (failed.length) {
    errors.push(`${failed.length} source quote(s) not verified: fix them, or remove them together with the claims they were meant to support (see sources).`);
  }
  for (const s of verified) s.class = classFor(s.final_url || s.url, text);
  if (trust) await Promise.all(verified.map(async (s) => { s.trust = await trust(s.final_url || s.url).catch(() => null); if (s.trust && isStrong(s.class)) s.trust = { level: 'trusted', why: s.trust.level === 'trusted' ? s.trust.why : 'the organisation\'s own site' }; }));
  const refused = verified.filter((s) => s.trust?.level === 'refused');
  if (refused.length) errors.push(`Not trusted: ${refused.map((s) => `${s.site} (${s.trust.why})`).join('; ')}. Find these facts on another website.`);
  const weak = verified.filter((s) => s.trust?.level === 'weak');
  if (weak.length) warnings.push(`Little-known sites, which don't count toward the number of sources: ${weak.map((s) => `${s.site} (${s.trust.why})`).join('; ')}. Confirm their facts with a known one.`);
  const notAsked = verified.filter((s) => s.trust?.level === 'unknown');
  if (notAsked.length) warnings.push(`Not checked yet, so not counted: ${notAsked.map((s) => s.site).join(', ')}. Check again in a minute.`);
  const counting = countingSources(verified.filter((s) => !s.trust || s.trust.level === 'trusted'));
  const sites = new Set(counting.map((s) => s.site));
  if (counting.length < targets.sources) {
    errors.push(`Only ${counting.length} source(s) count; at least ${targets.sources} sources are needed whose pages open and contain the quoted text`
      + `${verified.length > counting.length ? ' (videos and social posts don\'t count, and only one encyclopaedia page does)' : ''}. Fix or replace the failed ones (see sources). Wikipedia alone can never pass: only one of its pages counts.`);
  } else if (sites.size < targets.sites) {
    errors.push(`The verified sources come from ${sites.size} site(s); use at least ${targets.sites} different sites.`);
  }
  if ((STRONG_SUBJECTS.includes(input.subject) || STRONG_TYPES.includes(input.article_type)) && !verified.some((s) => isStrong(s.class))) {
    errors.push('This subject needs at least one primary or scholarly source (an official body, a museum or archive, a university, a paper). '
      + 'Find one with the research tool (openalex, crossref, pubmed, internet_archive).');
  }

  // Research receipts: the agent looked things up and really opened what it cites.
  const receipts = article ? receiptsOf(article) : { lookups: 0, kinds: [], queries: 0, pages_opened: 0 };
  if (article) {
    if (receipts.lookups < targets.lookups) {
      errors.push(`Not enough research: ${receipts.lookups} website(s) or searches counted; at least ${targets.lookups} are needed. Find more pages with your own web search and open each with read_source.`);
    }
    const unread = verified.filter((s) => !wasOpened(article, s.url) && !wasOpened(article, s.final_url));
    if (unread.length) errors.push(`Open these sources with read_source and read them before you cite them: ${unread.map((s) => s.url).join(', ')}`);
  }
  const links = [...content.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  for (const s of verified) {
    if (!links.some((l) => sameUrl(l, s.url) || (s.final_url && sameUrl(l, s.final_url)))) {
      errors.push(`Link this source in the article's Sources section: ${s.url}`);
    }
  }

  // Every link to another site is a checked source: an article must not list sources nobody verified.
  const checkedLinks = [...content.replace(/<figure\b[\s\S]*?<\/figure>/gi, '').matchAll(/<a\b[^>]*\bhref\s*=\s*["'](https?:[^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  const unchecked = [...new Set(checkedLinks)].filter((l) => {
    try { if (siteOf(l) === ownSite) return false; } catch { /* a broken address is reported too */ }
    return !verified.some((s) => sameUrl(l, s.url) || (s.final_url && sameUrl(l, s.final_url)));
  });
  if (unchecked.length) {
    errors.push(`${unchecked.length} link(s) in the article are not verified sources: ${unchecked.slice(0, 10).join(', ')}. Open each with read_source and add it to sources with a quote, or remove the link and what it supports.`);
  }

  // Featured image with a known credit.
  let credit = null;
  if (input.image_id === undefined || input.image_id === null) {
    errors.push('No featured image: find one with find_images, upload it with upload_image, and pass its image_id.');
  } else {
    credit = creditFor(input.image_id);
    if (!credit) errors.push(`Image ${input.image_id} was not uploaded with upload_image in this session, so its licence and credit are unknown. Use find_images + upload_image.`);
  }

  // Images inside the article, and what the agent saw in each image.
  const inside = [];
  for (const [tag] of content.matchAll(/<img\b[^>]*>/gi)) {
    const src = (tag.match(/\bsrc\s*=\s*["']([^"']*)["']/i)?.[1] || '').replace(/&amp;/g, '&');
    const alt = tag.match(/\balt\s*=\s*"([^"]*)"|\balt\s*=\s*'([^']*)'/i);
    const img = imageByUrl(src);
    if (!img) { errors.push(`The image ${src || '(no address)'} was not uploaded with upload_image: use the html that upload_image returns, never a direct web link.`); continue; }
    if (((alt?.[1] ?? alt?.[2]) || '').trim().length < 5) errors.push(`Image ${img.id} in the article needs alt text that says what it shows.`);
    if (inside.some((i) => i.id === img.id)) errors.push(`Image ${img.id} is in the article twice.`);
    else inside.push(img);
    const figure = [...content.matchAll(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi)].map((m) => m[0]).find((f) => f.includes(tag));
    const caption = figure ? pageText(figure.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || '') : '';
    const text = pageText(creditFor(img.id)?.line || '');
    if (!text || !normalizeText(caption).includes(normalizeText(text))) errors.push(`Image ${img.id} needs its caption with the credit: use the html that upload_image returned (${text}).`);
  }
  const featured = credit ? imageInfo(input.image_id) : null;
  if (featured && inside.some((i) => i.id === featured.id)) errors.push('The featured image is already shown at the top of the post: use a different image inside the article.');
  const used = [featured, ...inside].filter((i, n, all) => i && all.findIndex((x) => x?.id === i.id) === n);
  if (used.length < targets.imagesMin) errors.push(`The article has ${used.length} image(s); use at least ${targets.imagesMin}: the featured image and ${targets.imagesMin - 1} or more inside the article.`);
  if (used.length > targets.imagesMax) warnings.push(`${used.length} images: more than ${targets.imagesMax} slows the page. Keep the ones that explain something.`);
  const seen = new Map((input.images_checked || []).map((c) => [String(c.image_id), c.shows]));
  for (const i of used) {
    if (!i.viewed) errors.push(`You have not looked at image ${i.id}: open it with fetch_image, make sure it shows the right subject, place and time, then upload it again.`);
    else if (!seen.has(i.id)) errors.push(`Say what image ${i.id} shows in images_checked, after looking at it.`);
    if (i.width && i.width < 600) errors.push(`Image ${i.id} is only ${i.width} pixels wide: use one of at least 600 (1200 is better).`);
    if (i.generated && (STRONG_TYPES.includes(input.article_type) || ['news', 'fact_check'].includes(input.article_type) || ['history', 'world_news', 'biographies'].includes(input.subject))) {
      errors.push(`Image ${i.id} is AI-generated: history, biography, news and fact-check articles use real pictures only.`);
    }
  }

  // Skills: the required ones are installed, and the humanizer was run on the draft.
  const missing = missingSkillFiles();
  if (missing.length) errors.push(`Files of this MCP are missing (skills/${missing.join(', skills/')}): ask the user to run its update.`);
  const skills = (input.skills_used || []).map((s) => skillName(s?.name)).filter(Boolean);
  if (!skills.includes('humanizer')) {
    errors.push('Run the humanizer skill on the final draft and list it in skills_used (name and purpose), with every other skill you used.');
  }

  // Structure the playbook asks for.
  const headings = [...content.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ level: m[1], text: pageText(m[2]) }));
  const h2s = headings.filter((h) => h.level === '2');
  if (h2s.length < LIMITS.sections) errors.push(`Structure the article in at least ${LIMITS.sections} sections with h2 headings (found ${h2s.length}).`);
  if (!headings.some((h) => /^(sources|references|sources and further reading)\b/i.test(h.text))) {
    errors.push('Add a "Sources" heading (h2) with a list that links every source.');
  }
  if (!['news', 'fact_check'].includes(input.article_type) && !headings.some((h) => /\bfaq\b|frequently asked|common questions/i.test(h.text))) {
    errors.push('Add an FAQ section: an h2 "FAQ" with 3 to 5 real questions readers ask (h3) and short answers.');
  }

  // Machine-sounding phrases.
  const plain = normalizeText(text);
  const hits = AI_PHRASES.filter((p) => plain.includes(normalizeText(p)));
  if (hits.length >= 2) {
    errors.push(`The text sounds machine-written (${hits.join(', ')}): do the human-sounding edit (humanizer skill or the playbook's step 6) and remove these.`);
  } else if (hits.length === 1) {
    warnings.push(`Machine-sounding phrase: "${hits[0]}". Rewrite it in plain words.`);
  }

  // Rules of the article type and sensitive subjects (playbook part "article_types").
  const type = input.article_type;
  const years = datesIn(text);
  if ((type === 'history' || type === 'biography') && years.size < LIMITS.historyYears) {
    errors.push(`A ${type} article needs real dates: mention at least ${LIMITS.historyYears} different years, centuries or other dates (found ${years.size}). Add a short timeline.`);
  }

  // Numbers and dates: each one is on a source page, in the market data, in the user's own material, or worked out from those.
  const pageTexts = (await Promise.all(verified.map((v) => cachedFetch(v.url)))).filter((p) => p.ok).map((p) => p.text);
  const copied = copiedSentences(content, (await Promise.all(verified.map(async (v) => ({ url: v.url, text: (await cachedFetch(v.url)).text || '' })))));
  if (copied.length) errors.push(copiedMessage(copied));
  if (type === 'news') {
    const newest = pageTexts.map((t) => newestDate(t)).filter(Boolean).sort().at(-1);
    if (newest && daysSince(newest) > 7) warnings.push(`Your newest source page is from ${newest}. Search the last 7 days again, by country and in the local languages, before you call this up to date.`);
  }
  // A photo's own title in its credit ("IMG 6313") is not a claim of the article.
  // The title of one of our own posts, as the text of its link, isn't a claim of this article either.
  const claimed = content.replace(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/a>/gi, (link, href) => {
    try { return ownSite && siteOf(new URL(href.replace(/&amp;/g, '&'), siteUrl).href) === ownSite ? ' ' : link; } catch { return link; }
  });
  const claims = used.reduce((t, i) => t.replaceAll(pageText(creditFor(i.id)?.line || '') || '\0', ' '), claimsText(withoutExamples(claimed, input.subject)));
  const numbers = checkNumbers(`${input.title}. ${claims}`, { pages: [...pageTexts, ...(article?.data || [])], material: article?.material, derived: input.derived_numbers });
  if (numbers.unknown.length) {
    errors.push(`These numbers or dates are on none of your source pages: ${numbers.unknown.slice(0, 20).join(', ')}. Correct them, cite the page that has them, `
      + 'remove them, or, if you worked one out, list it in derived_numbers with the working.'
      + (failed.length ? ' Fix the failed sources first: some of these numbers may be on those pages, which count only once their quote is right.' : ''));
  }
  if (numbers.badDerived.length) errors.push(`derived_numbers must show the working from numbers on your sources: ${numbers.badDerived.join(', ')}.`);
  if (numbers.own.length) warnings.push(`These numbers are only in the user's own material: ${numbers.own.join(', ')}. Check them if you can, and say in the text that they are the user's.`);
  if ((type === 'news' || type === 'fact_check') && !years.size && !MONTH.test(text)) {
    errors.push('Say when it happened: a news or fact-check article must give the date (for example "On 12 March 2026 …").');
  }
  if (type === 'fact_check' && !/\bverdict\b/i.test(text)) {
    errors.push('A fact check needs a clear verdict near the top (for example "Verdict: false" or "Verdict: missing context").');
  }
  if (NOT_ADVICE[input.subject] && !NOT_ADVICE[input.subject].test(text)) {
    errors.push(input.subject === 'health'
      ? 'Health articles must say they are not medical advice and that readers should ask a doctor or pharmacist.'
      : 'Money articles must say plainly that they are not financial advice.');
  }
  if (input.subject === 'mathematics') warnings.push('Check every calculation a second way before saving.');
  if (input.subject === 'law_politics') warnings.push('Keep it neutral: official sources first, both sides where there are sides.');

  // Rules of the subject: religion, wars, money, news, entertainment.
  const subject = subjectChecks({ title: input.title, content, text: claimsText(content), subject: input.subject, type, pages: pageTexts, imagesChecked: input.images_checked });
  errors.push(...subject.errors);
  warnings.push(...subject.warnings);

  // Search: the keyword and the fields of the search result.
  const seo = checkSeo({ title: input.title, content, text, seo: input.seo, updating: Boolean(input.post_id) });
  errors.push(...seo.errors);
  warnings.push(...seo.warnings);

  // Length and structure.
  const wordCount = text ? text.split(' ').length : 0;
  if (wordCount < LIMITS.words) errors.push(`The article has ${wordCount} words; write at least ${LIMITS.words}.`);
  if (ownSite) {
    const internal = links.filter((l) => { try { return siteOf(new URL(l, siteUrl).href) === ownSite; } catch { return false; } });
    if (internal.length < LIMITS.internalLinks) {
      try {
        const posts = (await client.get('/posts'))?.items || [];
        if (posts.length >= 3) {
          errors.push(`Link to at least ${LIMITS.internalLinks} of our own posts that fit (find them with list_posts); found ${internal.length}.`);
        } else {
          warnings.push('Few posts on the site yet: link to our own posts when there are related ones.');
        }
      } catch {
        warnings.push(`Fewer than ${LIMITS.internalLinks} links to our own posts (the site could not be asked how many posts it has).`);
      }
    }
  }

  // Not a repeat of an existing post: the finished text is compared with every post whose title looks alike.
  const repeat = await repeatCheck(client, { title: input.title, content: input.content, post_id: input.post_id });
  errors.push(...repeat.errors);
  warnings.push(...repeat.warnings);

  // Quality score: the benchmark uses the same one.
  const quality = qualityScore({ sources: counting, sites: sites.size, targets, receipts, numbers, text, content, machinePhrases: hits.length, images: used });
  if (quality.total < quality.needed) {
    errors.push(`Quality score ${quality.total} of 100; at least ${quality.needed} is needed. To raise it: ${quality.improve.slice(0, 3).join('; ')}.`);
  }
  if (article) article.checks++;

  const result = { passed: errors.length === 0, quality, receipts, checks: article?.checks, article_type: type, subject: input.subject, errors, warnings, sources, word_count: wordCount };
  if (result.passed) {
    result.verification_id = recordVerification({ content, imageId: input.image_id, credit, seo: seo.fields });
    result.next_step = `Call ${input.post_id ? `update_post with id ${input.post_id}` : 'create_post'} with exactly this title and content, the same image_id and this verification_id`
      + `${input.post_id ? '' : ', plus summary, category_id (from list_categories), tags (3 to 6) and the same meta_description (the checked SEO fields are the ones saved)'}. Any change to the content needs a new check_article.`;
  } else {
    result.next_step = 'Fix every error, then call check_article again with the corrected article.'
      + ((article?.checks || 0) >= 2 && failed.length ? ` This was check ${article.checks} and ${failed.length} source(s) still fail, so rewriting the text again won't help. Work from the sources: `
        + '1. open each page with read_source and copy one sentence for each fact you need; 2. drop every claim, number and source that no opened page supports; 3. write the article again from those sentences only.' : '')
      + ' Keep this topic: another topic is a new article and needs a new start_article and its own research.';
  }
  return result;
}

/**
 * Records a passed check for this exact (already cleaned) content and image; returns its verification_id.
 * Only checkArticle calls this in the server.
 */
export function recordVerification({ content, imageId, credit = null, seo = {} }) {
  const id = `ver_${randomBytes(16).toString('base64url')}`;
  verifications.set(id, { contentHash: hashOf(content), imageId: String(imageId), credit, seo, expires: Date.now() + VERIFY_TTL });
  while (verifications.size > MAX_VERIFICATIONS) verifications.delete(verifications.keys().next().value);
  return id;
}

/**
 * Looks up a verification for content about to be saved (already cleaned with articleHtml).
 * @returns {{ok: true, imageId: string, credit: object|null} | {ok: false, reason: string}}
 */
export function peekVerification(id, content, imageId) {
  const v = id ? verifications.get(id) : null;
  if (!v || v.expires < Date.now()) return { ok: false, reason: 'This article has no valid verification_id (missing, unknown, used or expired).' };
  if (v.contentHash !== hashOf(content)) return { ok: false, reason: 'The article changed after check_article.' };
  if (imageId !== undefined && imageId !== null && String(imageId) !== v.imageId) {
    return { ok: false, reason: `image_id ${imageId} is not the image that was checked (${v.imageId}).` };
  }
  return { ok: true, imageId: v.imageId, credit: v.credit, seo: v.seo };
}

/** A verification is used once: after the post is saved. */
export function consumeVerification(id) {
  verifications.delete(id);
}
