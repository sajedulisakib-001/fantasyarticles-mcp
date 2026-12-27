// Articles started with start_article. check_article only accepts an article_id issued here, so an agent
// can't check (or save) an article without first receiving the checklist and the rules. Each article also keeps
// its research receipts: what the agent really looked up and opened with this server's tools.
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EFFORT } from './rules.mjs';

const ARTICLE_TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_ARTICLES = 2000;
const MAX_RECEIPTS = 300;
const articles = new Map(); // shared by every MCP server in this process
const ID = /^art_[\w-]{16}$/;
let folder = null; // on the user's own computer the notebooks are also files, so a restart or another model loses nothing

/** Keep the notebooks as private files in this folder of the MCP's own. Old ones are removed after a week. */
export function keepNotebooksIn(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  folder = dir;
  for (const f of readdirSync(dir)) {
    if (!/^art_[\w-]{16}\.json$/.test(f)) continue;
    try { if (Date.now() - statSync(join(dir, f)).mtimeMs > ARTICLE_TTL) unlinkSync(join(dir, f)); } catch { /* another server removed it */ }
  }
}

/** Writes an article's notebook to its file. */
export function keep(id) {
  const a = articles.get(id);
  if (!a) return;
  a.expires = Date.now() + ARTICLE_TTL;
  if (!folder) return;
  const { pages, opened, ...rest } = a;
  const file = join(folder, `${id}.json`);
  try {
    writeFileSync(`${file}.new`, JSON.stringify({ ...rest, opened: [...opened] }), { mode: 0o600 });
    renameSync(`${file}.new`, file);
    try { chmodSync(file, 0o600); } catch { /* Windows */ }
  } catch { /* a full disk must not stop the article: it is still in memory */ }
}

function load(id) {
  if (!folder || !ID.test(id)) return null;
  try {
    const a = JSON.parse(readFileSync(join(folder, `${id}.json`), 'utf8'));
    a.opened = new Set(a.opened);
    a.pages = new Map();
    articles.set(id, a);
    return a;
  } catch { return null; }
}

/** The article worked on last on this computer: for an agent that lost the id. */
export function latestArticle() {
  if (folder) {
    const files = readdirSync(folder).filter((f) => /^art_[\w-]{16}\.json$/.test(f)).map((f) => [f, statSync(join(folder, f)).mtimeMs]).sort((a, b) => b[1] - a[1]);
    return files.map(([f]) => f.slice(0, -5)).find((id) => !getArticle(id)?.post_id) ?? null;
  }
  return null;
}

/** What this article must reach: the effort level, raised by the number of sources the user asked for. */
export function targetsFor({ effort = 'balanced', minSources = 0 } = {}) {
  const base = EFFORT[effort] || EFFORT.balanced;
  return { ...base, effort, sources: Math.max(base.sources, minSources || 0) };
}

/** The number of good sources needed now. A high number the agent or the user asked for never becomes a dead end: after a real search
 * (a quarter more pages looked at than sources wanted) 60% of it is enough, and never less than the "maximum" level. */
export function sourcesNeeded(a) {
  const want = a.targets.sources;
  const looked = (a.opened?.size || 0) + (a.tried?.length || 0);
  return want > EFFORT.maximum.sources && looked >= want * 1.25 ? Math.max(EFFORT.maximum.sources, Math.ceil(want * 0.6)) : want;
}

export function newArticleId(mode, { effort, minSources, material = '', start = {} } = {}) {
  const id = `art_${randomBytes(12).toString('base64url')}`;
  articles.set(id, { mode, targets: targetsFor({ effort, minSources }), material: String(material || '').slice(0, 25000),
    lookups: [], opened: new Set(), data: [], checks: 0, expires: Date.now() + ARTICLE_TTL,
    start, notes: { ...(start.topic ? { topic: String(start.topic).slice(0, 300) } : {}), ...(start.angle ? { angle: String(start.angle).slice(0, 500) } : {}) }, facts: [], sections: {}, images: [], review: null, pages: new Map() });
  while (articles.size > MAX_ARTICLES) articles.delete(articles.keys().next().value);
  keep(id);
  return id;
}

/** The article behind an id, or null when unknown or expired. */
export function getArticle(id) {
  const a = id ? articles.get(id) ?? load(id) : null;
  return a && a.expires > Date.now() ? a : null;
}

export const knownArticle = (id) => Boolean(getArticle(id));

const plainUrl = (url) => {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  } catch {
    return String(url);
  }
};

/** A receipt for one lookup that returned results. The same query to the same source counts once. */
export function recordLookup(id, { kind, source, query }) {
  const a = getArticle(id);
  if (!a) return;
  const q = String(query).toLowerCase().replace(/\s+/g, ' ').trim();
  if (a.lookups.length < MAX_RECEIPTS && !a.lookups.some((l) => l.source === source && l.query === q)) { a.lookups.push({ kind, source, query: q }); keep(id); }
}

/** A receipt for a source page the agent opened with read_source. */
export function recordOpened(id, ...urls) {
  const a = getArticle(id);
  if (a && a.opened.size < MAX_RECEIPTS) { for (const u of urls) if (u) a.opened.add(plainUrl(u)); keep(id); }
}

/** A page the agent tried to open, but the website refused or was down. */
export function recordTried(id, url) {
  const a = getArticle(id);
  if (a && url && !(a.tried ||= []).includes(plainUrl(url)) && a.tried.length < 200) { a.tried.push(plainUrl(url)); keep(id); }
}
export const wasTried = (a, url) => a.opened.has(plainUrl(url)) || Boolean(a.tried?.includes(plainUrl(url)));
export const wasOpened = (a, url) => a.opened.has(plainUrl(url));

/** Figures from market_data: numbers the article may use without a web page that shows them. */
export function recordData(id, text) {
  const a = getArticle(id);
  if (a && a.data.length < MAX_RECEIPTS) { a.data.push(String(text).slice(0, 20000)); keep(id); }
}

/** Counts of the receipts, for the check and for the agent. */
export function receiptsOf(a) {
  return { lookups: a.lookups.length, kinds: [...new Set(a.lookups.map((l) => l.kind))], queries: new Set(a.lookups.map((l) => l.query)).size,
    pages_opened: a.opened.size };
}

/** Reports by country that news_search found for this article. */
export function recordSweep(id, items, queries = []) {
  const a = getArticle(id);
  if (!a) return { countries: {} };
  a.sweep ||= { countries: {} };
  a.sweep.queries = [...new Set([...(a.sweep.queries || []), ...queries])].slice(0, 80);
  for (const i of items) for (const c of i.countries) {
    const l = (a.sweep.countries[c] ||= []);
    if (l.length < 5 && !l.some((x) => x.url === i.url)) l.push({ title: i.title, url: i.url, date: i.date });
  }
  keep(id);
  return a.sweep;
}
