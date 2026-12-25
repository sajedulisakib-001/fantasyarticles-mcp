// Opens source pages for article checks, only on public internet addresses. Every redirect hop is checked, so a
// page can't send the server to this computer or its local network (important when remote apps use the MCP).
import { busySeconds, inTurn, markBusy, retryAfterSeconds } from './polite.mjs';
import { isIP } from 'node:net';
import { promises as dns } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 12000;
const MAX_BYTES = 3 * 1024 * 1024;
const USER_AGENT = 'Mozilla/5.0 (compatible; FantasyArticles-MCP source check)';
const PAGE_HEADERS = { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' };
const IMAGE_HEADERS = { 'User-Agent': 'FantasyArticles-MCP/1.0 (article image viewer)', Accept: 'image/*' };

function ipv4Public(ip) {
  const [a, b] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
  if (a === 169 && b === 254) return false; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0) return false; // 192.0.0.0/24 and 192.0.2.0/24
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a >= 224) return false; // multicast and reserved
  return true;
}

/** The 16 bytes of an IPv6 address (zone ids and an embedded IPv4 tail allowed), or null. */
function ipv6Bytes(ip) {
  let s = ip.toLowerCase().replace(/%.*$/, '');
  const v4 = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const p = v4[2].split('.').map(Number);
    if (p.some((n) => n > 255)) return null;
    s = `${v4[1]}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...left, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...right];
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-f]{1,4}$/.test(groups[i])) return null;
    const n = parseInt(groups[i], 16);
    bytes[i * 2] = n >> 8;
    bytes[i * 2 + 1] = n & 0xff;
  }
  return bytes;
}

const zeros = (b, from, to) => b.slice(from, to).every((x) => x === 0);
const v4From = (b, at) => `${b[at]}.${b[at + 1]}.${b[at + 2]}.${b[at + 3]}`;

/**
 * True only for addresses on the public internet. IPv6 is read as bytes, so IPv4 addresses hidden inside
 * IPv6 (mapped, compatible, NAT64, 6to4) are judged by their IPv4 part, and only global unicast (2000::/3) passes.
 */
export function isPublicAddress(ip) {
  const v = isIP(ip);
  if (v === 4) return ipv4Public(ip);
  if (v !== 6) return false;
  const b = ipv6Bytes(ip);
  if (!b) return false;
  if (zeros(b, 0, 10) && b[10] === 0xff && b[11] === 0xff) return ipv4Public(v4From(b, 12)); // ::ffff:a.b.c.d
  if (zeros(b, 0, 12)) return false; // ::, ::1, IPv4-compatible
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) {
    return zeros(b, 4, 12) ? ipv4Public(v4From(b, 12)) : false; // NAT64 64:ff9b::/96 (and local-use 64:ff9b:1::/48)
  }
  if ((b[0] & 0xe0) !== 0x20) return false; // not global unicast 2000::/3 (fc00, fe80, fec0, ff00, 100:: …)
  if (b[0] === 0x20 && b[1] === 0x02) return ipv4Public(v4From(b, 2)); // 6to4 2002::/16
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] < 0x02) return false; // 2001::/23 (Teredo, ORCHID …)
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return false; // documentation
  if (b[0] === 0x3f && b[1] === 0xff && (b[2] & 0xf0) === 0x00) return false; // documentation 3fff::/20
  return true;
}

/**
 * A DNS lookup for outgoing connections: resolves the name, refuses the whole answer if any address is not
 * public, and hands the socket exactly the checked address (so the name can't switch addresses in between).
 */
export function pinnedLookup(resolve = (host) => dns.lookup(host, { all: true, verbatim: true })) {
  return (hostname, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'object' && options ? options : {};
    Promise.resolve()
      .then(() => (isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : resolve(hostname)))
      .then((addrs) => {
        if (!addrs?.length || !addrs.every((a) => isPublicAddress(a.address))) {
          throw Object.assign(new Error('the site resolves to an address that is not public'), { code: 'ENOTPUBLIC' });
        }
        if (opts.all) cb(null, addrs.map((a) => ({ address: a.address, family: a.family })));
        else cb(null, addrs[0].address, addrs[0].family);
      })
      .catch((err) => cb(err));
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', aacute: 'á',
  iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', copy: '©', reg: '®', deg: '°', times: '×' };

const INLINE = 'a|abbr|b|bdi|bdo|cite|code|data|dfn|em|font|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr';

/** Visible text of an HTML page: no scripts or styles, entities decoded, spaces collapsed. */
export function pageText(html) {
  return String(html)
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // Inline tags join text without a space; block tags separate it. Quoted attributes may contain ">".
    .replace(new RegExp(`</?(?:${INLINE})\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi'), '')
    .replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}

