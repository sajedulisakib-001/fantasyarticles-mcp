// Licensed images for articles. find_images searches Openverse (openly licensed images from Flickr, Wikimedia,
// museums …) and the sources of imageSources.mjs, and keeps only licences a site that earns money may use: CC0, Public Domain Mark, CC BY, CC BY-SA,
// and the free licences of Pexels and Pixabay.
// No NC (non-commercial) and no ND (the site resizes and crops images). Every image keeps its credit.
import { createHash, randomBytes } from 'node:crypto';
import { politeFetch } from './polite.mjs';
import { SOURCES } from './imageSources.mjs';

const OPENVERSE = 'https://api.openverse.org/v1/images/';
const LICENCES = { cc0: 'CC0', pdm: 'Public Domain Mark', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const FILE_TYPES = ['jpg', 'jpeg', 'png', 'webp'];
const REF_TTL = 6 * 60 * 60 * 1000;
const MAX_REFS = 2000;
const MAX_CREDITS = 2000;

// Shared by every MCP server in this process (HTTP mode builds one per request).
const refs = new Map();
const credits = new Map();
const infos = new Map();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cap = (map, max) => { while (map.size > max) map.delete(map.keys().next().value); };
/** Photo titles often end in hashtags ("#SCUBA #underwater"): they don't belong in a credit. */
const cleanTitle = (t) => String(t || '').replace(/(^|\s)#[\p{L}\p{N}_]+/gu, ' ').replace(/\s+/g, ' ').trim();

function licenceLabel(r) {
  if (r.label) return r.label;
  const base = LICENCES[r.license];
  return r.license === 'pdm' || !r.license_version ? base : `${base} ${r.license_version}`;
}

/** A credit for a web image: plain text (for the image caption) and HTML (for the line under the article). */
function webCredit(r, label, edited = false) {
  const change = edited ? ', edited' : '';
  const title = cleanTitle(r.title) || 'Image';
  const creator = (r.creator || '').trim();
  const text = `"${title}"${creator ? ` by ${creator}` : ''}, ${label}${change}`;
  const line = `<a href="${esc(r.foreign_landing_url)}">${esc(title)}</a>${creator ? ` by ${esc(creator)}` : ''}, `
    + `<a href="${esc(r.license_url)}">${esc(label)}</a>${change}`;
  return { text, line, html: `<p>Featured image: ${line}.</p>` };
}

/**
 * Wikimedia limits downloads of full originals and asks programs to use its standard thumbnail sizes: 1280 pixels wide
 * is one, and enough for an article. Other images, and smaller ones, stay as they are.
 */
export function downloadSize(url, width, height) {
  const m = String(url).match(/^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[a-z-]+)\/([0-9a-f]\/[0-9a-f]{2})\/([^/?]+\.(?:jpe?g|png|webp))$/i);
  if (!m || !width || width <= 1280) return { url, width: width ?? null, height: height ?? null };
  return { url: `${m[1]}/thumb/${m[2]}/${m[3]}/1280px-${m[3]}`, width: 1280, height: height ? Math.round((height * 1280) / width) : null };
}

const ask = async (url, fetchImpl) => {
  const res = await politeFetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'FantasyArticles-MCP image search' } }, { fetchImpl, timeout: 15000 });
  if (!res.ok) throw Object.assign(new Error(`The image search answered HTTP ${res.status}`), { code: 'image_search_failed' });
  return res.json();
};

async function fromOpenverse(query, page, fetchImpl) {
  const url = new URL(OPENVERSE);
  url.searchParams.set('q', query);
  url.searchParams.set('license', Object.keys(LICENCES).join(','));
  url.searchParams.set('page_size', '12');
  url.searchParams.set('page', String(page));
  url.searchParams.set('mature', 'false');
  return (await ask(url.href, fetchImpl)).results || [];
}

