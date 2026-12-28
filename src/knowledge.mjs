// Keeps the agent's context small without losing a word. It combines the ideas of context-mode (big output stays out of
// the context, BM25 search, typo fixing), ctxzip (a short version with markers that lead back to every left-out part),
// LCM (nothing is thrown away, any part can be opened again) and GREPMEM (exact text search over everything kept):
//  - every answer of 1,000 bytes or more is kept word for word, compressed, cut into parts at natural breaks;
//  - a long answer comes back as its beginning plus the key sentences of the rest, each marked with its part number;
//  - search_knowledge ranks parts by BM25 (headings count double), how close the words stand and exact text, fused by
//    reciprocal rank, and reads any part back exactly;
//  - on the user's own computer the kept answers are also private files for a week, so a restart loses nothing.
// Plain JavaScript: no database, works on every system and chip.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import { ANSWER_MAX, firstWords, fitAnswer } from './small.mjs';

const PLAYBOOK_DIR = join(dirname(dirname(fileURLToPath(import.meta.url))), 'playbook');
const STOP = new Set(('a an and are as at be but by can do does for from has have how i if in into is it its of on or so that the their then '
  + 'there these this to was were what when where which who why will with you your s t').split(' '));
export const LIMITS = { memory: 48 * 1024 * 1024, disk: 96 * 1024 * 1024, days: 7 };
export const PART = { min: 300, target: 700, max: 1100, heading: 100 };
const K1 = 1.2; const B = 0.75; const RRF = 60;
export const TUNE = { cover: 3, near: 1 }; // how much having more of the asked words, close together, counts
const INDEX_FROM = 1000; // shorter answers are cheap enough to stay in the context as they are
// Only material is kept and shortened: search results, pages, lists. Rules, checks and steps (get_playbook, next_step,
// check_article, review_article…) always come back whole, because an agent that saw only part of them could miss a rule.
const MATERIAL = new Set(['research', 'read_source', 'news_search', 'find_trends', 'find_images', 'market_data', 'list_posts', 'list_tags',
  'list_categories', 'list_recent_comments', 'get_content_insights', 'list_social_images']);
// Only public material from the web is also saved on disk; the site's own data (posts, comments, statistics) stays in memory.
const PUBLIC = new Set(['research', 'read_source', 'news_search', 'find_trends', 'find_images', 'market_data']);
const FILE = /^k[0-9a-f]{8}\.z$/;
let knowledgeFolder = null;

const bytes = (t) => Buffer.byteLength(t);
const jsonBytes = (t) => bytes(JSON.stringify(t));
const cutTo = (t, n) => Buffer.from(t).subarray(0, Math.max(0, n)).toString('utf8').replace(/\uFFFD+$/, '');
const idOf = (text) => `k${createHash('sha256').update(text).digest('hex').slice(0, 8)}`;

/** A light English stemmer: the same word in another form gets the same key ("images", "imaging" → "imag"). */
export function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.endsWith('sses') || /(?:ches|shes|xes|zes)$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  let cut = false;
  if (w.length > 5 && w.endsWith('ing')) { w = w.slice(0, -3); cut = true; }
  else if (w.length > 4 && w.endsWith('ed')) { w = w.slice(0, -2); cut = true; }
  else if (w.length > 5 && w.endsWith('ly')) w = w.slice(0, -2);
  if (cut && w.length > 3 && /([^aeiouls])\1$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu;
/** Calls fn(key, position, offset) for every word that is not a stop word. */
function scan(text, fn) {
  let i = 0;
  for (const m of String(text).matchAll(WORD)) {
    let w = m[0].toLowerCase();
    if (/[^\x00-\x7f]/.test(w)) w = w.normalize('NFKD').replace(/\p{M}/gu, '');
    if (w && !STOP.has(w)) fn(stem(w), i, m.index);
    i++;
  }
}
export function words(text) { const out = []; scan(text, (w) => out.push(w)); return out; }

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = null; let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1); // two letters swapped: one typo
      cur[j] = v; best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    before = prev; prev = cur;
  }
  return prev[b.length];
}

/**
 * Cuts a text into parts at its most natural breaks: a heading, then a blank line, a line end, a sentence end; in JSON
 * the comma between the items of the outermost list. The parts follow each other exactly: joined, they are the text.
 */
