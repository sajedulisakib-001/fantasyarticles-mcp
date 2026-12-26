// A page cut into numbered sentences. The agent names a number and the server keeps the exact words, so no model has to copy a quote.
const MIN = 40;
const MAX = 290;

/** [{ n, start, text }]: every text is an exact piece of the page, 40 to 290 characters where the page allows it. */
export function sentencesOf(page) {
  const text = String(page);
  const cuts = [...text.matchAll(/[.!?]["”’)\]]*\s+(?=["“‘([]?[\p{Lu}\p{Lo}\p{N}])|\bCopy link\s+|\n+/gu)].map((m) => m.index + m[0].length);
  const out = [];
  let start = 0;
  const add = (from, to) => {
    let a = from;
    while (to - a > MAX) {
      const space = text.lastIndexOf(' ', a + MAX);
      const end = space > a + MIN ? space : a + MAX;
      out.push({ n: out.length + 1, start: a, text: text.slice(a, end).trim() });
      a = end;
    }
    if (text.slice(a, to).trim()) out.push({ n: out.length + 1, start: a, text: text.slice(a, to).trim() });
  };
  for (const cut of [...cuts, text.length]) {
    if (cut < text.length && text.slice(start, cut).trim().length < MIN) continue;
    add(start, cut);
    start = cut;
  }
  return out;
}

const bytes = (t) => Buffer.byteLength(t); // Bangla letters take 3 bytes: apps cut answers by bytes
/** Is this a clean sentence, without pieces of the page's menu, date line or share buttons? */
export const isClean = (t) => !/\p{RI}\p{RI}/u.test(t) && /^["“‘'(\[]?[\p{Lu}\p{Lo}\p{N}]/u.test(t) && /[.!?।…]["”’)\]]*$/.test(t)
  && !/\b(?:subscribe|newsletter|min(?:ute)?s? (?:read|de lectura)|image source|getty images|advertisement|ad lite|sign in|log ?in|cookies?|story continues|facebook|whatsapp|\d+ comments?|published \d|updated \d|share this|read more|last modified|related news|also read|copy link|live tv|us edition|gift this article|add us on google)\b|\b\d+h \|/i.test(t);
const line = (s) => `[${s.n}] ${s.text}`;
/** Sentences as numbered lines, up to a size. */
export function linesFrom(list, max) {
  const lines = [];
  let size = 0;
  for (const s of list) {
    if (lines.length && size + bytes(s.text) + 8 > max) break;
    lines.push(line(s));
    size += bytes(s.text) + 8;
  }
  return lines;
}

/** The sentences that fit the search words best, in the order of the page. */
export function matching(list, find, max) {
  const wanted = find.toLowerCase().trim();
  const words = [...new Set(wanted.match(/[\p{L}\p{N}.%]{2,}/gu) || [])];
  const rated = list.map((s) => {
    const t = s.text.toLowerCase();
    return { s, points: t.includes(wanted) ? 100 : words.filter((w) => t.includes(w)).length };
  }).filter((r) => r.points >= Math.max(1, Math.ceil(words.length / 2))).sort((a, b) => b.points - a.points);
  const kept = [];
  let size = 0;
  for (const { s } of rated) {
    if (kept.length && size + bytes(s.text) + 8 > max) break;
    kept.push(s);
    size += bytes(s.text) + 8;
  }
  return kept.sort((a, b) => a.n - b.n);
}
