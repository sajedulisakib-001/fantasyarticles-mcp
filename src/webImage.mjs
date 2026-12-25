// An image the agent found on another website: the MCP opens its page and reads the licence itself, so a picture is only
// used when the page really links an open licence. Pages that refuse programs are not opened another way.
import { fetchHtml } from './netguard.mjs';

const OPEN = { by: 'by', 'by-sa': 'by-sa', zero: 'cc0', mark: 'pdm' };
const AGENCY = /getty ?images|shutterstock|istockphoto|alamy|adobe ?stock|depositphotos|dreamstime|associated press|\breuters\b/i;
const unescape = (s) => String(s).replace(/&amp;/g, '&').replace(/&#0?38;/g, '&').replace(/&quot;/g, '"').replace(/\\\//g, '/');
const CC = /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)(?:\/(\d\.\d))?/gi;
const licencesIn = (text) => [...text.matchAll(CC)].map((m) => ({ code: m[2].toLowerCase(), version: m[3] || (m[1].toLowerCase() === 'publicdomain' ? '1.0' : ''), group: m[1].toLowerCase() }));

/** The licence the page gives, or { problem }. Links marked as the licence count before other mentions. */
export function pageLicence(html) {
  const marked = (html.match(/<(?:a|link|meta|span)\b[^>]*(?:rel|itemprop|property)=["']?[^"'>]*licen[sc]e[^>]*>/gi) || []).join(' ')
    + (html.match(/"license"\s*:\s*"[^"]*"/gi) || []).join(' ');
  const found = licencesIn(unescape(marked)).length ? licencesIn(unescape(marked)) : licencesIn(html);
  if (!found.length) return { problem: 'the page links no open licence (Creative Commons or public domain). "Free" or "royalty-free" in words is not enough' };
  const closed = found.find((l) => !OPEN[l.code]);
  if (closed) return { problem: `the page has a licence that doesn't allow this use (CC ${closed.code.toUpperCase()}). Only CC0, public domain, CC BY and CC BY-SA are possible` };
  const kinds = [...new Set(found.map((l) => l.code))];
  if (kinds.length > 1) return { problem: `the page names several licences (${kinds.join(', ')}), so it isn't clear which is for this picture. Open the picture's own page` };
  const best = found.find((l) => l.version) || found[0];
  return { license: OPEN[best.code], license_version: best.version, license_url: `https://creativecommons.org/${best.group}/${best.code}/${best.version ? `${best.version}/` : ''}` };
}

/** @returns {Promise<{image?: object, problem?: string, blocked?: boolean}>} image in the form of images.mjs */
export async function readWebImage({ page_url: pageUrl, image_url: imageUrl, title, creator }, { fetchPageHtml = fetchHtml } = {}) {
  const page = await fetchPageHtml(pageUrl);
  if (!page.ok) return { blocked: [401, 403, 429, 503].includes(page.status), problem: page.reason };
  const html = page.html;
  const licence = pageLicence(html);
  if (licence.problem) return licence;
  const text = html.replace(/<[^>]+>/g, ' ');
  if (AGENCY.test(text)) return { problem: 'the page names a photo agency (such as Getty Images or Reuters), so the picture may belong to them' };
  if (!text.toLowerCase().includes(creator.toLowerCase())) return { problem: `the page doesn't name "${creator}" as the maker. Give the name exactly as the page writes it` };
  const found = new Set();
  for (const m of html.matchAll(/(?:src|href|content|data-src|srcset|data-srcset)=(?:"([^"]+)"|'([^']+)')/gi)) {
    for (const part of unescape(m[1] ?? m[2]).split(/,\s+/)) {
      try { found.add(new URL(part.trim().split(/\s/)[0], page.finalUrl).href); } catch { /* not an address */ }
    }
  }
  const url = new URL(unescape(imageUrl), page.finalUrl).href;
  if (!found.has(url)) return { problem: 'this image_url is not on that page. Use the address of the picture as the page shows or links it' };
  return { image: { ...licence, title, creator, url, foreign_landing_url: page.finalUrl, filetype: '', width: null, height: null } };
}
