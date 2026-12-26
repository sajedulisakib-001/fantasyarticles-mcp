// An article that an agent wrote into a file is taken apart into the notebook: title, sections, and the pages it links to. The
// server opens these pages itself, keeps the sentences that prove the text, and says which links are no good.
import { isClean } from './sentences.mjs';
import { extname } from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { articleHtml } from './html.mjs';
import { pageText } from './netguard.mjs';
import { missingNumbers, proofLines } from './review.mjs';
import { sectionHtml } from './smallHtml.mjs';

const MAX_FILE = 300 * 1024;
const MAX_LINKS = 40;
const SKIP = /^(?:table of contents|contents|sources?|references|bibliography|internal links|further reading|quick facts)$/i;
const START = /^(?:executive summary|introduction|intro|overview|summary)$/i;
const plainHeading = (h) => pageText(h.replace(/[*_`#]/g, '')).trim();

/** @returns {{title: string, sections: Array<{heading: string, text: string}>}} */
export function takeApart(raw, isHtml = false) {
  const text = isHtml ? articleHtml(raw) : String(raw).replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '');
  const split = isHtml ? text.split(/(?=<h2\b)/i) : text.split(/^(?=##\s)/m);
  const title = plainHeading(isHtml ? raw.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || raw.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '' : text.match(/^#\s+(.+)$/m)?.[1] || '');
  const sections = [];
  for (const part of split) {
    const heading = plainHeading(isHtml ? part.match(/^<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || '' : part.match(/^##\s+(.+)$/m)?.[1] || '');
    const body = isHtml ? part.replace(/^<h2\b[^>]*>[\s\S]*?<\/h2>/i, '') : part.replace(/^##\s+.+$/m, '').replace(/^#\s+.+$/m, '');
    if (SKIP.test(heading) || !pageText(sectionHtml(body)).trim()) continue;
    const first = !heading || (START.test(heading) && sections.every((s) => !s.heading));
    if (first && sections.length && !sections[0].heading) sections[0].text += `\n\n${body}`;
    else sections.push({ heading: first ? '' : heading, text: body });
  }
  return { title, sections };
}

/** Reads the file. Only text files up to 300 KB. */
export async function readArticleFile(path) {
  if (!['.md', '.markdown', '.txt', '.html', '.htm'].includes(extname(path).toLowerCase())) throw new Error('Only .md, .txt and .html files can be imported.');
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new Error('There is no such file.');
  if (info.size > MAX_FILE) throw new Error('The file is larger than 300 KB.');
  return takeApart(await readFile(path, 'utf8'), /\.html?$/i.test(path));
}

/**
 * Opens the linked pages and finds the sentences that prove the statement next to each link.
 * @returns {Promise<{html: string[], facts: Array<{url, quote, trust, at}>, opened: string[], bad: Array<{url, why}>}>} html has ⟦url⟧ marks where a proven link stood
 */
export async function readLinks(sections, { fetchPage, trust, ownSite, deadline = 45000 }) {
  const html = sections.map((s) => sectionHtml(s.text));
  const linkIn = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const isOwn = (u) => { try { return ownSite && new URL(u).host.replace(/^www\./, '') === ownSite; } catch { return false; } };
  const urls = [...new Set(html.flatMap((h) => [...h.matchAll(linkIn)].map((m) => m[1].replace(/&amp;/g, '&'))))].filter((u) => !isOwn(u) && !u.startsWith('#'));
  const pages = new Map();
  const bad = [];
  const end = Date.now() + deadline;
  const todo = urls.slice(0, MAX_LINKS);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let url = todo.shift(); url; url = todo.shift()) {
      let u;
      try { u = new URL(url); } catch { bad.push({ url, why: 'not a web address' }); continue; }
      if (u.pathname === '/' && !u.search) { bad.push({ url, why: 'only the home page of a website, not a report' }); continue; }
      if (Date.now() > end) { bad.push({ url, why: 'no time left to open it' }); continue; }
      const t = trust ? await trust(url).catch(() => null) : null;
      if (t?.level === 'refused') { bad.push({ url, why: `not trusted: ${t.why}` }); continue; }
      const p = await Promise.race([fetchPage(url), new Promise((r) => { setTimeout(() => r({ ok: false, reason: 'it took too long' }), 20000); })]).catch(() => ({ ok: false, reason: 'it could not be opened' }));
      if (!p.ok || p.text.length < 200) { bad.push({ url, why: p.ok ? 'no text without JavaScript' : p.reason }); continue; }
      pages.set(url, { url, text: p.text, trust: t });
    }
  }));
  const facts = [];
  const out = html.map((h, at) => h.replace(/<(p|li)\b[^>]*>[\s\S]*?<\/\1>/gi, (block) => block.replace(linkIn, (a, raw, label) => {
    const url = raw.replace(/&amp;/g, '&');
    if (isOwn(url)) return a;
    const page = pages.get(url);
    const said = pageText(block.replace(linkIn, ' '));
    const lines = page ? proofLines(said, [page], { max: 6 }).filter((l) => l.points > 0.55 && l.text.length >= 20 && isClean(l.text)).slice(0, 2) : [];
    if (page && !lines.length && !bad.some((b) => b.url === url)) bad.push({ url, why: 'the page opened, but no sentence on it says this' });
    for (const l of lines) if (!facts.some((f) => f.url === url && f.quote === l.text)) facts.push({ url, quote: l.text, trust: page.trust, at });
    return lines.length ? ` ⟦${url}⟧` : /^\s*(?:https?:|www\.)/.test(label) ? '' : '';
  })).replace(/\(\s*(?:[,;]\s*)*\)/g, '').replace(/\(\s*(⟦[^⟧]*⟧(?:\s*[,;]?\s*⟦[^⟧]*⟧)*)\s*[,;]?\s*\)/g, '$1'));
  return { html: out, facts, opened: [...pages.keys()], pages, bad, left: Math.max(0, urls.length - MAX_LINKS), missing: (text, quotes) => missingNumbers(text, quotes) };
}
