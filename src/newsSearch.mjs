// News without an account or key: the public feeds of news organisations, and news sites whose own search programs may use.
// It is only a net for recent reports. The agent's own web search covers the rest of the internet, and always comes first.
import { countriesIn, REGIONS } from './countries.mjs';

const UA = 'FantasyArticles-MCP research';
const FEEDS = ['https://feeds.bbci.co.uk/news/world/rss.xml', 'https://feeds.bbci.co.uk/news/business/rss.xml', 'https://feeds.bbci.co.uk/news/technology/rss.xml', 'https://www.aljazeera.com/xml/rss/all.xml',
  'https://rss.dw.com/rdf/rss-en-all', 'https://www.france24.com/en/rss', 'https://news.un.org/feed/subscribe/en/news/all/rss.xml', 'https://therecord.media/feed', 'https://www.bleepingcomputer.com/feed/',
  'https://databreaches.net/feed/', 'https://krebsonsecurity.com/feed/'];
const wp = (host) => (q, since) => `https://${host}/wp-json/wp/v2/posts?per_page=30&_fields=date,link,title,excerpt&after=${since.toISOString().slice(0, 19)}&search=${encodeURIComponent(q)}`;
const ARCHIVES = [
  { url: wp('www.securityweek.com'), read: (d) => d.map((p) => ({ title: p.title?.rendered, url: p.link, date: p.date, summary: p.excerpt?.rendered })) },
  { url: wp('techcrunch.com'), read: (d) => d.map((p) => ({ title: p.title?.rendered, url: p.link, date: p.date, summary: p.excerpt?.rendered })) },
  { url: (q) => `https://thehackernews.com/feeds/posts/summary?alt=json&max-results=30&orderby=published&q=${encodeURIComponent(q)}`, read: (d) => (d.feed?.entry || []).map((p) => ({ title: p.title?.$t, url: p.link?.find((l) => l.rel === 'alternate')?.href, date: p.published?.$t, summary: p.summary?.$t })) },
  { url: (q, since) => `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=60&numericFilters=${encodeURIComponent(`created_at_i>${Math.floor(since / 1000)}`)}&query=${encodeURIComponent(q)}`, read: (d) => (d.hits || []).filter((h) => h.url).map((h) => ({ title: h.title, url: h.url, date: h.created_at })) },
];
const ALL = 30000; // an app gives up on a slow tool: whatever has not answered by then is left out
/** One request at a time for each website, and none after a website said no. */
function asker(fetchImpl) {
  const line = new Map();
  const closed = new Set();
  const end = AbortSignal.timeout(ALL);
  return (url) => {
    const { host } = new URL(url);
    const mine = (line.get(host) || Promise.resolve()).catch(() => {}).then(async () => {
      if (closed.has(host) || end.aborted) throw new Error('left out');
      try {
        const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.any([end, AbortSignal.timeout(20000)]) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      } catch (err) { closed.add(host); throw err; }
    });
    line.set(host, mine);
    return mine;
  };
}
const plain = (s) => String(s ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(?:quot|ldquo|rdquo);/g, '"').replace(/&(?:apos|rsquo|lsquo);/g, "'")
  .replace(/&hellip;/g, '…').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function readFeed(xml) {
  const tag = (e, ...t) => { for (const x of t) { const m = e.match(new RegExp(`<${x}(?:\\s[^>]*)?>([\\s\\S]*?)</${x}>`, 'i')); if (m) return plain(m[1]); } return ''; };
  return [...String(xml).matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)].map(([e]) => ({ title: tag(e, 'title'), url: tag(e, 'link') || e.match(/<link[^>]*href="([^"]+)"/i)?.[1] || '', date: tag(e, 'pubDate', 'published', 'updated', 'dc:date'), summary: tag(e, 'description', 'summary') }));
}
const stem = (w) => (w.length > 5 ? w.slice(0, Math.max(5, w.length - 3)) : w);
const COMMON = new Set(['the', 'and', 'for', 'with', 'from', 'recent', 'latest', 'news', 'major', 'global', 'world', 'worldwide', 'all', 'countries', 'new', 'most', 'incident', 'incidents', 'overview', 'comprehensive', 'report', 'reports', 'today', 'this', 'year', 'month', 'around', 'major', 'big', 'biggest', 'list', 'cases', 'case', 'happened', 'about', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);
export const wordsOf = (q) => (String(q).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !COMMON.has(w) && !/^20\d\d$/.test(w)).map(stem);
/** "Blood banks" are no banks: a search for banks doesn't want them, unless it asks for them. */
const OTHER_BANK = /\b(blood|food|sperm|milk|seed|power|west) banks?\b/g;
const otherBanks = (t, q) => t.replace(OTHER_BANK, (all, kind) => (String(q).toLowerCase().includes(kind) ? all : ' '));
/** Does an item fit a search? Up to three words: all of them; more: most of them ("cyber attack" also fits "cyberattack"). */
export const fitsSearch = (item, q) => { const t = otherBanks(`${item.title} ${item.summary || ''}`.toLowerCase(), q); const joined = t.replace(/[\s-]+/g, ''); const w = wordsOf(q); const hits = w.filter((x) => t.includes(x) || (x.length > 3 && joined.includes(x))).length; return w.length > 0 && hits >= (w.length <= 3 ? w.length : Math.max(3, Math.ceil(w.length * 0.6))); };
/** Archives look for every word of a search, so they get only the first three that matter. */
const shortSearch = (q) => (String(q).match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !COMMON.has(w.toLowerCase()) && !/^20\d\d$/.test(w)).slice(0, 3).join(' ') || q;

/**
 * @param {string[]} queries the same event in different words
 * @returns {Promise<{items: Array<{title, url, date, summary, countries: string[]}>, asked: number, failed: string[]}>}
 */
const feeds = new Map(); // a feed is read again after 10 minutes
export async function newsSearch(queries, { days = 60, fetchImpl = fetch, now = new Date(), limit = 60 } = {}) {
  const since = new Date(now.getTime() - days * 86400000);
  const failed = [];
  const ask = asker(fetchImpl);
  let asked = 0;
  const load = async (url, read) => {
    asked++;
    const old = fetchImpl === fetch && read === readFeed ? feeds.get(url) : null;
    if (old && Date.now() - old.at < 600000) return old.items;
    try {
      const items = read(await ask(url));
      if (read === readFeed) feeds.set(url, { at: Date.now(), items });
      return items;
    } catch { failed.push(new URL(url).hostname.replace(/^(www|feeds|rss)\./, '')); return []; }
  };
  const found = (await Promise.all([
    ...FEEDS.map((u) => load(u, readFeed)),
    ...queries.flatMap((q, i) => ARCHIVES.filter((_, n) => i < 2 || n === ARCHIVES.length - 1).map((a) => load(a.url(shortSearch(q), since), (t) => a.read(JSON.parse(t))))),
  ])).flat();
  const seen = new Set();
  const items = [];
  for (const raw of found) {
    const item = { title: plain(raw.title), url: String(raw.url || '').split('?utm')[0], date: new Date(raw.date), summary: plain(raw.summary).slice(0, 300) };
    if (!/^https?:/.test(item.url) || Number.isNaN(item.date.getTime()) || item.date < since || item.date > new Date(now.getTime() + 86400000) || !queries.some((q) => fitsSearch(item, q))) continue;
    const id = item.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').slice(0, 60);
    if (seen.has(id) || seen.has(item.url)) continue;
    seen.add(id); seen.add(item.url);
    items.push({ ...item, date: item.date.toISOString().slice(0, 10), countries: countriesIn(`${item.title}. ${item.summary}`).map((c) => c.name) });
  }
  items.sort((a, b) => b.date.localeCompare(a.date));
  return { items: items.slice(0, limit), asked, failed: [...new Set(failed)] };
}

/** Does the user want what happened lately? And everywhere? */
export const isTimely = ({ topic = '', angle = '', info = '', type } = {}, now = new Date()) => type === 'news'
  || new RegExp(`\\b(?:recent(?:ly)?|latest|breaking|nowadays|current events?|this (?:week|month|year)|last (?:week|month|days)|today'?s news${['history', 'biography'].includes(type) ? '' : `|${now.getFullYear()}`})\\b|সাম্প্রতিক|সর্বশেষ|আজকের`, 'i').test(`${topic} ${angle} ${info}`);
export const isWorldwide = ({ topic = '', angle = '', info = '' } = {}) => /\b(?:global(?:ly)?|world ?wide|around the world|(?:all|every|each|different|many|various)(?: of)?(?: the)? (?:countr(?:y|ies)|nations?))\b|বিশ্ব|সব দেশ/i.test(`${topic} ${angle} ${info}`);
export { REGIONS };
