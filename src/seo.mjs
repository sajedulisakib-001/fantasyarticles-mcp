// The SEO part of check_article: can people find this article, and does the search result promise what it delivers?
// It works for any subject and language: a keyword counts when its words are there, in any order and with other
// endings, so nobody has to repeat an awkward phrase.
const STOP = new Set('a an and are as at be by can do does for from how in is it its of on or our the their this to was were what when where which who why will with you your'.split(' '));
const plain = (s) => String(s ?? '').normalize('NFKD').replace(/(?<=[a-z])\p{M}+/giu, '').normalize('NFC').toLowerCase();
const wordsOf = (s) => plain(s).match(/[\p{L}\p{N}\p{M}]+/gu) || [];

/** The site's "Meta Keywords" field: the focus keyword, then the tags, separated by commas, none twice. */
export function metaKeywords(focusKeyword, tags) {
  const seen = new Set();
  let out = '';
  for (const raw of [focusKeyword, ...(tags || [])]) {
    const word = String(raw ?? '').replace(/[\s,]+/g, ' ').trim();
    if (!word || seen.has(word.toLowerCase())) continue;
    seen.add(word.toLowerCase());
    const next = out ? `${out}, ${word}` : word;
    if (next.length > 500) break;
    out = next;
  }
  return out;
}

/** The words of the keyword that carry meaning. */
export function keywordWords(keyword) {
  const all = wordsOf(keyword);
  const main = all.filter((w) => !STOP.has(w));
  return main.length ? main : all;
}

/** Same word, allowing other endings: "bank" and "banks", "bake" and "baking". */
const same = (a, b) => {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 4 || Math.abs(a.length - b.length) > 3 || /\d/.test(a + b)) return false;
  const stem = Math.max(3, Math.max(a.length, b.length) - 3);
  return a.slice(0, stem) === b.slice(0, stem);
};
const missing = (keyword, text) => { const have = wordsOf(text); return keywordWords(keyword).filter((k) => !have.some((w) => same(k, w))); };

const RANGES = { title: [30, 70], meta_title: [25, 60], meta_description: [120, 160], slug: 75 };

/** { errors, warnings, fields }: fields are what create_post saves. */
export function checkSeo({ title, content, text, seo, updating = false }) {
  const errors = [];
  const warnings = [];
  if (!seo) {
    if (!updating) errors.push('SEO: pass seo { focus_keyword, meta_title, meta_description, slug }. The focus keyword is the 2 to 5 words a reader would type to find this article.');
    return { errors, warnings, fields: {} };
  }
  const key = seo.focus_keyword.trim();
  const keys = keywordWords(key);
  if (keys.length > 6) errors.push('SEO: the focus keyword is a whole sentence. Use the 2 to 5 words a reader would type.');
  const need = (what, value) => {
    const gone = missing(key, value);
    if (gone.length) errors.push(`SEO: the ${what} does not contain the focus keyword "${key}" (missing: ${gone.join(', ')}). Write it in naturally, or choose the keyword the article is really about.`);
  };
  const size = (what, value, [min, max], list) => {
    const n = [...value.trim()].length;
    if (n < min || n > max) list.push(`SEO: the ${what} has ${n} characters; use ${min} to ${max}${n > max ? ', or search results cut it off' : ''}.`);
  };
  need('title', title);
  size('title', title, RANGES.title, warnings);
  need('meta_title', seo.meta_title);
  size('meta_title', seo.meta_title, RANGES.meta_title, errors);
  need('meta_description', seo.meta_description);
  size('meta_description', seo.meta_description, RANGES.meta_description, errors);
  if (plain(seo.meta_description) === plain(seo.meta_title)) errors.push('SEO: the meta_description only repeats the meta_title. Say what the reader will get.');

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(seo.slug) || seo.slug.length > RANGES.slug) {
    errors.push(`SEO: the slug must be lowercase Latin letters, numbers and single hyphens, at most ${RANGES.slug} characters (for example "how-sourdough-rises").`);
  } else if (/^[\x00-\x7f]*$/.test(plain(key))) need('slug', seo.slug.replaceAll('-', ' '));

  need('first 100 words of the article', wordsOf(text).slice(0, 100).join(' '));
  const h2 = [...content.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => m[1].replace(/<[^>]+>/g, ' '));
  if (!h2.some((h) => keys.some((k) => wordsOf(h).some((w) => same(k, w))))) warnings.push(`SEO: no h2 heading mentions the subject "${key}". Name it in at least one, where it reads naturally.`);

  // Repeating the phrase does not help and reads badly.
  const all = wordsOf(text);
  const phrase = wordsOf(key);
  let times = 0;
  for (let i = 0; i + phrase.length <= all.length; i++) if (phrase.every((w, j) => all[i + j] === w)) times++;
  const share = all.length ? (times * phrase.length) / all.length : 0;
  if (times > 5 && share > 0.04) errors.push(`SEO: "${key}" is repeated ${times} times, which search engines treat as spam. Use other words for most of them.`);
  if (/<h1\b/i.test(content)) errors.push('SEO: no h1 in the content; the page title is the h1.');

  return { errors, warnings, fields: { meta_title: seo.meta_title.trim(), meta_description: seo.meta_description.trim(), slug: seo.slug } };
}