export function partsOf(text) {
  const n = text.length;
  const cost = new Map();
  const add = (p, c) => { if (p > 0 && p < n && !(cost.get(p) <= c)) cost.set(p, c); };
  if (/^\s*[[{]/.test(text)) {
    let depth = 0; let str = false;
    for (let i = 0; i < n; i++) {
      const ch = text.charCodeAt(i);
      if (str) { if (ch === 92) i++; else if (ch === 34) str = false; continue; }
      if (ch === 34) str = true;
      else if (ch === 123 || ch === 91) depth++;
      else if (ch === 125 || ch === 93) depth--;
      else if (ch === 44) add(i + 1, Math.min(9, Math.max(1, depth)));
    }
    for (const m of text.matchAll(/[.!?](?=\s)/g)) add(m.index + 1, 12);
  } else {
    for (const m of text.matchAll(/\n(?=#{1,6}\s)/g)) add(m.index + 1, 0);
    for (const m of text.matchAll(/\n[ \t]*\n/g)) add(m.index + m[0].length, 1);
    for (const m of text.matchAll(/\n/g)) add(m.index + 1, 2);
    for (const m of text.matchAll(/[.!?]["')\]]?(?=\s)/g)) add(m.index + m[0].length, 3);
  }
  for (const m of text.matchAll(/\s+/g)) add(m.index + m[0].length, 15);
  const P = [...cost.keys()].sort((a, b) => a - b);
  const out = []; let pos = 0; let j = 0;
  while (pos < n) {
    const rest = n - pos;
    while (j < P.length && P[j] <= pos) j++;
    let cut = -1; let key = Infinity;
    for (let k = j; k < P.length && P[k] - pos <= PART.max; k++) {
      const len = P[k] - pos; const c = cost.get(P[k]);
      if (rest <= PART.max && c !== 0) continue; // the rest fits: only a new section starts a new part
      if (len < (c === 0 ? PART.heading : PART.min) || n - P[k] < (c === 0 ? 1 : PART.heading)) continue;
      const kk = c === 0 ? len - 1e6 : c * 4000 + Math.abs(len - PART.target); // the first heading, else the cheapest break
      if (kk < key) { key = kk; cut = P[k]; }
    }
    if (cut < 0) {
      if (rest <= PART.max) { out.push([pos, n]); break; }
      cut = pos + PART.target;
      if ((text.charCodeAt(cut) & 0xfc00) === 0xdc00) cut++; // never between the two halves of one character
    }
    out.push([pos, cut]); pos = cut;
  }
  return out.length ? out : [[0, 0]];
}

/** The heading path of each part ("Images › The featured image"), or the title of the first item in a JSON part. */
function titlesOf(text, parts) {
  if (/^\s*[[{]/.test(text)) {
    return parts.map(([s, e]) => ((text.slice(s, e).match(/"(?:title|name|heading|section|query|label)"\s*:\s*"((?:[^"\\]|\\.){1,90})/) || [])[1] || '').replace(/\\(.)/g, '$1'));
  }
  const heads = [...text.matchAll(/^(#{1,6})\s+(.+)$/gm)].map((m) => ({ at: m.index, level: m[1].length, text: m[2].replace(/[*_`#]/g, '').trim().slice(0, 60) }));
  const stack = []; let h = 0;
  return parts.map(([s]) => {
    while (h < heads.length && heads[h].at <= s) {
      const x = heads[h++];
      while (stack.length && stack.at(-1).level >= x.level) stack.pop();
      stack.push(x);
    }
    return stack.map((x) => x.text).join(' › ').slice(-100);
  });
}

function minSpan(hits, need) {
  if (need < 2) return 0;
  const cnt = new Map(); let have = 0; let l = 0; let best = Infinity;
  for (let r = 0; r < hits.length; r++) {
    const o = hits[r].o; cnt.set(o, (cnt.get(o) || 0) + 1); if (cnt.get(o) === 1) have++;
    while (have === need) {
      best = Math.min(best, hits[r].i - hits[l].i);
      const u = hits[l].o; cnt.set(u, cnt.get(u) - 1); if (!cnt.get(u)) have--; l++;
    }
  }
  return best;
}

const TITLE = /"(?:title|name|heading|section|query|label)"\s*:\s*"((?:[^"\\]|\\.){1,90})/g;
/** In JSON: the title of the item a place in the text belongs to. */
const titleBefore = (text, at) => { let t = ''; for (const m of text.matchAll(TITLE)) { if (m.index > at) break; t = m[1]; } return t.replace(/\\(.)/g, '$1'); };

/** The window of a part where the asked words stand thickest (the whole part when it is short), and where it is. */
function windowOf(text, q, idf, size, whole = 0) {
  const hits = []; scan(text, (t, i, at) => { const x = q.get(t); if (x) hits.push({ at, o: x.o, w: idf(t) * x.w }); });
  if (!hits.length) return { text: text.length <= whole ? text : `${text.slice(0, size)}…`, at: 0 };
  let best = -1; let from = hits[0].at;
  for (let l = 0; l < hits.length; l++) {
    const seen = new Set(); let sc = 0;
    for (let r = l; r < hits.length && hits[r].at - hits[l].at < size - 200; r++) { sc += seen.has(hits[r].o) ? hits[r].w * 0.1 : hits[r].w; seen.add(hits[r].o); }
    if (sc > best) { best = sc; from = hits[l].at; }
  }
  if (text.length <= whole) return { text, at: from };
  let a = Math.max(0, from - 150); let e = Math.min(text.length, a + size);
  if (a > 0) { const sp = text.indexOf(' ', a); if (sp >= 0 && sp - a < 40) a = sp + 1; }
  if (e < text.length) { const sp = text.lastIndexOf(' ', e); if (sp > a && e - sp < 40) e = sp; }
  return { text: `${a > 0 ? '…' : ''}${text.slice(a, e)}${e < text.length ? '…' : ''}`, at: from };
}

export function createKnowledge({ folder = null, memory = LIMITS.memory, disk = LIMITS.disk } = {}) {
  const sources = new Map(); // id -> { id, label, hash, size, z, pinned, used, first, count }
  const post = new Map(); const df = new Map(); // word -> [part * 256 + count], word -> parts that have it
  const pSrc = []; const pStart = []; const pEnd = []; const pLen = []; const pTitle = [];
  const cache = new Map(); let cached = 0; // opened texts, the most recent last
  let live = 0; let lenSum = 0; let total = 0; let dead = 0; let loaded = !folder;
  let onDisk = []; let diskSize = 0;
  const state = { playbook: false };

  const idfOf = (t) => { const N = Math.max(1, live); const n = df.get(t) || 1; return Math.log(1 + (N - n + 0.5) / (n + 0.5)); };
  const peek = (s) => cache.get(s.id) ?? inflateRawSync(s.z).toString('utf8');
  function textOf(s) {
    let t = cache.get(s.id);
    if (t !== undefined) { cache.delete(s.id); cache.set(s.id, t); return t; }
    t = inflateRawSync(s.z).toString('utf8');
    cache.set(s.id, t); cached += t.length;
    for (const [k, v] of cache) { if (cached <= 12e6 || k === s.id) break; cache.delete(k); cached -= v.length; }
    return t;
  }
  const partText = (p) => textOf(sources.get(pSrc[p])).slice(pStart[p], pEnd[p]);
  function partAt(s, at) {
    let lo = s.first; let hi = s.first + s.count - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pStart[mid] <= at) lo = mid; else hi = mid - 1; }
    return lo;
  }

  function index(s, text) {
    const parts = partsOf(text); const titles = titlesOf(text, parts);
    s.first = pSrc.length; s.count = parts.length;
    parts.forEach(([a, e], i) => {
      const p = pSrc.length; const tf = new Map(); let len = 0;
      scan(text.slice(a, e), (w) => { tf.set(w, (tf.get(w) || 0) + 1); len++; });
      scan(titles[i], (w) => { tf.set(w, (tf.get(w) || 0) + 2); len += 2; }); // a heading counts double
      pSrc.push(s.id); pStart.push(a); pEnd.push(e); pLen.push(len); pTitle.push(titles[i]);
      for (const [w, f] of tf) {
        let l = post.get(w); if (!l) post.set(w, l = []);
        l.push(p * 256 + Math.min(f, 255)); df.set(w, (df.get(w) || 0) + 1);
      }
      live++; lenSum += len;
    });
  }

  function drop(id) {
    const s = sources.get(id); if (!s) return;
    const text = textOf(s);
    for (let p = s.first; p < s.first + s.count; p++) {
      const seen = new Set(); scan(text.slice(pStart[p], pEnd[p]), (w) => seen.add(w)); scan(pTitle[p], (w) => seen.add(w));
      for (const w of seen) { const n = (df.get(w) || 1) - 1; if (n > 0) df.set(w, n); else { df.delete(w); post.delete(w); } }
      pSrc[p] = null; live--; lenSum -= pLen[p]; dead++;
    }
    sources.delete(id); total -= s.size;
    if (cache.has(id)) { cached -= cache.get(id).length; cache.delete(id); }
    if (dead > 20000 && dead > live) { // forget the parts of dropped texts in the word lists
      for (const [w, l] of post) { const k = l.filter((e) => pSrc[Math.floor(e / 256)]); if (k.length) post.set(w, k); else post.delete(w); }
      dead = 0;
    }
  }

  function persist(s) {
    try {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const f = join(folder, `${s.id}.z`); const tmp = `${f}.${process.pid}.tmp`;
      writeFileSync(tmp, Buffer.concat([Buffer.from(`${JSON.stringify({ label: s.label })}\n`), s.z]), { mode: 0o600 });
      renameSync(tmp, f);
      onDisk = onDisk.filter((x) => x.id !== s.id); onDisk.push({ id: s.id, size: s.z.length }); diskSize = onDisk.reduce((t, x) => t + x.size, 0);
      while (diskSize > disk && onDisk.length > 1) { const x = onDisk.shift(); diskSize -= x.size; try { unlinkSync(join(folder, `${x.id}.z`)); } catch { /* gone */ } }
    } catch { /* keeping a copy on disk is a bonus: the answer is still kept in memory */ }
  }

  /** Reads the kept answers of the last week back from this computer, newest first, as many as memory takes. */
  function load() {
    if (loaded) return;
    loaded = true;
    let files;
    try {
      files = readdirSync(folder).filter((f) => FILE.test(f)).map((f) => { const st = statSync(join(folder, f)); return { f, id: f.slice(0, -2), size: st.size, time: st.mtimeMs }; });
    } catch { return; }
    const old = Date.now() - LIMITS.days * 864e5;
    for (const x of files) if (x.time < old) { try { unlinkSync(join(folder, x.f)); } catch { /* gone */ } }
    const keep = files.filter((x) => x.time >= old).sort((a, b) => b.time - a.time);
    onDisk = keep.map((x) => ({ id: x.id, size: x.size })).reverse(); diskSize = onDisk.reduce((t, x) => t + x.size, 0);
    let room = memory;
    for (const x of keep) {
      if (room <= 0) break;
      try {
        const buf = readFileSync(join(folder, x.f)); const nl = buf.indexOf(10);
        const head = JSON.parse(buf.subarray(0, nl).toString('utf8'));
        const text = inflateRawSync(buf.subarray(nl + 1), { maxOutputLength: memory }).toString('utf8');
        if (idOf(text) !== x.id) throw new Error('changed');
        add(String(head.label || ''), text, { save: false, used: x.time });
        room -= text.length;
      } catch { try { unlinkSync(join(folder, x.f)); } catch { /* gone */ } }
    }
  }

  /** Keeps a text word for word; returns its id. The same text always gets the same id and is kept once. */
  function add(label, text, { id, pinned = false, save = true, used = Date.now() } = {}) {
    load();
    text = String(text);
    const hash = idOf(text);
    id ??= hash;
    const old = sources.get(id);
    if (old && old.hash === hash && old.size === text.length) { old.used = used; return id; }
    if (old) drop(id);
    const s = { id, label: String(label).slice(0, 80), hash, size: text.length, z: deflateRawSync(text), pinned, used, json: /^\s*[[{]/.test(text) };
    sources.set(id, s); total += s.size;
    index(s, text);
    cache.set(id, text); cached += text.length;
    if (save && !pinned && folder && FILE.test(`${id}.z`)) persist(s);
    if (total > memory) {
      for (const x of [...sources.values()].filter((y) => !y.pinned && y.id !== id).sort((a, b) => a.used - b.used)) { if (total <= memory) break; drop(x.id); }
    }
    return id;
  }

  /**
   * The best parts for a question. Two rankings are fused by reciprocal rank: BM25 over word stems (reranked by how many
   * of the asked words a part has and how close they stand) and exact text ("quoted words", numbers and codes).
   */
  function search(query, { source, limit = 4, maxBytes = 3000 } = {}) {
    load();
    query = String(query);
    const phrases = [...query.matchAll(/"([^"]{2,120})"/g)].map((m) => m[1].toLowerCase());
    const origin = []; const said = [];
    scan(query, (w, i, at) => { if (!origin.includes(w)) { origin.push(w); said.push(query.slice(at).match(/^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/u)[0]); } });
    const q = new Map(); const corrected = []; let tries = 0;
    origin.forEach((t, o) => {
      if (df.get(t)) { q.set(t, { o, w: 1 }); return; }
      if (t.length < 3 || ++tries > 6) return;
      let best = null; let bestD = t.length >= 8 ? 2 : 1; const pre = [];
      for (const [v, n] of df) {
        if (t.length >= 4 && v.length > t.length && v.startsWith(t)) pre.push([v, n]);
        if (Math.abs(v.length - t.length) > bestD) continue;
        const d = editDistance(t, v, bestD);
        if (d <= bestD && (!best || d < bestD || n > df.get(best))) { best = v; bestD = d; }
      }
      if (best) { q.set(best, { o, w: 0.9 }); corrected.push(`${t} → ${best}`); }
      else if (pre.length) { pre.sort((a, b) => b[1] - a[1]).slice(0, 3).forEach(([v]) => q.set(v, { o, w: 0.75 })); corrected.push(`${t} → ${pre[0][0]}…`); }
    });
    const avg = lenSum / Math.max(1, live) || 1;
    const acc = new Map();
    for (const [t, { w }] of q) {
      const list = post.get(t); if (!list) continue;
      const idf = idfOf(t);
      for (const e of list) {
        const p = Math.floor(e / 256); const sid = pSrc[p];
        if (!sid || (source && sid !== source)) continue;
        const f = e % 256;
        acc.set(p, (acc.get(p) || 0) + w * idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * pLen[p] / avg)));
      }
    }
    const Q = new Set([...q.values()].map((x) => x.o)).size || 1;
    const whole = query.toLowerCase().replace(/"/g, '').replace(/\s+/g, ' ').trim();
    const ranked = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([p, s]) => {
      const text = partText(p); const low = text.toLowerCase();
      const hits = []; scan(text, (t, i) => { const x = q.get(t); if (x) hits.push({ i, o: x.o }); });
      const m = new Set(hits.map((h) => h.o)).size;
      const span = minSpan(hits, m);
      let boost = (1 + TUNE.cover * (m / Q) ** 2) * (m > 1 ? 1 + TUNE.near * (m - 1) / Math.max(m - 1, span) : 1);
      if (whole.length > 6 && whole.includes(' ') && low.includes(whole)) boost *= 1.5;
      if (phrases.length) boost *= phrases.every((x) => low.includes(x)) ? 1.4 : 0.4;
      return { p, s: s * boost };
    }).sort((a, b) => b.s - a.s);
    // Exact text: what the user quoted, words with digits ("IFT-5", "3,900"), or the whole question when no word matched.
    const needles = phrases.length ? phrases
      : [...query.toLowerCase().matchAll(/[^\s"]*\d[^\s"]*/g)].map((m) => m[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter((x) => x.length >= 2);
    if (!ranked.length && whole.length >= 3) needles.push(whole);
    let order = ranked.map((r) => r.p);
    if (needles.length) {
      const count = new Map();
      for (const s of sources.values()) {
        if (source && s.id !== source) continue;
        const low = peek(s).toLowerCase();
        for (const nd of needles) {
          let at = low.indexOf(nd); let k = 0;
          while (at >= 0 && k++ < 50) { const p = partAt(s, at); count.set(p, (count.get(p) || 0) + 1); at = low.indexOf(nd, at + nd.length); }
        }
      }
      if (count.size) {
        const fused = new Map();
        order.forEach((p, i) => fused.set(p, 1 / (RRF + i + 1)));
        [...count].sort((a, b) => b[1] - a[1]).slice(0, 80).forEach(([p], i) => fused.set(p, (fused.get(p) || 0) + 1 / (RRF + i + 1)));
        order = [...fused].sort((a, b) => b[1] - a[1]).map(([p]) => p);
      }
    }
    const top = new Set(order.slice(0, limit * 2));
    const results = []; const per = new Map(); const taken = new Set(); let used = 40;
    for (const p of order) {
      if (results.length >= limit) break;
      if (taken.has(p)) continue;
      const s = sources.get(pSrc[p]);
      if (!source && (per.get(s.id) || 0) >= 3) continue;
      const last = top.has(p + 1) && pSrc[p + 1] === s.id && !taken.has(p + 1) ? p + 1 : p; // a match that goes on in the next part
      taken.add(p); taken.add(last);
      const text = textOf(s).slice(pStart[p], pEnd[last]);
      const win = windowOf(text, q, idfOf, 1000, 1150);
      const section = (s.json && titleBefore(text, win.at)) || pTitle[p];
      const r = { ref: `${s.id}#${p - s.first}${last > p ? `-${last - s.first}` : ''}`, from: s.label, ...(section ? { section } : {}), text: win.text };
      let b = jsonBytes(r);
      if (used + b > maxBytes) {
        if (results.length) break;
        while (b > maxBytes - used && r.text.length > 200) { r.text = `${r.text.slice(0, Math.floor(r.text.length * 0.8))}…`; b = jsonBytes(r); }
      }
      results.push(r); used += b; per.set(s.id, (per.get(s.id) || 0) + 1);
    }
    const more = order.length - taken.size;
    const known = new Set([...q.values()].map((x) => x.o));
    const missing = said.filter((_, o) => !known.has(o)); // words that are in nothing kept: never guess what they would say
    return { results, ...(corrected.length ? { corrected } : {}), ...(missing.length ? { not_found: `Nothing kept has these words: ${missing.join(', ')}` } : {}), ...(results.length && more > 0 ? { more: `${more} more parts match: ask a narrower question, or read on with a ref` } : {}) };
  }

  /** Reads a source, a part ("k…#3") or parts ("k…#3-5") word for word, as much as fits, with the ref to read on. */
  function read(ref, { maxBytes = 3500 } = {}) {
    load();
    const m = String(ref).trim().match(/^(.+?)(?:#(\d+)(?:-(\d+))?)?$/);
    const s = m && sources.get(m[1]);
    if (!s) return null;
    const text = textOf(s);
    const from = Math.min(Number(m[2] || 0), s.count - 1);
    const want = m[3] !== undefined ? Math.min(Math.max(Number(m[3]), from), s.count - 1) : s.count - 1;
    let last = from; let used = 300;
    while (last <= want) {
      const b = jsonBytes(text.slice(pStart[s.first + last], pEnd[s.first + last]));
      if (last > from && used + b > maxBytes) break;
      used += b; last++;
    }
    let piece = text.slice(pStart[s.first + from], pEnd[s.first + last - 1]);
    const cut = jsonBytes(piece) > maxBytes - 300;
    if (cut) piece = cutTo(piece, maxBytes - 300 - (jsonBytes(piece) - bytes(piece)));
    return { ref: `${s.id}#${from}${last - 1 > from ? `-${last - 1}` : ''}`, from: s.label, ...(pTitle[s.first + from] ? { section: pTitle[s.first + from] } : {}),
      parts: `${from}${last - 1 > from ? `-${last - 1}` : ''} of 0-${s.count - 1}`, text: piece,
      ...(cut ? { note: 'This part has more characters than one answer holds: the end of it was left out.' } : {}),
      ...(last < s.count ? { next: `${s.id}#${last}` } : { end: true }) };
  }

  /**
   * A short version of a long kept text: its beginning, then the key sentences of the rest, picked for how much of what
   * the text is about they carry (TF-IDF centre) and how little they repeat each other (maximal marginal relevance),
   * each marked with its part number so the agent can read it whole.
   */
  function brief(id, about = '', max = ANSWER_MAX) {
    const s = sources.get(id); const text = textOf(s);
    const pointer = `Kept word for word as "${id}" (${s.count} parts, ${Math.max(1, Math.round(s.size / 1024))} KB): search_knowledge with a question, or ref "${id}#n" to read part n exactly.`;
    let room = max - bytes(pointer) - 90;
    let head = cutTo(text, Math.floor(room * 0.45));
    const stop = Math.max(head.lastIndexOf('\n\n'), head.lastIndexOf('. ') + 1, head.lastIndexOf('\n'));
    if (stop > head.length / 2) head = head.slice(0, stop);
    room -= bytes(head);
    const tfd = new Map(); scan(text, (w) => tfd.set(w, (tfd.get(w) || 0) + 1));
    const aboutWords = new Set(words(about));
    const weight = (w) => (1 + Math.log(tfd.get(w) || 1)) * idfOf(w) * (aboutWords.has(w) ? 2 : 1);
    const cands = [];
    for (let p = s.first; p < s.first + s.count; p++) {
      if (pEnd[p] <= head.length) continue;
      const body = text.slice(Math.max(pStart[p], head.length), pEnd[p]);
      for (let line of body.split(/\n+|(?<=[.!?])\s+/)) {
        line = line.trim();
        if (line.length < 25 || !/\p{L}{3}/u.test(line) || /^[|\-\s:]+$/.test(line)) continue;
        if (line.length > 280) line = `${line.slice(0, line.lastIndexOf(' ', 260) > 150 ? line.lastIndexOf(' ', 260) : 260)}…`;
        const terms = new Set(words(line)); if (!terms.size) continue;
        let score = 0; for (const t of terms) score += weight(t);
        score /= Math.sqrt(terms.size + 4);
        if (/^#{1,6}\s/.test(line)) score *= 1.3;
        cands.push({ p, n: p - s.first, k: cands.length, line, terms, score, b: bytes(line) });
      }
    }
    const top = Math.max(1e-9, ...cands.map((x) => x.score));
    const picked = []; const per = new Map();
    for (;;) {
      let best = null; let bestV = -Infinity; let bestCost = 0;
      for (const x of cands) {
        if (x.used || (per.get(x.p) || 0) >= 2) continue;
        const cost = x.b + (per.get(x.p) ? 1 : `\n[#${x.n}] `.length);
        if (cost > room) continue;
        let sim = 0;
        for (const y of picked) { let both = 0; for (const t of x.terms) if (y.terms.has(t)) both++; sim = Math.max(sim, both / (x.terms.size + y.terms.size - both)); }
        const v = 0.7 * (x.score / top) - 0.3 * sim;
        if (v > bestV) { bestV = v; best = x; bestCost = cost; }
      }
      if (!best) break;
      best.used = true; picked.push(best); per.set(best.p, (per.get(best.p) || 0) + 1); room -= bestCost;
    }
    picked.sort((a, b) => a.k - b.k);
    const lines = []; let lastP = -1;
    for (const x of picked) { if (x.p === lastP) lines[lines.length - 1] += ` ${x.line}`; else lines.push(`[#${x.n}] ${x.line}`); lastP = x.p; }
    return `${head.trim()}${lines.length ? `\n\n[…] Key points of the rest, with their part numbers:\n${lines.join('\n')}` : ''}\n${pointer}`;
  }

  const info = (id) => { const s = sources.get(id); return s && { count: s.count, size: s.size }; };
  const list = () => [...sources.values()].filter((s) => !s.pinned).sort((a, b) => a.used - b.used).slice(-10).map((s) => ({ source: s.id, from: s.label, parts: s.count }));
  const stats = () => ({ sources: sources.size, parts: live, words: df.size, kept_chars: total, on_disk_bytes: diskSize });
  return { add, search, read, brief, info, list, stats, has: (id) => { load(); return sources.has(id); }, state };
}

/** On the user's own computer: keep the long answers as private files in this folder of the MCP's own, for a week. */
export function keepKnowledgeIn(dir) { knowledgeFolder = dir; }

/** Indexes this server's own guide once, so its rules can be found without reading whole parts. */
async function indexPlaybook(kb) {
  if (kb.state.playbook) return;
  kb.state.playbook = true;
  const files = (await readdir(PLAYBOOK_DIR).catch(() => [])).filter((f) => f.endsWith('.md'));
  for (const f of files) kb.add(`guide ${f.replace(/\.md$/, '')}`, await readFile(join(PLAYBOOK_DIR, f), 'utf8'), { id: `playbook:${f.replace(/\.md$/, '')}`, pinned: true });
}

/** A long JSON answer: the fields that fit (the longest lists trimmed) plus where the whole answer is kept. */
function briefJson(text, id, kb, max) {
  try {
    const d = JSON.parse(text);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const { count, size } = kb.info(id);
    const kept = `Shortened. Kept word for word as "${id}" (${count} parts, ${Math.max(1, Math.round(size / 1024))} KB): search_knowledge with a question, or ref "${id}#n" to read part n exactly.`;
    const fitted = JSON.parse(fitAnswer(text, max - bytes(kept) - 40));
    delete fitted.shortened;
    return JSON.stringify({ ...fitted, kept });
  } catch { return null; }
}

/**
 * Wraps the server's tools: every material answer (search results, pages, lists) of 1,000 bytes or more is kept, a long one
 * comes back short with part markers,
 * and long tool and input descriptions are cut, their full text kept to be read. Adds the tool search_knowledge.
 */
export function useKnowledge(server, { max = ANSWER_MAX, describeMax = 500, paramMax = 160, keepAnswers = true, folder, note = true } = {}) {
  // A remote server lives for one request only: a kept answer could not be found again, so answers stay as they are there.
  const kb = createKnowledge({ folder: keepAnswers ? (folder ?? knowledgeFolder) : null });
  const register = server.registerTool.bind(server);
  server.registerTool = (name, config, handler) => {
    let description = config.description || '';
    let inputSchema = config.inputSchema;
    if (name !== 'search_knowledge') {
      const long = [];
      if (inputSchema && typeof inputSchema === 'object') {
        inputSchema = Object.fromEntries(Object.entries(inputSchema).map(([k, s]) => {
          const d = s?.description;
          if (!d || d.length <= paramMax || typeof s.describe !== 'function') return [k, s];
          long.push(`- ${k}: ${d}`);
          return [k, s.describe(firstWords(d, paramMax - 10))];
        }));
      }
      if (description.length > describeMax || long.length) {
        kb.add(`tool ${name}`, `# ${name}\n${description}${long.length ? `\n\n## Inputs\n${long.join('\n')}` : ''}`, { id: `tool:${name}`, pinned: true });
        if (note) description = `${description.length > describeMax ? firstWords(description, describeMax - 50) : description} More: search_knowledge ref "tool:${name}".`;
      }
    }
    const kept = async (...args) => {
      const r = await handler(...args);
      if (!keepAnswers || !r || r.isError || !Array.isArray(r.content) || !MATERIAL.has(name)) return r;
      const a = args[0] && typeof args[0] === 'object' ? args[0] : {};
      const about = [a.part, a.query, a.url, a.topic, a.title].filter((x) => typeof x === 'string' && x).join(' ').slice(0, 80);
      return { ...r, content: r.content.map((c) => {
        if (c.type !== 'text' || bytes(c.text) < INDEX_FROM) return c;
        const id = kb.add(`${name}${about ? ` (${about})` : ''}`, c.text, { save: PUBLIC.has(name) });
        if (bytes(c.text) <= max) return c;
        return { ...c, text: briefJson(c.text, id, kb, max) ?? kb.brief(id, about, max) };
      }) };
    };
    return register(name, { ...config, description, ...(inputSchema ? { inputSchema } : {}) }, kept);
  };
  server.registerTool('search_knowledge', {
    description: 'Finds or reads word for word what this server keeps: long answers marked "kept", the guide, full tool notes. '
      + 'Ask a question ("quoted" words match exactly, typos are fixed) or pass a ref to read that part on.',
    inputSchema: {
      query: z.string().max(300).optional().describe('What you want to know'),
      ref: z.string().max(80).optional().describe('What to read, e.g. "k1a2b3c4d#3" or "tool:research"'),
      source: z.string().max(80).optional().describe('Search only this source'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ query, ref, source }) => {
    await indexPlaybook(kb);
    let reply;
    if (ref) reply = kb.read(ref, { maxBytes: max - 200 }) ?? { next_step: `Nothing is kept as "${ref}". Ask a question instead, or use one of these sources.`, sources: kb.list() };
    else if (query) {
      const found = kb.search(query, { source, limit: 4, maxBytes: max - 300 });
      reply = found.results.length ? found
        : { ...found, next_step: source ? `Nothing in "${source}" matches: try other words or leave out source.` : 'Nothing matches: try other words.', sources: kb.list() };
    } else reply = { next_step: 'Give a query (what you want to know) or a ref (what to read).', sources: kb.list() };
    return { content: [{ type: 'text', text: JSON.stringify(reply) }] };
  });
  return kb;
}
