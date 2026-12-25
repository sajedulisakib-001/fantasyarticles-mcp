// More free picture sources for find_images, next to Openverse and Wikimedia Commons. Each returns the same form as
// Openverse. NASA, iNaturalist and the Cleveland Museum of Art need no key; Pexels and Pixabay need a free one.
// Not here: Unsplash (its API rules ask for hotlinking, but the site stores its own copy) and sites that block programs.
import { politeFetch } from './polite.mjs';

const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const MIN_WIDTH = 600;
const words = (s) => String(s).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
const get = async (url, fetchImpl, headers = {}) => {
  const res = await politeFetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'FantasyArticles-MCP image search', ...headers } }, { fetchImpl, timeout: 12000 });
  // The address can hold a key, so it is never part of the message.
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.json();
};
const address = (base, params) => { const u = new URL(base); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v)); return u.href; };

/** NASA's pictures are mostly free of copyright; those that name another owner are left out. */
const OTHER_OWNER = /copyright|©|\(c\)|courtesy|\bESA\b|\bJAXA\b|\bCSA\b|SpaceX|Boeing|Getty|Associated Press|Reuters|all rights/i;

async function nasa(query, page, fetchImpl) {
  const d = await get(address('https://images-api.nasa.gov/search', { q: query, media_type: 'image', page_size: 20, page }), fetchImpl);
  return (d.collection?.items || []).flatMap((item) => {
    const i = item.data?.[0];
    const file = (item.links || []).filter((l) => /\.(jpe?g|png)$/i.test(l.href) && l.width >= MIN_WIDTH && l.width <= 2600).sort((a, b) => b.width - a.width)[0];
    if (!i?.nasa_id || !file || OTHER_OWNER.test([i.title, i.description, i.secondary_creator, i.photographer, i.copyright].join(' '))) return [];
    return [{ title: i.title, url: encodeURI(decodeURI(file.href)).replace(/^http:/, 'https:'), width: file.width, height: file.height, creator: i.secondary_creator || i.photographer || 'NASA',
      license: 'pdm', label: 'NASA image, public domain', license_url: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
      foreign_landing_url: `https://images.nasa.gov/details/${encodeURIComponent(i.nasa_id)}` }];
  });
}

/** Animals, plants and fungi, named by experts. Only when the species' name is in the question: it matches loosely. */
async function inaturalist(query, page, fetchImpl) {
  const asked = new Set(words(query));
  const d = await get(address('https://api.inaturalist.org/v1/observations', { q: query, photo_license: 'cc0,cc-by,cc-by-sa', quality_grade: 'research', per_page: 20, page, order_by: 'votes' }), fetchImpl);
  return (d.results || []).flatMap((o) => {
    const p = o.photos?.[0];
    const name = o.taxon?.preferred_common_name || o.taxon?.name || '';
    const license = { cc0: 'cc0', 'cc-by': 'by', 'cc-by-sa': 'by-sa' }[p?.license_code];
    if (!license || !/\/square\.(jpe?g|png)/i.test(p.url) || !(p.original_dimensions?.width >= MIN_WIDTH)) return [];
    if (!words(`${name} ${o.taxon?.name}`).some((w) => asked.has(w) || asked.has(`${w}s`) || asked.has(w.replace(/s$/, '')))) return [];
    return [{ title: name === o.taxon.name ? name : `${name} (${o.taxon.name})`, url: p.url.replace('/square.', '/original.'), width: p.original_dimensions.width, height: p.original_dimensions.height,
      creator: o.user?.name || o.user?.login || '', license, license_version: license === 'cc0' ? '1.0' : '4.0', license_url: license === 'cc0' ? CC0 : `https://creativecommons.org/licenses/${license}/4.0/`, foreign_landing_url: o.uri }];
  });
}

async function cleveland(query, page, fetchImpl) {
  const d = await get(`${address('https://openaccess-api.clevelandart.org/api/artworks/', { q: query, has_image: 1, limit: 12, skip: (page - 1) * 12 })}&cc0`, fetchImpl);
  return (d.data || []).flatMap((a) => {
    const file = [a.images?.print, a.images?.web].find((f) => /\.(jpe?g|png)$/i.test(f?.url || '') && Number(f.filesize) < 4.5e6 && Number(f.width) >= MIN_WIDTH);
    if (a.share_license_status !== 'CC0' || !file) return [];
    return [{ title: a.title, url: file.url, width: Number(file.width), height: Number(file.height), creator: (a.creators?.[0]?.description || '').replace(/\s*\(.*$/, ''),
      license: 'cc0', license_version: '1.0', license_url: CC0, foreign_landing_url: a.url }];
  });
}

async function pexels(query, page, fetchImpl, key) {
  const d = await get(address('https://api.pexels.com/v1/search', { query, page, per_page: 15 }), fetchImpl, { Authorization: key });
  return (d.photos || []).map((p) => {
    const width = Math.min(p.width, 1880);
    return { title: p.alt || 'Photo', url: p.src?.large2x || p.src?.original, width, height: Math.round((p.height * width) / p.width), filetype: 'jpg', creator: p.photographer,
      license: 'pexels', label: 'Pexels License', license_url: 'https://www.pexels.com/license/', foreign_landing_url: p.url };
  });
}

// Pixabay asks for its answers to be kept for 24 hours.
const pixabayAnswers = new Map();
async function pixabay(query, page, fetchImpl, key) {
  const id = `${query.toLowerCase().trim()}|${page}`;
  let kept = pixabayAnswers.get(id);
  if (!kept || kept.until < Date.now()) {
    const d = await get(address('https://pixabay.com/api/', { key, q: query.slice(0, 100), image_type: 'photo', safesearch: 'true', per_page: 15, page }), fetchImpl);
    kept = { until: Date.now() + 86400000, hits: d.hits || [] };
    pixabayAnswers.set(id, kept);
    while (pixabayAnswers.size > 200) pixabayAnswers.delete(pixabayAnswers.keys().next().value);
  }
  return kept.hits.map((p) => {
    const width = Math.min(p.imageWidth, 1280);
    return { title: String(p.tags || 'Photo').split(',').slice(0, 3).join(',').trim(), url: p.largeImageURL, width, height: Math.round((p.imageHeight * width) / p.imageWidth), filetype: 'jpg', creator: p.user,
      license: 'pixabay', label: 'Pixabay Content License', license_url: 'https://pixabay.com/service/license-summary/', foreign_landing_url: p.pageURL };
  });
}

/** name → { search, key: the setting with its key (when it needs one), signup, always: part of a normal search } */
export const SOURCES = {
  pexels: { name: 'Pexels', search: pexels, key: 'PEXELS_API_KEY', signup: 'https://www.pexels.com/api/', always: true },
  pixabay: { name: 'Pixabay', search: pixabay, key: 'PIXABAY_API_KEY', signup: 'https://pixabay.com/api/docs/', always: true },
  nasa: { name: 'NASA', search: nasa, always: true },
  nature: { name: 'iNaturalist', search: inaturalist, always: true },
  art: { name: 'Cleveland Museum of Art', search: cleveland },
};
