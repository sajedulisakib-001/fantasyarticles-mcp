// The review: every sentence of the finished article is compared with the source pages, by a reader who isn't told what the writer
// meant. The server picks the proof lines, checks the answers it can check, and mixes in wrong statements (traps). Whoever accepts
// a trap isn't reading: those answers are thrown away. The owner of the site doesn't have to know the subject.
import { createHash, randomInt } from 'node:crypto';
import { readerSentences } from './depth.mjs';
import { numbersIn } from './numbers.mjs';
import { sentencesOf } from './sentences.mjs';

export const PER_PAGE = 5;
export const MAX_FAILS = 6;
const key = (s) => createHash('sha256').update(s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()).digest('hex').slice(0, 20);
const wordsOf = (t) => new Set((String(t).normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) || []).map((w) => (/^[a-z]+$/.test(w) ? w.slice(0, 6) : w)));
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The statements of an article. Questions are not statements. */
export function claimsOf(html, ownSite = '') {
  const seen = new Set();
  // A sentence that only points to another post of ours (its title may hold names) needs no source; with a number it still does.
  const ownLink = ownSite ? new RegExp(`<a\\b[^>]*href="https?://(?:www\\.)?${ownSite.replace(/[.]/g, '\\.')}[^"]*"[^>]*>`, 'gi') : null;
  const linked = (ownLink ? String(html).replace(ownLink, '⟦own⟧') : String(html)).replace(/\[post \d+[:\s]*([^\]]*)\]/gi, '⟦own⟧$1');
  const marked = linked.replace(/\[source (\d+)\]/gi, ' ⟦$1⟧').replace(/([.!?।])((?:\s*⟦\d+⟧)+)/g, '$2$1');
  return readerSentences(marked).filter((s) => !/[?？]["”]?$/.test(s))
    .map((s) => { const text = s.replace(/\s*⟦\d+⟧/g, '').replaceAll('⟦own⟧', '').trim(); return { id: key(text), text, ...(s.includes('⟦own⟧') ? { own: true } : {}), cites: [...s.matchAll(/⟦(\d+)⟧/g)].map((m) => Number(m[1])) }; }).filter((c) => !seen.has(c.id) && seen.add(c.id));
}

/** Has numbers or names, so it states a fact and needs proof. */
export const isHard = (text) => numbersIn(text).some((n) => !n.small) || /(?<=[\p{Ll},;]\s)\p{Lu}\p{Ll}{2,}/u.test(text);

const tidy = (t) => String(t).replace(/(^|[\s(=≈])\.(\d)/g, '$10.$2'); // ".4927" is 0.4927
const values = (t) => numbersIn(tidy(t), { words: true }).flatMap((n) => [Number(n.value), Number(n.raw)]);
/** Is n the same as a number of the line, exactly, correctly rounded, or as a percentage? */
const fits = (n, shown, have) => {
  const digits = (String(shown).match(/\.(\d+)/)?.[1] || '').length;
  const round = (x) => Number(x.toFixed(digits));
  return have.some((q) => q === n || (!Number.isInteger(q) && (round(q) === n || (/%|percent/i.test(shown) && round(q * 100) === n))));
};
/** The numbers of a statement that are in none of the lines. */
export function missingNumbers(claim, lines) {
  const have = lines.flatMap(values);
  return numbersIn(tidy(claim)).filter((n) => !n.small && !fits(Number(n.value), claim.slice(claim.indexOf(n.shown), claim.indexOf(n.shown) + n.shown.length + 1), have) && !fits(Number(n.raw), n.shown, have)).map((n) => n.shown);
}

/** Simple sums in a statement ("364/365, about 0.9973"), worked out here: [{ url, text }] for the right ones. */
export function calculated(claim) {
  const num = '\\d[\\d,]*(?:\\.\\d+)?%?';
  const sum = new RegExp(`(${num}(?:\\s*[-−–+×*x÷/]\\s*${num})+)\\)?\\s*(?:=|≈|,?\\s*(?:which\\s+)?(?:is|equals|gives|or|makes)?\\s*(?:about|around|roughly|approximately)?)\\s*(${num})`, 'giu');
  const out = [];
  for (const [, left, right] of tidy(claim).matchAll(sum)) {
    const parts = left.replace(/,(?=\d{3})/g, '').match(/\d+(?:\.\d+)?|[-−–+×*x÷/]/giu);
    const n = parts.filter((_, i) => i % 2 === 0).map(Number);
    const op = parts.filter((_, i) => i % 2 === 1);
    for (let i = 0; i < op.length;) { // × and ÷ first
      if (/[×*x÷/]/i.test(op[i])) { n.splice(i, 2, /[÷/]/.test(op[i]) ? n[i] / n[i + 1] : n[i] * n[i + 1]); op.splice(i, 1); } else i++;
    }
    const result = op.reduce((a, o, i) => (o === '+' ? a + n[i + 1] : a - n[i + 1]), n[0]);
    const want = Number(right.replace(/[,%]/g, ''));
    const digits = (right.match(/\.(\d+)/)?.[1] || '').length;
    if ([result, result * 100].some((r, i) => Number(r.toFixed(digits)) === want && (i === 0 || right.includes('%')))) out.push({ url: 'calculated', text: `${left} = ${Number(result.toPrecision(8))}, calculated by the server` });
  }
  return out;
}

/** The lines of the source pages that fit a statement best: { url, text }. */
export function proofLines(claim, pages, { facts = [], derived = [], cites = [], max = 3 } = {}) {
  const want = wordsOf(claim);
  const nums = new Set(numbersIn(claim).flatMap((n) => [n.value, n.raw]));
  const rate = (text) => {
    const has = wordsOf(text);
    let points = 0;
    for (const w of want) if (has.has(w)) points++;
    for (const n of numbersIn(text, { words: true })) if (nums.has(n.value) || nums.has(n.raw)) points += 2;
    return points / Math.sqrt(has.size + 6);
  };
  const own = calculated(claim);
  const lines = [
    ...derived.map((d) => ({ url: 'worked out', text: `${d.value} = ${d.working}`, points: rate(`${d.value} ${d.working}`) })),
    ...facts.map((f) => ({ url: f.url, text: f.quote, points: rate(f.quote) * 1.15 + (cites.includes(f.source) ? 0.05 : 0) })),
    ...pages.flatMap((p) => (p.sentences ||= sentencesOf(p.text)).map((s) => ({ url: p.url, text: s.text, points: rate(s.text) }))),
  ].filter((l) => l.points > 0).sort((a, b) => b.points - a.points);
  // The best line first, then the ones that have the numbers still missing.
  const out = own.slice(0, max - 1);
  while (out.length < max) {
    const gone = missingNumbers(claim, out.map((o) => o.text));
    const rest = lines.filter((l) => !out.some((o) => o.text === l.text));
    if (!rest.length) break;
    const helps = gone.length ? rest.slice(0, 60).map((l) => ({ l, n: gone.length - missingNumbers(claim, [...out, l].map((o) => o.text)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.l.points - a.l.points)[0]?.l : null;
    out.push(out.length > own.length || !helps || rest[0].points > helps.points * 1.6 ? (out.length > own.length && helps) || rest[0] : helps);
  }
  // A linked source in another language shares almost no words with the statement: show its kept sentences anyway.
  const linked = facts.filter((f) => cites.includes(f.source)).map((f) => ({ url: f.url, text: f.quote, points: rate(f.quote) })).sort((a, b) => b.points - a.points);
  if (linked.length && !out.some((o) => linked.some((l) => l.text === o.text))) {
    const add = linked.slice(0, 2);
    out.splice(Math.max(own.length, max - add.length), out.length, ...add);
  }
  return out;
}

/** A wrong copy of a true statement: another number, or (without numbers) null. */
export function trapFrom(text) {
  const m = [...text.matchAll(/\b\d[\d,]*(?:\.\d+)?/g)];
  if (!m.length) return null;
  const pick = m[randomInt(m.length)];
  const n = Number(pick[0].replace(/,/g, ''));
  const year = /^(1[0-9]|20)\d\d$/.test(pick[0]);
  const decimals = pick[0].split('.')[1]?.length || 0;
  let wrong = year ? n + [-17, -9, 8, 13][randomInt(4)] : n * [1.7, 2.6, 0.4][randomInt(3)] + 11;
  // 18 x 0.4 + 11 = 18.2, rounded 18 again: a true statement would be planted as a wrong one.
  if (Math.abs(wrong - n) < 2) wrong = n + 7;
  return text.slice(0, pick.index) + (year ? String(wrong) : wrong.toFixed(decimals)) + text.slice(pick.index + pick[0].length);
}

export const newReview = () => ({ verdicts: {}, pending: null, fails: 0, traps: 0, caught: 0, read: {} });

/** Statements that still need an answer, and those without proof. */
export function reviewState(html, review) {
  const claims = claimsOf(html, review?.ownSite);
  const v = review?.verdicts || {};
  return { claims, open: claims.filter((c) => !v[c.id]), unproven: claims.filter((c) => v[c.id]?.answer === 'no') };
}

/** Prepares the next page of statements, with one trap in it. */
export function nextPage(html, review, pages, extra = {}) {
  const { claims, open } = reviewState(html, review);
  if (!open.length) return null;
  const batch = [];
  let room = 2500;
  for (const c of open.slice(0, PER_PAGE)) {
    const lines = proofLines(c.text, pages, { ...extra, cites: c.cites });
    room -= Buffer.byteLength(pageLines([{ ...c, lines }]).join(''));
    if (room < 0 && batch.length) break;
    batch.push({ ...c, lines });
  }
  // A trap: a true statement with a wrong number, or a statement next to lines that have nothing to do with it.
  const numbered = claims.filter((c) => /\d{2}/.test(c.text) && !batch.some((b) => b.id === c.id));
  const source = numbered.length ? numbered[randomInt(numbered.length)] : null;
  const wrong = source && trapFrom(source.text);
  if (wrong) batch.push({ id: `trap${randomInt(1e9)}`, trap: true, text: wrong, lines: proofLines(source.text, pages, extra) });
  else {
    const others = claims.filter((c) => !batch.some((b) => b.id === c.id));
    const far = pages.flatMap((p) => (p.sentences ||= sentencesOf(p.text)).map((s) => ({ url: p.url, text: s.text })));
    if (others.length && far.length > 20) {
      const c = others[randomInt(others.length)];
      const want = wordsOf(c.text);
      const unrelated = far.filter((l) => l.text.length > 60 && ![...wordsOf(l.text)].some((w) => want.has(w)));
      if (unrelated.length > 2) batch.push({ id: `trap${randomInt(1e9)}`, trap: true, soft: true, text: c.text, lines: [0, 1].map(() => unrelated[randomInt(unrelated.length)]) });
    }
  }
  for (let i = batch.length - 1; i > 0; i--) { const j = randomInt(i + 1); [batch[i], batch[j]] = [batch[j], batch[i]]; }
  review.pending = batch;
  return batch;
}

export const pageLines = (batch) => batch.map((b, i) => `${i + 1}. ${clip(b.text, 320)}\n${b.lines.map((l, j) => `   ${'abc'[j]}) ${clip(l.text, 170)}`).join('\n') || '   (no line found)'}`);

/**
 * Takes the answers for the pending page.
 * @param {Array<{n: number, answer: 'proved'|'explains'|'no', line?: string}>} answers
 * @returns {{ok: boolean, message: string}}
 */
export function takeAnswers(review, answers, { by } = {}) {
  const batch = review.pending;
  if (!batch) return { ok: false, message: 'There is no open page: call review_article without answers.' };
  const got = new Map(answers.map((a) => [a.n, a]));
  const missing = batch.map((_, i) => i + 1).filter((n) => !got.has(n));
  if (missing.length) return { ok: false, message: `Answer every statement of the page; missing: ${missing.join(', ')}.` };
  const results = batch.map((b, i) => {
    const a = got.get(i + 1);
    const letters = [...new Set((String(a.line || '').toLowerCase().match(/[abc]/g) || []))];
    const lines = letters.map((l) => b.lines['abc'.indexOf(l)]).filter(Boolean);
    let answer = a.answer;
    let why = '';
    if (answer === 'proved' && !lines.length) { answer = 'no'; why = 'no proof line was named'; }
    if (answer === 'proved') {
      const bad = missingNumbers(b.text, lines.map((l) => l.text));
      if (bad.length) { answer = 'no'; why = `${bad.join(', ')} is not in the named line(s)`; }
    }
    if (answer === 'explains' && (b.own ? numbersIn(b.text).some((n) => !n.small) : isHard(b.text))) { answer = 'no'; why = 'it has numbers or names, so it needs proof'; }
    return { b, said: a.answer, answer, why, lines };
  });
  review.pending = null;
  const trap = results.find((r) => r.b.trap);
  if (trap) {
    review.traps++;
    if (trap.said === 'proved' || (trap.said === 'explains' && !trap.b.soft)) {
      review.fails++;
      return { ok: false, trapped: true, message: 'THROWN AWAY: one statement of this page was wrong on purpose, and you accepted it. None of your answers count. Read each statement word for word, compare every number and name with the line, and say "no" when the line doesn\'t say it.' };
    }
    review.caught++;
  }
  for (const r of results) if (!r.b.trap) review.verdicts[r.b.id] = { ...(r.b.own ? { own: true } : {}), answer: r.answer, why: r.why, lines: r.lines.map((l) => ({ url: l.url, text: l.text })), by };
  const no = results.filter((r) => !r.b.trap && r.answer === 'no').length;
  return { ok: true, message: `Page kept: ${results.length - (trap ? 1 : 0) - no} fine, ${no} without proof.` };
}
