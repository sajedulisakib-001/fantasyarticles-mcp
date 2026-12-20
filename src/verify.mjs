// check_article: verifies an article before it may be saved on the site. Each source page is opened and must
// contain the exact quote the agent gives for it, so invented facts and links fail. Passing articles get a
// verification_id that create_post/update_post require; it is tied to the checked content and image.
import { createHash, randomBytes } from 'node:crypto';
import { articleHtml } from './html.mjs';
import { pageText, fetchPage as defaultFetchPage } from './netguard.mjs';
import { creditFor } from './images.mjs';
import { knownArticle } from './session.mjs';
import { missingRequiredSkills, skillName } from './skills.mjs';

export const MIN_SOURCES = 3;

/** Article types (playbook part "article_types") and subject keys (part "subjects"). */
export const ARTICLE_TYPES = ['history', 'biography', 'explainer', 'news', 'fact_check', 'how_to', 'list', 'comparison', 'guide'];
export const SUBJECTS = ['technology', 'artificial_intelligence', 'science', 'space', 'mathematics', 'history', 'business', 'biographies',
  'entertainment', 'movies_tv', 'music', 'gaming', 'viral_trends', 'world_news', 'health', 'money', 'sports', 'travel_places', 'food',
  'culture_society', 'environment_nature', 'education_careers', 'lifestyle_home', 'automotive', 'art_books', 'myths_fun_facts', 'law_politics'];
const HISTORY_SOURCES = 4;
const MIN_SECTIONS = 3;
const MIN_INTERNAL_LINKS = 2;
/** Phrases that make text sound machine-written (the humanizer edit removes them). */
const AI_PHRASES = ['delve', "in today's fast-paced world", "in today's digital age", 'rich tapestry', 'tapestry of', 'testament to',
  "it's important to note", 'it is important to note', "it's worth noting", 'navigate the complexities', 'ever-evolving',
  'ever-changing landscape', 'game-changer', 'unlock the power', 'unleash the', 'embark on a journey', 'in the realm of',
  'a myriad of', 'plays a crucial role', 'in conclusion', 'seamlessly', 'look no further', 'harness the power', "let's dive",
  'dive into the world', 'at the end of the day', 'stands as a', 'serves as a beacon', 'the world of', 'buckle up'];
const YEAR = /\b(1[0-9]{3}|20[0-9]{2})\b/g;
const MONTH = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
const NOT_ADVICE = {
  health: /not (?:medical|health) advice|(?:ask|consult|see|talk to) (?:a|your) (?:doctor|pharmacist|health ?care|gp|physician)/i,
  money: /not (?:financial|investment) advice|(?:ask|consult|talk to) (?:a|an|your) (?:financial|independent) ?(?:adviser|advisor|professional)/i,
};
export const MIN_WORDS = 500;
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

function similarTitle(a, b) {
  const x = titleWords(a);
  const y = titleWords(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both) >= 0.8;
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
    return { ...out, reason: 'the quote was not found on the page: copy a sentence exactly as it appears (pages that only load text with JavaScript cannot be checked; use another source)' };
  }
  return { url: src.url, status: 'verified', site, final_url: page.finalUrl };
}

/**
 * @param {{title, content, image_id?, sources, skills_used?, required_skills_installed?}} input
 * @param {{client, siteUrl?, fetchPage?}} deps
 */