const defaultLookup = (host) => dns.lookup(host, { all: true, verbatim: true });

async function checkHost(url, lookup) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return 'not a valid address';
  }
  if (!['http:', 'https:'].includes(u.protocol)) return 'only http and https links can be checked';
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return isPublicAddress(host) ? null : 'the address is not public';
  let addrs;
  try {
    addrs = await lookup(host);
  } catch {
    return 'the site name does not exist';
  }
  if (!addrs.length || !addrs.every((a) => isPublicAddress(a.address))) return 'the site resolves to a private, not public address';
  return null;
}

async function readLimited(res) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
}

/**
 * Opens a web page and returns its visible text.
 * @returns {Promise<{ok: boolean, status?: number, finalUrl?: string, text?: string, reason?: string}>}
 */
/** GET over node:http(s) with the pinned lookup; returns a standard Response (body decompressed). */
function pinnedRequest(url, lookup, headers = PAGE_HEADERS) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(u, {
      method: 'GET',
      agent: false,
      lookup: pinnedLookup(lookup),
      timeout: TIMEOUT_MS,
      // Never for images: they are compressed already, and Wikimedia refuses such requests with "429 too many requests".
      headers: headers === IMAGE_HEADERS ? headers : { ...headers, 'Accept-Encoding': 'gzip, deflate, br' },
    }, (res) => {
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      let stream = res;
      if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v !== undefined && k !== 'content-encoding' && k !== 'content-length') headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      }
      const status = res.statusCode || 500;
      const body = [101, 204, 205, 304].includes(status) ? null : Readable.toWeb(stream);
      resolve(new Response(body, { status: status < 200 ? 500 : status, headers }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
    req.on('error', reject);
    req.end();
  });
}

/** Follows redirects, checking every hop. Returns { res, url } or { reason }. */
async function openPublic(url, { lookup, fetchImpl, headers = PAGE_HEADERS }) {
  const get = fetchImpl
    ? (u) => fetchImpl(u, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers,
    })
    : (u) => pinnedRequest(u, lookup, headers);
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = await checkHost(current, lookup);
    if (problem) return { reason: problem };
    let res;
    try {
      res = await get(current);
    } catch (err) {
      return { reason: err.code === 'ENOTPUBLIC' ? 'the site resolves to an address that is not public' : `could not open the page (${err.name === 'TimeoutError' ? 'timed out' : err.message})` };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      const retryAfter = res.headers.get('retry-after');
      await res.body?.cancel().catch(() => {});
      return { status: res.status, retryAfter, reason: `the page answered HTTP ${res.status}` };
    }
    return { res, url: current };
  }
  return { reason: 'too many redirects' };
}

const PDF_BYTES = 12 * 1024 * 1024;
const PDF_PAGES = 80;

/** The whole body, or null when it is larger than max or stops halfway. */
async function readBytes(res, max) {
  const chunks = [];
  let size = 0;
  try {
    for await (const c of res.body) {
      size += c.length;
      if (size > max) return null;
      chunks.push(c);
    }
  } catch {
    return null;
  }
  return Buffer.concat(chunks);
}

/** The text of the first pages of a PDF, or null (scanned, broken, or the optional PDF reader is not installed). */
async function pdfText(file) {
  let doc;
  try {
    const { getDocumentProxy } = await import('unpdf');
    doc = await getDocumentProxy(new Uint8Array(file), { isEvalSupported: false, verbosity: 0 });
    let out = '';
    for (let n = 1; n <= Math.min(doc.numPages, PDF_PAGES); n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      out += `${items.map((i) => (i.str ?? '') + (i.hasEOL ? ' ' : '')).join('')} `;
    }
    return out.replace(/\s+/g, ' ').trim() || null;
  } catch {
    return null;
  } finally {
    await doc?.destroy?.();
  }
}

export async function fetchPage(url, { lookup = defaultLookup, fetchImpl } = {}) {
  const opened = await openPublic(url, { lookup, fetchImpl });
  if (!opened.res) return { ok: false, ...opened };
  const { res } = opened;
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (type.startsWith('application/pdf')) {
    const file = await readBytes(res, PDF_BYTES);
    const text = file && await pdfText(file);
    if (!text) return { ok: false, status: res.status, reason: 'this PDF is too large or has no readable text; use an HTML page as the source' };
    return { ok: true, status: res.status, finalUrl: opened.url, text };
  }
  if (type && !/text\/html|application\/xhtml|text\/plain/.test(type)) {
    return { ok: false, status: res.status, reason: `not a web page (${type.split(';')[0]}); use an HTML page as the source` };
  }
  return { ok: true, status: res.status, finalUrl: opened.url, text: pageText(await readLimited(res)) };
}

