// Is a website a real, trusted source? The server decides, never the writing agent: known bodies and newspapers count at once;
// for any other site it looks at how many Wikipedia articles cite it, and at the age of its address.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { politeFetch } from './polite.mjs';
import { sourceClass } from './quality.mjs';

const on = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));
/** Sites whose facts Wikipedia's editors advise against (deprecated or generally unreliable), and satire. */
const ADVISED_AGAINST = ['dailymail.co.uk', 'thesun.co.uk', 'the-sun.com', 'breitbart.com', 'infowars.com', 'naturalnews.com', 'rt.com', 'sputniknews.com', 'sputnikglobe.com', 'presstv.ir', 'presstv.com', 'globalresearch.ca',
  'thegatewaypundit.com', 'theepochtimes.com', 'newsmax.com', 'oann.com', 'dailycaller.com', 'zerohedge.com', 'beforeitsnews.com', 'veteranstoday.com', 'worldnewsdailyreport.com', 'theonion.com', 'babylonbee.com', 'cgtn.com',
  'globaltimes.cn', 'telesurenglish.net', 'occupydemocrats.com', 'nationalenquirer.com', 'lifesitenews.com', 'wnd.com', 'mintpressnews.com', 'thegrayzone.com', 'southfront.org', 'strategic-culture.org', 'news-front.info', 'journal-neo.org'];
/** Anyone can publish here without an editor. */
const ANYONE = ['blogspot.com', 'wordpress.com', 'substack.com', 'github.io', 'sites.google.com', 'weebly.com', 'wixsite.com', 'hubpages.com', 'steemit.com', 'telegra.ph', 'notion.site', 'vocal.media', 'patch.com', 'scribd.com', 'slideshare.net', 'issuu.com', 'answers.com'];
export const KNOWN_FROM = 40; // cited in at least so many Wikipedia articles
const cache = new Map();
const KEEP = 60 * 86400000;
let store = null;
/** Remember the answers in this file too, so that a restart doesn't ask the same questions again. */
export function rememberSitesIn(file) {
  store = file;
  try {
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) if (['trusted', 'weak', 'refused'].includes(v?.level) && Date.now() - v.at < KEEP) cache.set(k, v);
  } catch { /* none yet */ }
}
function remember(name, answer) {
  cache.set(name, { ...answer, at: Date.now() });
  if (!store) return;
  try { writeFileSync(`${store}.new`, JSON.stringify(Object.fromEntries(cache)), { mode: 0o600 }); renameSync(`${store}.new`, store); } catch { /* it is still in memory */ }
}
/** Not looked up yet, or the lookup got no answer: ask again later, never treat it as a bad site. */
export const isUnchecked = (t) => !t || t.level === 'unknown' || /could not be checked just now/.test(t.why || '');
const UA = { 'User-Agent': 'FantasyArticles-MCP research', Accept: 'application/json' };

async function json(url, fetchImpl) {
  const res = await politeFetch(url, { headers: UA }, { fetchImpl, timeout: 10000 });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const nameOf = (host) => host.split('.').slice(/\.(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(host) ? -3 : -2).join('.');

/** @returns {Promise<{level: 'trusted'|'weak'|'refused'|'unknown', why: string}>} */
export async function trustOf(url, { fetchImpl = fetch, now = Date.now() } = {}) {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  if (on(host, ADVISED_AGAINST)) return { level: 'refused', why: 'Wikipedia\'s editors advise against using this site for facts' };
  if (on(host, ANYONE)) return { level: 'refused', why: 'anyone can publish there without an editor' };
  const known = sourceClass(url);
  if (known === 'social' || known === 'video') return { level: 'refused', why: 'social media and videos are not sources' };
  if (known !== 'other') return { level: 'trusted', why: { primary: 'official body, museum or archive', scholarly: 'university or scientific publisher', news: 'established news organisation', reference: 'encyclopaedia' }[known] };
  const name = nameOf(host);
  if (cache.has(name)) { const { level, why } = cache.get(name); return { level, why }; }
  let answer;
  try {
    const d = await json(`https://en.wikipedia.org/w/api.php?action=query&list=search&srnamespace=0&srlimit=1&srinfo=totalhits&srprop=&format=json&srsearch=${encodeURIComponent(`insource:"${name}"`)}`, fetchImpl);
    const n = d.query?.searchinfo?.totalhits;
    if (typeof n !== 'number') throw new Error('no answer');
    if (n >= KNOWN_FROM) answer = { level: 'trusted', why: `well-known site, cited in ${n.toLocaleString('en-US')} Wikipedia articles` };
    else {
      answer = { level: 'weak', why: `little known: cited in ${n} Wikipedia article(s)` };
      if (n < 5) {
        const r = await json(`https://rdap.org/domain/${name}`, fetchImpl).catch(() => null);
        const born = Date.parse(r?.events?.find((e) => e.eventAction === 'registration')?.eventDate);
        if (born && now - born < 365 * 86400000) answer = { level: 'refused', why: 'nobody cites this site and its address is less than a year old' };
      }
    }
  } catch { return { level: 'unknown', why: 'its reputation could not be checked just now' }; } // not remembered: asked again next time
  remember(name, answer);
  return answer;
}
