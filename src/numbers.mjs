// The number check: every number and date in an article must appear on a source page the server opened (or in market
// data, or in the user's own material), or be declared as worked out from such numbers.
const BENGALI = /[০-৯]/g;
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth',
  'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALE = { hundred: 1e2, thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, mn: 1e6, bn: 1e9, tn: 1e12, lakh: 1e5, crore: 1e7 };
const NUMBER = /(?<![\p{L}\p{N}])(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)(\s?%|\s?(?:hundred|thousand|million|billion|trillion|mn|bn|tn|lakh|crore)\b)?/giu;
/** Plain whole numbers up to this one ("3 ways", "step 2") are not checked, unless they carry a % or a scale. */
const SMALL = 10;

const canon = (n) => String(Number(n.toPrecision(12)));

function wordsToDigits(s) {
  return s
    .replace(new RegExp(`\\b(${Object.keys(TENS).join('|')})(?:[- ](${WORDS.slice(1, 10).join('|')}))?\\b`, 'g'), (_, t, u) => String(TENS[t] + (u ? WORDS.indexOf(u) : 0)))
    .replace(new RegExp(`\\b(${WORDS.join('|')})\\b`, 'g'), (w) => String(WORDS.indexOf(w)))
    .replace(new RegExp(`\\b(${ORDINALS.slice(1).join('|')})\\b`, 'g'), (w) => String(ORDINALS.indexOf(w)));
}

const prepare = (text) => String(text).normalize('NFKC').toLowerCase()
  .replace(BENGALI, (d) => String(d.charCodeAt(0) - 0x09e6))
  .replace(/[\u00a0\u2009\u202f]/g, ' ');

/** Numbers in a text: [{ shown, values: canonical forms, small }]. */
export function numbersIn(text, { words = false } = {}) {
  const s = words ? wordsToDigits(prepare(text)) : prepare(text);
  const out = [];
  for (const m of s.matchAll(NUMBER)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(n)) continue;
    const unit = (m[2] || '').trim();
    const scale = SCALE[unit];
    out.push({ shown: m[0].trim(), value: canon(scale ? n * scale : n), raw: canon(n),
      small: !unit && !m[1].includes('.') && n <= SMALL });
  }
  return out;
}

/** Every number that appears in the texts, plain and scaled ("1.5 million" gives 1.5 and 1500000). */
export function numberPool(texts) {
  const pool = new Set();
  for (const t of texts) for (const n of numbersIn(t, { words: true })) { pool.add(n.value); pool.add(n.raw); }
  return pool;
}

/**
 * @param {string} text the article's visible text, without its Sources list
 * @param {{pages: string[], material?: string, derived?: Array<{value, working}>, now?: Date}} given
 * @returns {{total: number, unknown: string[], own: string[], badDerived: string[]}}
 */
export function checkNumbers(text, { pages, material = '', derived = [], now = new Date() }) {
  const pool = numberPool(pages);
  const own = numberPool([material]);
  const worked = new Set();
  const badDerived = [];
  for (const d of derived) {
    // The working must start from numbers that are on the sources (or the user's own).
    const from = numbersIn(d.working, { words: true });
    const values = numbersIn(d.value);
    const result = new Set(values.map((v) => v.value));
    const inputs = from.filter((n) => !result.has(n.value));
    if (values.length && inputs.some((n) => pool.has(n.value) || own.has(n.value))) for (const v of values) worked.add(v.value);
    else badDerived.push(d.value);
  }
  const unknown = new Map();
  const fromUser = new Map();
  let total = 0;
  for (const n of numbersIn(text)) {
    if (n.small) continue;
    total++;
    if (pool.has(n.value) || worked.has(n.value) || n.value === String(now.getUTCFullYear())) continue;
    if (own.has(n.value)) fromUser.set(n.value, n.shown);
    else unknown.set(n.value, n.shown);
  }
  return { total, unknown: [...unknown.values()], own: [...fromUser.values()], badDerived };
}

const CONSTANTS = new Set([7, 10, 12, 24, 52, 60, 100, 360, 365, 1000, 3600, 10000, 1e6, 1e9].map((n) => canon(n)));
/** Calculations whose own numbers all stand on the pages (or are plain constants such as 60 or 100). An invented one proves nothing. */
export function soundWorkings(derived, { pages, material = '' }) {
  const pool = numberPool([...pages, material]);
  return derived.filter((d) => {
    const result = new Set(numbersIn(d.value).map((v) => v.value));
    const inputs = numbersIn(d.working, { words: true }).filter((n) => !n.small && !result.has(n.value) && !CONSTANTS.has(n.value));
    return inputs.length > 0 && inputs.every((n) => pool.has(n.value));
  });
}