/** Wikimedia Commons, in the same form as Openverse. Files whose licence isn't one of ours are left out. */
async function fromCommons(query, page, fetchImpl, busyWait) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  for (const [k, v] of Object.entries({ action: 'query', generator: 'search', gsrnamespace: 6, gsrsearch: `${query} filetype:bitmap`, gsrlimit: 12, gsroffset: (page - 1) * 12,
    prop: 'imageinfo', iiprop: 'url|size|extmetadata', format: 'json', formatversion: 2 })) url.searchParams.set(k, String(v));
  let answer = await ask(url.href, fetchImpl);
  if (/too-busy|ratelimited|maxlag/.test(answer.error?.code)) { // Commons says "too busy" with HTTP 200
    await new Promise((r) => { setTimeout(r, busyWait); });
    answer = await ask(url.href, fetchImpl);
  }
  if (answer.error) throw Object.assign(new Error(`The image search answered: ${answer.error.code}. Try again in a minute`), { code: 'image_search_failed' });
  const pages = answer.query?.pages || [];
  return [...pages].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).flatMap((p) => {
    const i = p.imageinfo?.[0];
    const meta = (k) => String(i?.extmetadata?.[k]?.value ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
    const name = meta('License').toLowerCase();
    const cc = name.match(/^cc-(by-sa|by)-(\d\.\d)(-[a-z]+)?$/);
    const license = cc ? cc[1] : name.startsWith('cc0') || name === 'cc-zero' ? 'cc0' : /^(pd|public domain)/.test(name) ? 'pdm' : null;
    if (!license || !i.url) return [];
    const link = { cc0: 'https://creativecommons.org/publicdomain/zero/1.0/', pdm: 'https://creativecommons.org/publicdomain/mark/1.0/' }[license];
    return [{ title: String(p.title).replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' '), url: i.url.split('?')[0], width: i.width, height: i.height, creator: meta('Artist').slice(0, 120),
      license, license_version: cc?.[2], license_url: link || meta('LicenseUrl').replace(/^http:/, 'https:') || `https://creativecommons.org/licenses/${license}/${cc[2]}/`, foreign_landing_url: i.descriptionurl }];
  });
}

/** Remembers a found image and returns what the agent may know about it. */
function addRef(r, source) {
  const label = licenceLabel(r);
  const credit = webCredit(r, label);
  const imageRef = `img_${randomBytes(12).toString('base64url')}`;
  const file = downloadSize(r.url, r.width, r.height);
  refs.set(imageRef, { ...file, credit, editedCredit: webCredit(r, label, true), viewed: false, expires: Date.now() + REF_TTL });
  cap(refs, MAX_REFS);
  return { image_ref: imageRef, source, title: cleanTitle(r.title), creator: r.creator || '', license: label, license_url: r.license_url,
    source_page: r.foreign_landing_url, image_url: file.url, width: file.width, height: file.height, credit: credit.text };
}

/** An image from another website whose open licence was checked (webImage.mjs). */
export const addWebImage = (r) => addRef(r, new URL(r.foreign_landing_url).hostname);

const usable = (r) => {
  const type = String(r.filetype || String(r.url).split('?')[0].split('.').pop() || '').toLowerCase();
  return (LICENCES[r.license] || r.label) && r.url && r.foreign_landing_url && (!type || FILE_TYPES.includes(type));
};
const openverseAnswers = new Map(); // it allows few searches a day without an account: the same one isn't sent twice

/**
 * Searches the free sources for images allowed on the site. Without a source: Openverse (Wikimedia Commons when it is busy
 * or finds nothing) with the others mixed in, one of each in turn.
 * @returns {Promise<Array<{image_ref, source, title, creator, license, license_url, source_page, image_url, width, height, credit}>>}
 */