export async function checkArticle(input, { client, siteUrl, fetchPage = defaultFetchPage }) {
  const errors = [];
  const warnings = [];
  const content = articleHtml(input.content);
  const text = pageText(content);
  const ownSite = siteUrl ? siteOf(siteUrl) : null;

  // Sources: open each page and find each quote (a page may be given more than once, with different quotes).
  const pages = new Map();
  const cachedFetch = (url) => {
    if (!pages.has(url)) pages.set(url, fetchPage(url));
    return pages.get(url);
  };
  const sources = await Promise.all((input.sources || []).map((s) => checkSource(s, { fetchPage: cachedFetch, ownSite })));
  const verified = [];
  for (const s of sources) if (s.status === 'verified' && !verified.some((v) => v.url === s.url)) verified.push(s);
  const failed = sources.filter((s) => s.status !== 'verified');
  if (failed.length) {
    errors.push(`${failed.length} source quote(s) not verified: fix them, or remove them together with the claims they were meant to support (see sources).`);
  }
  if (verified.length < MIN_SOURCES) {
    errors.push(`Only ${verified.length} source(s) verified; at least ${MIN_SOURCES} sources are needed whose pages open and contain the quoted text. Fix or replace the failed ones (see sources).`);
  }
  const sites = new Set(verified.map((s) => s.site));
  if (verified.length >= MIN_SOURCES && sites.size < MIN_SOURCES) {
    errors.push(`The verified sources come from ${sites.size} site(s); use at least ${MIN_SOURCES} different sites.`);
  }
  const links = [...content.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  for (const s of verified) {
    if (!links.some((l) => sameUrl(l, s.url) || (s.final_url && sameUrl(l, s.final_url)))) {
      errors.push(`Link this source in the article's Sources section: ${s.url}`);
    }
  }

  // Featured image with a known credit.
  let credit = null;
  if (input.image_id === undefined || input.image_id === null) {
    errors.push('No featured image: find one with find_images, upload it with upload_image, and pass its image_id.');
  } else {
    credit = creditFor(input.image_id);
    if (!credit) errors.push(`Image ${input.image_id} was not uploaded with upload_image in this session, so its licence and credit are unknown. Use find_images + upload_image.`);
  }

  // Skills: the required ones are installed, and the humanizer was run on the draft.
  const missing = missingRequiredSkills(input.required_skills_installed);
  if (missing.length) {
    errors.push(`Required skills not installed: ${missing.join(', ')}. Ask the user the Yes/No question from start_article step 0, `
      + 'install them on Yes and list all four in required_skills_installed. On No, write no article.');
  }
  const used = (input.skills_used || []).map((s) => skillName(s?.name)).filter(Boolean);
  if (!used.includes('humanizer')) {
    errors.push('Run the humanizer skill on the final draft and list it in skills_used (name and purpose), with every other skill you used.');
  }

  // The article must have been started with start_article (so the agent received the checklist and rules).
  if (!knownArticle(input.article_id)) {
    errors.push('Unknown article_id: call start_article first, follow its checklist, and pass the ARTICLE ID it gives you.');
  }

  // Structure the playbook asks for.
  const headings = [...content.matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ level: m[1], text: pageText(m[2]) }));
  const h2s = headings.filter((h) => h.level === '2');
  if (h2s.length < MIN_SECTIONS) errors.push(`Structure the article in at least ${MIN_SECTIONS} sections with h2 headings (found ${h2s.length}).`);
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
  const years = new Set(text.match(YEAR) || []);
  if (type === 'history' || type === 'biography') {
    if (verified.length < HISTORY_SOURCES) errors.push(`A ${type} article needs at least ${HISTORY_SOURCES} sources (${verified.length} verified so far).`);
    if (years.size < 3) errors.push(`A ${type} article needs real dates: mention at least 3 different years (found ${years.size}). Add a short timeline.`);
  }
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

  // Length and structure.
  const wordCount = text ? text.split(' ').length : 0;
  if (wordCount < MIN_WORDS) errors.push(`The article has ${wordCount} words; write at least ${MIN_WORDS}.`);
  if (ownSite) {
    const internal = links.filter((l) => { try { return siteOf(new URL(l, siteUrl).href) === ownSite; } catch { return false; } });
    if (internal.length < MIN_INTERNAL_LINKS) {
      try {
        const posts = (await client.get('/posts'))?.items || [];
        if (posts.length >= 3) {
          errors.push(`Link to at least ${MIN_INTERNAL_LINKS} of our own posts that fit (find them with list_posts); found ${internal.length}.`);
        } else {
          warnings.push('Few posts on the site yet: link to our own posts when there are related ones.');
        }
      } catch {
        warnings.push(`Fewer than ${MIN_INTERNAL_LINKS} links to our own posts (the site could not be asked how many posts it has).`);
      }
    }
  }

  // Not a repeat of an existing post.
  try {
    const found = await client.get('/posts', { q: String(input.title).slice(0, 100) });
    const items = found?.items || [];
    const twin = items.find((p) => similarTitle(p.title, input.title));
    if (twin) errors.push(`Too similar to existing post #${twin.id} "${twin.title}": choose a new angle and title.`);
  } catch {
    warnings.push('Could not check the site for a post with the same title.');
  }

  const result = { passed: errors.length === 0, article_type: type, subject: input.subject, errors, warnings, sources, word_count: wordCount };
  if (result.passed) {
    result.verification_id = recordVerification({ content, imageId: input.image_id, credit });
    result.next_step = 'Call create_post with exactly this title and content, the same image_id and this verification_id. Any change to the content needs a new check_article.';
  } else {
    result.next_step = 'Fix every error, then call check_article again with the corrected article.';
  }
  return result;
}

/**
 * Records a passed check for this exact (already cleaned) content and image; returns its verification_id.
 * Only checkArticle calls this in the server.
 */
export function recordVerification({ content, imageId, credit = null }) {
  const id = `ver_${randomBytes(16).toString('base64url')}`;
  verifications.set(id, { contentHash: hashOf(content), imageId: String(imageId), credit, expires: Date.now() + VERIFY_TTL });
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
  return { ok: true, imageId: v.imageId, credit: v.credit };
}

/** A verification is used once: after the post is saved. */
export function consumeVerification(id) {
  verifications.delete(id);
}
