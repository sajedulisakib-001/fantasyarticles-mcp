// Finds the dates written on a page, to tell the agent how new its sources are.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const M = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const PATTERNS = [
  [new RegExp(`\\b${M}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'gi'), (m) => [m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]]],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${M},?\\s+(20\\d\\d)\\b`, 'gi'), (m) => [m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]]],
  [/\b(20\d\d)-(\d\d)-(\d\d)\b/g, (m) => [m[1], m[2], m[3]]],
];

/** The newest date on the page that is not in the future, as YYYY-MM-DD, or null. */
export function newestDate(text, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  let best = null;
  for (const [re, parts] of PATTERNS) {
    for (const m of String(text).matchAll(re)) {
      const [y, mo, d] = parts(m).map(Number);
      if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (iso <= today && (!best || iso > best)) best = iso;
    }
  }
  return best;
}

export const daysSince = (iso, now = new Date()) => Math.floor((now.getTime() - Date.parse(`${iso}T00:00:00Z`)) / 86400000);