export async function searchImages(query, { fetchImpl = fetch, page = 1, busyWait = 5000, source, env = process.env } = {}) {
  let problem;
  const attempt = async (name, search) => {
    try {
      return (await search()).filter(usable).map((r) => ({ r, name }));
    } catch (err) {
      problem = Object.assign(new Error(`${name}: ${err.message}`), { code: 'image_search_failed' });
      return [];
    }
  };
  const openverse = () => attempt('Openverse', async () => {
    const id = `${query.toLowerCase().trim()}|${page}`;
    if (fetchImpl !== fetch) return fromOpenverse(query, page, fetchImpl);
    if (!openverseAnswers.has(id)) openverseAnswers.set(id, await fromOpenverse(query, page, fetchImpl));
    cap(openverseAnswers, 200);
    return openverseAnswers.get(id);
  });
  const commons = () => attempt('Wikimedia Commons', () => fromCommons(query, page, fetchImpl, busyWait));
  const other = (s) => attempt(s.name, () => s.search(query, page, fetchImpl, s.key && env[s.key]));

  let lists;
  if (source === 'openverse') lists = [await openverse()];
  else if (source === 'wikimedia') lists = [await commons()];
  else if (source) {
    const s = SOURCES[source];
    if (s.key && !env[s.key]) throw Object.assign(new Error(`${s.name} needs a free key, which is not set up`), { code: 'image_key_missing' });
    lists = [await other(s)];
  } else {
    const more = Object.values(SOURCES).filter((s) => s.always && (!s.key || env[s.key]));
    const [main, ...rest] = await Promise.all([openverse().then(async (l) => (l.length ? l : commons())), ...more.map(other)]);
    lists = [main, ...rest.map((l) => l.slice(0, 5))];
  }
  const mixed = [];
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
  if (!mixed.length && problem) throw problem;
  return mixed.slice(0, 24).map(({ r, name }) => addRef(r, name));
}

/** The image behind an image_ref from find_images, or null when unknown or expired. */
export function lookupImageRef(ref) {
  const r = refs.get(ref);
  if (!r || r.expires < Date.now()) return null;
  return r;
}

/**
 * Remembers an uploaded image by the site's image id: its credit, and what check_article needs to judge it
 * (addresses it may have in the article, size, whether the agent looked at it, whether it is generated).
 */
export function rememberCredit(imageId, credit, info = {}) {
  credits.set(String(imageId), credit);
  cap(credits, MAX_CREDITS);
  infos.set(String(imageId), { id: String(imageId), urls: [], viewed: true, generated: false, width: null, ...info });
  cap(infos, MAX_CREDITS);
}

/** What is known about an uploaded image, or null. */
export const imageInfo = (imageId) => infos.get(String(imageId)) ?? null;

/** The uploaded image shown at this address in an article, or null. */
export function imageByUrl(url) {
  for (const i of [...infos.values()].reverse()) if (i.urls.includes(url)) return i;
  return null;
}

/** The HTML that puts an uploaded image into an article: with alt text, caption and credit. */
export const figureHtml = (url, alt, caption, credit) => `<figure><img src="${esc(url)}" alt="${esc(alt)}"><figcaption>${caption ? `${esc(caption)} ` : ''}`
  + `Image: ${credit.line}.</figcaption></figure>`;

// ---- Files made by fetch_image and edit_image: recognised by their content, so a copy or a new name keeps its credit ----
const files = new Map();
const sha = (data) => createHash('sha256').update(data).digest('hex');
export function rememberFile(data, origin) { files.set(sha(data), origin); cap(files, MAX_CREDITS); }
/** { credit, editedCredit, viewed, edited, ref } of a file this server made, or null for the user's own file. */
export const fileOrigin = (data) => files.get(sha(data)) ?? null;

/** Credit for a user's own or generated image. */
export function ownCredit(text) {
  return { text, line: esc(text), html: `<p>Featured image: ${esc(text)}.</p>` };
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
export function keepImage({ url = null, path = null, alt = '', credit, info = {} }) {
  const id = KEPT_ID_BASE + (++keptSeq);
  kept.set(String(id), { url, path, alt, credit, info });
  cap(kept, MAX_CREDITS);
  rememberCredit(id, credit, { ...info, urls: url ? [url] : [] });
  return id;
}

/** The kept image behind a temporary id, or null for a real site image id. */
export function keptImage(id) {
  return id === undefined || id === null ? null : kept.get(String(id)) ?? null;
}
