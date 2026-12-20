// Licensed images for articles. find_images searches Openverse (openly licensed images from Flickr, Wikimedia,
// museums …) and keeps only licences a site that earns money may use: CC0, Public Domain Mark, CC BY, CC BY-SA.
// No NC (non-commercial) and no ND (the site resizes and crops images). Every image keeps its credit.
import { randomBytes } from 'node:crypto';

const OPENVERSE = 'https://api.openverse.org/v1/images/';
const LICENCES = { cc0: 'CC0', pdm: 'Public Domain Mark', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const FILE_TYPES = ['jpg', 'jpeg', 'png', 'webp'];
const REF_TTL = 6 * 60 * 60 * 1000;
const MAX_REFS = 2000;
const MAX_CREDITS = 2000;

// Shared by every MCP server in this process (HTTP mode builds one per request).
const refs = new Map();
const credits = new Map();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cap = (map, max) => { while (map.size > max) map.delete(map.keys().next().value); };
/** Photo titles often end in hashtags ("#SCUBA #underwater"): they don't belong in a credit. */
const cleanTitle = (t) => String(t || '').replace(/(^|\s)#[\p{L}\p{N}_]+/gu, ' ').replace(/\s+/g, ' ').trim();

function licenceLabel(r) {
  const base = LICENCES[r.license];
  return r.license === 'pdm' || !r.license_version ? base : `${base} ${r.license_version}`;
}

/** A credit for a web image: plain text (for the image caption) and HTML (for the line under the article). */
function webCredit(r, label) {
  const title = cleanTitle(r.title) || 'Image';
  const creator = (r.creator || '').trim();
  const text = `"${title}"${creator ? ` by ${creator}` : ''}, ${label}`;
  const html = `<p>Featured image: <a href="${esc(r.foreign_landing_url)}">${esc(title)}</a>${creator ? ` by ${esc(creator)}` : ''}, `
    + `<a href="${esc(r.license_url)}">${esc(label)}</a>.</p>`;
  return { text, html };
}

/**
 * Searches Openverse for images allowed on the site.
 * @returns {Promise<Array<{image_ref, title, creator, license, license_url, source_page, image_url, width, height, credit}>>}
 */
export async function searchImages(query, { fetchImpl = fetch, page = 1 } = {}) {
  const url = new URL(OPENVERSE);
  url.searchParams.set('q', query);
  url.searchParams.set('license', Object.keys(LICENCES).join(','));
  url.searchParams.set('page_size', '12');
  url.searchParams.set('page', String(page));
  url.searchParams.set('mature', 'false');
  const res = await fetchImpl(url.href, {
    headers: { Accept: 'application/json', 'User-Agent': 'FantasyArticles-MCP image search' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Object.assign(new Error(`The image search answered HTTP ${res.status}`), { code: 'image_search_failed' });
  const data = await res.json();

  const out = [];
  for (const r of data.results || []) {
    if (!LICENCES[r.license] || !r.url || !r.foreign_landing_url) continue;
    const type = String(r.filetype || r.url.split('?')[0].split('.').pop() || '').toLowerCase();
    if (type && !FILE_TYPES.includes(type)) continue;
    const label = licenceLabel(r);
    const credit = webCredit(r, label);
    const imageRef = `img_${randomBytes(12).toString('base64url')}`;
    refs.set(imageRef, { url: r.url, credit, expires: Date.now() + REF_TTL });
    out.push({
      image_ref: imageRef,
      title: cleanTitle(r.title),
      creator: r.creator || '',
      license: label,
      license_url: r.license_url,
      source_page: r.foreign_landing_url,
      image_url: r.url,
      width: r.width ?? null,
      height: r.height ?? null,
      credit: credit.text,
    });
  }
  cap(refs, MAX_REFS);
  return out;
}

/** The image behind an image_ref from find_images, or null when unknown or expired. */
export function lookupImageRef(ref) {
  const r = refs.get(ref);
  if (!r || r.expires < Date.now()) return null;
  return r;
}

/** Remembers the credit of an uploaded image (by the site's image id). */
export function rememberCredit(imageId, credit) {
  credits.set(String(imageId), credit);
  cap(credits, MAX_CREDITS);
}

/** Credit for a user's own or generated image. */
export function ownCredit(text) {
  return { text, html: `<p>Featured image: ${esc(text)}.</p>` };
}

/** { text, html } for an image uploaded through upload_image, or null. */
export function creditFor(imageId) {
  return credits.get(String(imageId)) ?? null;
}

// ---- Images kept on this computer while the site can't be reached ----
// upload_image keeps the chosen image under a temporary id, so check_article still works. create_post uploads it
// when the site is back, or puts its address in the Bulk Post Upload CSV.
const kept = new Map();
let keptSeq = 0;
const KEPT_ID_BASE = 9_000_000_000_000;

/** Keeps an image ({url} from find_images, or {path} of a local file, with alt and credit); returns its temporary id. */
export function keepImage({ url = null, path = null, alt = '', credit }) {
  const id = KEPT_ID_BASE + (++keptSeq);
  kept.set(String(id), { url, path, alt, credit });
  cap(kept, MAX_CREDITS);
  rememberCredit(id, credit);
  return id;
}

/** The kept image behind a temporary id, or null for a real site image id. */
export function keptImage(id) {
  return id === undefined || id === null ? null : kept.get(String(id)) ?? null;
}
