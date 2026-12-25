// Free services limit how fast one computer may ask. Requests to the same service go one after another, and a "too busy"
// answer is tried once more after the wait the service asks for (at most 10 seconds).
const queues = new Map();
const busyUntil = new Map(); // host → when it said it can be asked again
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Seconds until this host may be asked again, or 0. */
export function busySeconds(url, now = Date.now()) {
  const host = new URL(url).hostname;
  const left = Math.ceil(((busyUntil.get(host) ?? 0) - now) / 1000);
  if (left <= 0) busyUntil.delete(host);
  return Math.max(0, left);
}

/** Remembers how long a host asked to be left alone. */
export function markBusy(url, seconds) {
  busyUntil.set(new URL(url).hostname, Date.now() + Math.min(seconds, 86400) * 1000);
}

/** The wait a "too busy" answer asks for, in seconds (a number or a date), or 0. */
export function retryAfterSeconds(value) {
  if (!value) return 0;
  const n = Number(value);
  const seconds = Number.isFinite(n) ? n : (Date.parse(value) - Date.now()) / 1000;
  return seconds > 0 ? Math.ceil(seconds) : 0;
}

/** Runs jobs with the same key one after another. */
export function inTurn(key, job) {
  const mine = (queues.get(key) || Promise.resolve()).then(job);
  const settled = mine.catch(() => {});
  queues.set(key, settled);
  settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return mine;
}

/** @returns {Promise<Response>} the answer; a second "too busy" is returned as it is */
export async function politeFetch(url, options, { fetchImpl = fetch, timeout = 20000, wait = pause } = {}) {
  // en., bn. … wikipedia and commons share one limit.
  const service = new URL(url).hostname.split('.').slice(-2).join('.').replace('wikimedia.org', 'wikipedia.org');
  return inTurn(service, async () => {
    const left = busySeconds(url);
    if (left) return new Response(null, { status: 429, headers: { 'retry-after': String(left) } });
    const ask = () => fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeout) });
    const res = await ask();
    if (res.status !== 429 && res.status !== 503) return res;
    const seconds = retryAfterSeconds(res.headers.get('retry-after'));
    if (seconds > 10) { // asking again so soon would only add to the load
      markBusy(url, seconds);
      return res;
    }
    await wait((seconds > 0 ? seconds : 3) * 1000);
    return ask();
  });
}
