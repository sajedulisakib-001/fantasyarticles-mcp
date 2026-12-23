// Free services limit how fast one computer may ask. Requests to the same service go one after another, and a "too busy"
// answer is tried once more after the wait the service asks for (at most 10 seconds).
const queues = new Map();
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** @returns {Promise<Response>} the answer; a second "too busy" is returned as it is */
export async function politeFetch(url, options, { fetchImpl = fetch, timeout = 20000, wait = pause } = {}) {
  // en., bn. … wikipedia and commons share one limit.
  const service = new URL(url).hostname.split('.').slice(-2).join('.').replace('wikimedia.org', 'wikipedia.org');
  const before = queues.get(service) || Promise.resolve();
  const mine = before.then(async () => {
    const ask = () => fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeout) });
    const res = await ask();
    if (res.status !== 429 && res.status !== 503) return res;
    const seconds = Number(res.headers.get('retry-after'));
    if (seconds > 10) return res; // asking again so soon would only add to the load
    await wait((seconds > 0 ? seconds : 3) * 1000);
    return ask();
  });
  const settled = mine.catch(() => {});
  queues.set(service, settled);
  settled.then(() => { if (queues.get(service) === settled) queues.delete(service); });
  return mine;
}