/** The HTML of a public page, for reading its licence links. */
export async function fetchHtml(url, { lookup = defaultLookup, fetchImpl } = {}) {
  const opened = await openPublic(url, { lookup, fetchImpl });
  if (!opened.res) return { ok: false, status: opened.status, reason: opened.reason };
  const type = (opened.res.headers.get('content-type') || '').toLowerCase();
  if (type && !/text\/html|application\/xhtml/.test(type)) return { ok: false, reason: 'page_url must be the web page that shows the picture and its licence, not the file' };
  return { ok: true, finalUrl: opened.url, html: await readLimited(opened.res) };
}

const isBusy = (status) => status === 429 || status === 503;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const LONGEST_WAIT = 45; // seconds with the time in the queue; AI apps stop waiting for a tool after about a minute
const QUEUE_TIME = 35000;
const GAP = 7000; // between two images of Wikimedia: programs without contact details get about 10 requests a minute
const lastImage = new Map();

/**
 * Downloads a public image file, one at a time per host, as image hosts such as Wikimedia ask. A "too busy" answer is
 * tried twice more after at least the wait the host asks for; after that the host is left alone until it may be asked again.
 * @returns {Promise<{ok, data?: Buffer, reason?, busy?: boolean, retryIn?: number}>} retryIn in seconds
 */
export function fetchImageFile(url, options = {}) {
  let host;
  try { host = new URL(url).hostname; } catch { return Promise.resolve({ ok: false, reason: 'not a valid address' }); }
  const asked = Date.now();
  const { wait = pause } = options;
  return inTurn(`image ${host}`, async () => {
    const left = busySeconds(url);
    if (left) return { ok: false, busy: true, retryIn: left, reason: 'the image host is busy' };
    if (Date.now() - asked > QUEUE_TIME) return { ok: false, busy: true, queued: true, retryIn: 5, reason: 'other images are still being downloaded' };
    const gap = host.endsWith('.wikimedia.org') ? (lastImage.get(host) ?? 0) + GAP - Date.now() : 0;
    if (gap > 0) await wait(gap);
    try {
      return await downloadImage(url, options, (Date.now() - asked) / 1000);
    } finally {
      lastImage.set(host, Date.now());
    }
  });
}

/** Downloads a public image file (never from this computer or its network). @returns {Promise<{ok, data?: Buffer, reason?}>} */
async function downloadImage(url, { lookup = defaultLookup, fetchImpl, maxBytes = 30 * 1024 * 1024, wait = pause } = {}, waited = 0) {
  let opened = await openPublic(url, { lookup, fetchImpl, headers: IMAGE_HEADERS });
  for (const usual of [7, 15]) {
    if (!isBusy(opened.status)) break;
    const seconds = Math.max(retryAfterSeconds(opened.retryAfter), usual); // "1 second" is often still too soon
    if (waited + seconds > LONGEST_WAIT) break;
    waited += seconds;
    await wait(seconds * 1000);
    opened = await openPublic(url, { lookup, fetchImpl, headers: IMAGE_HEADERS });
  }
  if (isBusy(opened.status)) {
    const retryIn = retryAfterSeconds(opened.retryAfter) || 60;
    if (retryIn > 10) markBusy(url, retryIn); // a short wait is for this image only: the next ones may work
    return { ok: false, reason: opened.reason, busy: true, retryIn };
  }
  if (!opened.res) return { ok: false, reason: opened.reason, busy: false };
  const type = (opened.res.headers.get('content-type') || '').toLowerCase();
  if (!/^image\/(jpe?g|png|webp)/.test(type)) return { ok: false, reason: `not a JPG, PNG or WEBP image (${type || 'unknown type'})` };
  const chunks = [];
  let size = 0;
  try {
    for await (const c of opened.res.body) {
      size += c.length;
      if (size > maxBytes) return { ok: false, reason: 'the image file is too large' };
      chunks.push(Buffer.from(c));
    }
  } catch {
    return { ok: false, reason: 'the download stopped halfway' };
  }
  return { ok: true, data: Buffer.concat(chunks), type: type.split(';')[0] };
}
