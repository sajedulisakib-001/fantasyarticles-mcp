// Is the article long and clear enough for a reader who knows nothing about the subject? Padding doesn't count: repeats are refused.
import { pageText } from './netguard.mjs';

const LONG = ['explainer', 'history', 'biography', 'guide'];
const SHORT = ['news', 'fact_check'];
export const minWords = (type, { wide = false } = {}) => (wide || LONG.includes(type) ? 1500 : SHORT.includes(type) ? 600 : 1000);
export const minSection = (type) => (SHORT.includes(type) ? 80 : 150);
const EXAMPLE = /\b(?:for example|for instance|imagine|suppose|think of|picture (?:a|an|the|your)|say you|as if|it is like|it's like|works like|just like)\b|যেমন|ধরুন|ধরা যাক|উদাহরণ|কল্পনা করুন|মনে করুন/gi;
const KNOWN_SCRIPT = /[a-z\u0980-\u09ff]/i;

const tokens = (t) => String(t).normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
const content = (t) => new Set(tokens(t).filter((w) => w.length > 3));
export const countWords = (html) => { const t = pageText(String(html)); return t ? t.split(' ').length : 0; };

/** The sentences a reader sees, without the Sources list, pictures, tables and headings. */
export function readerSentences(html) {
  return String(html)
    .replace(/<h2\b[^>]*>\s*(?:<[^>]+>)*\s*(?:sources|references)\b[\s\S]*?<\/h2>[\s\S]*?(?=<h2\b|$)/i, ' ')
    .replace(/<(figure|table|pre|h[1-6])\b[\s\S]*?<\/\1>/gi, '\n')
    .replace(/\[(?:source|image) \d+\]/gi, ' ').replace(/\[post \d+[:\s]*([^\]]*)\]/gi, (all, label) => label.trim() || 'our other article')
    .replace(/\(\s*<a\b[^>]*>[^<]*<\/a>\s*\)/gi, ' ')
    .split(/<\/?(?:p|li|ul|ol|br|div|blockquote)\b[^>]*>|\n/i)
    .flatMap((b) => pageText(b).split(/(?<=[.!?।]["”’)]?)\s+(?=["“‘(]?[\p{Lu}\p{Lo}\p{N}])/u))
    .map((s) => s.replace(/\s+([.,;:!?])/g, '$1').trim()).filter((s) => tokens(s).length >= 4);
}

/** Pairs of sentences that say the same thing again. */
export function repeats(html) {
  const list = readerSentences(html).map((s) => ({ s, w: content(s) })).filter((x) => x.w.size >= 5);
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const both = [...list[i].w].filter((w) => list[j].w.has(w)).length;
    if (both / (list[i].w.size + list[j].w.size - both) >= 0.75) { out.push([list[i].s, list[j].s]); break; }
  }
  return out;
}

/** Terms whose first use in the text isn't explained right there. */
export function unexplained(html, terms = []) {
  const text = pageText(String(html).replace(/<(figure|table|h[1-6])\b[\s\S]*?<\/\1>/gi, ' ')).toLowerCase();
  return terms.filter(({ term, meaning }) => {
    const at = text.indexOf(term.toLowerCase());
    if (at < 0) return true;
    const near = content(text.slice(Math.max(0, at - 250), at + term.length + 350));
    const means = [...content(meaning)].filter((w) => !content(term).has(w));
    return means.length > 0 && means.filter((w) => near.has(w)).length < Math.ceil(means.length * 0.4);
  }).map((t) => t.term);
}

/** What is still missing for a beginner, as short sentences. */
export function depthNeeds(html, { type, terms, wide } = {}) {
  const need = [];
  const words = countWords(String(html).replace(/<h2\b[^>]*>\s*sources[\s\S]*$/i, ''));
  if (words < minWords(type, { wide })) need.push(`${minWords(type, { wide }) - words} more words (this article needs ${minWords(type, { wide })}): explain more, with reasons and examples, never filler`);
  if (['explainer', 'guide'].includes(type) && KNOWN_SCRIPT.test(pageText(String(html)))) {
    const n = (pageText(String(html)).match(EXAMPLE) || []).length;
    if (n < 2) need.push(`${2 - n} more everyday example(s) ("for example", "imagine", "think of …")`);
  }
  if (terms) {
    const bad = unexplained(html, terms);
    if (bad.length) need.push(`an explanation where these words are first used: ${bad.join(', ')}`);
  }
  const twice = repeats(html);
  if (twice.length) need.push(`no repeats: these say the same twice: ${twice.slice(0, 2).map(([a, b]) => `"${a.slice(0, 70)}…" / "${b.slice(0, 70)}…"`).join('; ')}`);
  return need;
}
