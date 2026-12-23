// Articles started with start_article. check_article only accepts an article_id issued here, so an agent
// can't check (or save) an article without first receiving the checklist and the rules. Each article also keeps
// its research receipts: what the agent really looked up and opened with this server's tools.
import { randomBytes } from 'node:crypto';
import { EFFORT } from './rules.mjs';

const ARTICLE_TTL = 24 * 60 * 60 * 1000;
const MAX_ARTICLES = 2000;
const MAX_RECEIPTS = 300;
const articles = new Map(); // shared by every MCP server in this process

/** What this article must reach: the effort level, raised by the number of sources the user asked for. */
export function targetsFor({ effort = 'balanced', minSources = 0 } = {}) {
  const base = EFFORT[effort] || EFFORT.balanced;
  return { ...base, effort, sources: Math.max(base.sources, minSources || 0) };
}

export function newArticleId(mode, { effort, minSources, material = '' } = {}) {
  const id = `art_${randomBytes(12).toString('base64url')}`;
  articles.set(id, { mode, targets: targetsFor({ effort, minSources }), material: String(material || '').slice(0, 25000),
    lookups: [], opened: new Set(), data: [], checks: 0, expires: Date.now() + ARTICLE_TTL });
  while (articles.size > MAX_ARTICLES) articles.delete(articles.keys().next().value);
  return id;
}

/** The article behind an id, or null when unknown or expired. */
export function getArticle(id) {
  const a = id ? articles.get(id) : null;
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
  if (a.lookups.length < MAX_RECEIPTS && !a.lookups.some((l) => l.source === source && l.query === q)) a.lookups.push({ kind, source, query: q });
}

/** A receipt for a source page the agent opened with read_source. */
export function recordOpened(id, ...urls) {
  const a = getArticle(id);
  if (a && a.opened.size < MAX_RECEIPTS) for (const u of urls) if (u) a.opened.add(plainUrl(u));
}

export const wasOpened = (a, url) => a.opened.has(plainUrl(url));

/** Figures from market_data: numbers the article may use without a web page that shows them. */
export function recordData(id, text) {
  const a = getArticle(id);
  if (a && a.data.length < MAX_RECEIPTS) a.data.push(String(text).slice(0, 20000));
}

/** Counts of the receipts, for the check and for the agent. */
export function receiptsOf(a) {
  return { lookups: a.lookups.length, kinds: [...new Set(a.lookups.map((l) => l.kind))], queries: new Set(a.lookups.map((l) => l.query)).size,
    pages_opened: a.opened.size };
}
