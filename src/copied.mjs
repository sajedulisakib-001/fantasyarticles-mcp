// Sentences taken word for word from a source page. A quote in quotation marks (or a blockquote) is fine; the rest must be the writer's own words.
import { pageText } from './netguard.mjs';

const WHOLE = 8; // a whole sentence of at least this many words
const RUN = 12; // or this many words in a row inside a longer one
const wordsOf = (t) => String(t).normalize('NFKC').toLowerCase().replace(/[’‘`´]/g, "'").match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}]+)*/gu) || [];
const real = (list) => list.filter((w) => /\p{L}{2,}/u.test(w)).length; // numbers and single letters of a formula are nobody's wording

/** The article's own sentences: without the Sources list, blockquotes, captions, tables and everything in quotation marks. */
function sentences(html) {
  return String(html)
    .replace(/<h2\b[^>]*>\s*(?:<[^>]+>)*\s*(?:sources|references)\b[\s\S]*?<\/h2>[\s\S]*?(?=<h2\b|$)/i, ' ')
    .replace(/<(blockquote|figure|table|pre)\b[\s\S]*?<\/\1>/gi, '\n')
    .split(/<\/?(?:p|li|ul|ol|h[1-6]|br|div)\b[^>]*>|\n/i)
    .flatMap((block) => pageText(block).replace(/“[^”]{1,600}”|"[^"]{1,600}"|«[^»]{1,600}»/g, ' … ').split(/(?<=[.!?।])\s+|…/))
    .map((s) => s.trim()).filter(Boolean);
}

/**
 * @param {string} html the article or one section
 * @param {Array<{url: string, text: string}>} pages
 * @returns {Array<{sentence: string, url: string, words: number}>}
 */
export function copiedSentences(html, pages) {
  const known = pages.map(({ url, text }) => {
    const w = wordsOf(text);
    const at = new Set();
    for (let i = 0; i + WHOLE <= w.length; i++) at.add(w.slice(i, i + WHOLE).join(' '));
    return { url, at };
  });
  const out = [];
  for (const sentence of sentences(html)) {
    const w = wordsOf(sentence);
    if (w.length < WHOLE) continue;
    let worst = null;
    for (const { url, at } of known) {
      let run = 0;
      for (let i = 0; i + WHOLE <= w.length; i++) {
        run = at.has(w.slice(i, i + WHOLE).join(' ')) ? run + 1 : 0;
        const length = run ? run + WHOLE - 1 : 0;
        const same = w.slice(i + WHOLE - length, i + WHOLE);
        if (length > (worst?.words || 0) && real(same) >= (length === w.length ? WHOLE - 1 : RUN)) worst = { sentence, url, words: length };
      }
    }
    if (worst) out.push(worst);
  }
  return out;
}

export const copiedMessage = (list) => `${list.length} sentence(s) are copied word for word from a source: ${list.slice(0, 5).map((c) => `"${c.sentence.length > 110 ? `${c.sentence.slice(0, 110)}…` : c.sentence}" (${new URL(c.url).hostname.replace(/^www\./, '')})`).join('; ')}. `
  + 'Say it in your own words, with a new sentence, not only a few changed words; or, for at most 2 sentences in the article, put it in quotation marks and name the source.';
