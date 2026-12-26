// How good a source is (judged by its address), and the 0 to 100 quality score that check_article and the benchmark share.
import { LIMITS } from './rules.mjs';

const on = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));
const SCHOLARLY = ['doi.org', 'arxiv.org', 'ncbi.nlm.nih.gov', 'nature.com', 'science.org', 'sciencedirect.com', 'springer.com', 'wiley.com',
  'jstor.org', 'plos.org', 'academic.oup.com', 'cambridge.org', 'cell.com', 'pnas.org', 'frontiersin.org', 'mdpi.com', 'tandfonline.com',
  'sagepub.com', 'royalsocietypublishing.org', 'ieee.org', 'acm.org', 'thelancet.com', 'nejm.org', 'bmj.com', 'biorxiv.org', 'medrxiv.org',
  'openalex.org', 'semanticscholar.org', 'aps.org', 'iop.org'];
const PRIMARY = ['europa.eu', 'un.org', 'unesco.org', 'worldbank.org', 'imf.org', 'oecd.org', 'archive.org', 'gutenberg.org', 'si.edu', 'icrc.org',
  'ecb.europa.eu', 'nobelprize.org', 'metmuseum.org', 'computerhistory.org', 'nhm.ac.uk', 'nationaltrust.org.uk', 'w3.org', 'ietf.org', 'iso.org'];
const NEWS = ['reuters.com', 'apnews.com', 'bbc.com', 'bbc.co.uk', 'theguardian.com', 'nytimes.com', 'washingtonpost.com', 'ft.com', 'economist.com',
  'bloomberg.com', 'wsj.com', 'aljazeera.com', 'npr.org', 'dw.com', 'france24.com', 'afp.com', 'cnn.com', 'cbsnews.com', 'nbcnews.com',
  'abcnews.go.com', 'thedailystar.net', 'prothomalo.com', 'thehindu.com', 'scmp.com', 'time.com', 'theatlantic.com', 'variety.com',
  'hollywoodreporter.com', 'arstechnica.com', 'theverge.com', 'wired.com', 'cnbc.com', 'politico.com', 'axios.com'];
const REFERENCE = ['wikipedia.org', 'wikimedia.org', 'wikidata.org', 'britannica.com', 'encyclopedia.com', 'openlibrary.org'];
const VIDEO = ['youtube.com', 'youtu.be', 'vimeo.com', 'tiktok.com', 'dailymotion.com'];
const SOCIAL = ['reddit.com', 'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'threads.net', 'quora.com', 'medium.com', 'pinterest.com',
  'linkedin.com', 'tumblr.com', 'fandom.com'];

/** scholarly | primary | news | reference | video | social | other */
export function sourceClass(url) {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  if (on(host, VIDEO)) return 'video';
  if (on(host, SOCIAL)) return 'social';
  if (on(host, REFERENCE)) return 'reference';
  if (on(host, SCHOLARLY) || /\.edu(\.[a-z]{2})?$|\.ac\.[a-z]{2}$/.test(host)) return on(host, PRIMARY) ? 'primary' : 'scholarly';
  if (on(host, PRIMARY) || /\.(gov|mil)(\.[a-z]{2})?$|\.(int|museum)$|\.gouv\.fr$|\.gc\.ca$/.test(host)
    || /museum([.-]|$)|(^|[.-])(national)?(archives?|library)([.-]|$)/.test(host)) return 'primary';
  if (on(host, NEWS)) return 'news';
  return 'other';
}

/** The sources that count toward the minimum: no videos or social posts, and at most one encyclopaedia page. */
export function countingSources(verified) {
  let reference = 0;
  return verified.filter((s) => {
    const c = s.class || sourceClass(s.url);
    if (c === 'video' || c === 'social') return false;
    return c !== 'reference' || ++reference === 1;
  });
}

/**
 * The website of the company or organisation the text is about (apple.com for an article on Apple) is the original source for
 * what it did and said. Its name must stand in the text as a name, inside sentences, so "history" or "space" don't make history.com official.
 */
export function classFor(url, about = '') {
  const known = sourceClass(url);
  if (known !== 'other') return known;
  const labels = new URL(url).hostname.toLowerCase().replace(/^www\./, '').split('.');
  const name = labels.length > 2 && labels.at(-2).length <= 3 && labels.at(-1).length === 2 ? labels.at(-3) : labels.at(-2);
  if (!name || name.length < 3) return known;
  const asName = [...String(about).matchAll(/(?<=[\p{Ll}\p{N},;:’'"”)]\s)\p{Lu}[\p{L}\p{N}]+/gu)].filter((m) => m[0].toLowerCase() === name).length;
  return asName >= 2 ? 'primary' : known;
}

export const isStrong = (c) => c === 'primary' || c === 'scholarly';

const part = (max, share) => Math.round(max * Math.max(0, Math.min(1, share)));

/**
 * @param {{sources: Array<{class}>, sites: number, targets, receipts, numbers: {total, unknown, badDerived}, text: string, content: string,
 *   machinePhrases: number, images: Array<{width}>}} f facts check_article measured
 * @returns {{total: number, needed: number, breakdown: Record<string, string>, improve: string[]}}
 */
export function qualityScore(f) {
  const strong = f.sources.filter((s) => isStrong(s.class)).length;
  const headings = [...f.content.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
  const questions = headings.filter((h) => /\?$/.test(h) || /^(how|why|what|when|where|who|which|can|does|is|are)\b/i.test(h)).length;
  const sentences = f.text.split(/(?<=[.!?।])\s+/).filter((s) => s.split(' ').length > 2);
  const longest = sentences.length ? sentences.filter((s) => s.split(' ').length > 35).length / sentences.length : 0;
  const parts = {
    sources: [15, 0.5 * (f.sources.length / (f.targets.sources + 2)) + 0.5 * (f.sites / (f.targets.sites + 1)), 'add more independent sources'],
    source_quality: [20, f.sources.length ? 0.3 + 0.7 * Math.min(1, strong / Math.max(2, f.sources.length * 0.4)) : 0, 'use more primary or scholarly sources (official bodies, papers, archives)'],
    research: [20, 0.6 * (f.receipts.lookups / (f.targets.lookups + 2)) + 0.4 * (f.receipts.kinds.length / (f.targets.kinds + 1)), 'look in more places with the research tool'],
    numbers: [15, f.numbers.unknown.length || f.numbers.badDerived.length ? 0 : 0.4 + 0.6 * (f.numbers.total / 4), 'add concrete, sourced numbers and dates'],
    structure: [10, 0.4 * (headings.length / 5) + 0.3 * (questions / 2) + 0.3 * (/<(table|ul|ol)\b/i.test(f.content.replace(/<h2\b[^>]*>\s*(sources|references)[\s\S]*$/i, '')) ? 1 : 0),
      'phrase h2 headings as readers\' questions and add a list or table where it helps'],
    images: [10, f.images.length / (f.targets.imagesMin + 1) - (f.images.some((i) => i.width && i.width < 1000) ? 0.2 : 0), 'add another image that explains something, at least 1000 pixels wide'],
    readability: [10, 1 - 0.5 * f.machinePhrases - 2 * longest, 'shorten long sentences and remove machine-sounding phrases'],
  };
  const breakdown = {};
  let total = 0;
  for (const [k, [max, share]] of Object.entries(parts)) {
    const got = part(max, share);
    total += got;
    breakdown[k] = `${got}/${max}`;
  }
  const improve = Object.values(parts).filter(([, share]) => share < 0.75).sort((a, b) => a[1] - b[1]).map(([, , tip]) => tip);
  return { total, needed: LIMITS.score, breakdown, improve };
}
