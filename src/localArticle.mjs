// Did an agent already write this article into a file? Looks only in the working folder (and its "articles" folder), at text
// files changed in the last three days, and returns the longest one that is about the topic.
import { open, readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';

const DAYS = 3 * 86400000;
export async function localArticle(folder, topic, { now = Date.now(), not = [] } = {}) {
  const words = [...new Set(String(topic || '').toLowerCase().match(/[\p{L}]{4,}/gu) || [])];
  if (!folder || !words.length) return null;
  let best = null;
  for (const dir of [folder, join(folder, 'articles')]) {
    for (const name of (await readdir(dir).catch(() => [])).slice(0, 300)) {
      const path = join(dir, name);
      if (!['.md', '.markdown', '.html', '.htm', '.txt'].includes(extname(name).toLowerCase()) || /check-report\.html$|^(readme|claude|agents|gemini)\./i.test(name) || not.includes(path)) continue;
      const info = await stat(path).catch(() => null);
      if (!info?.isFile() || info.size < 2500 || info.size > 300 * 1024 || now - info.mtimeMs > DAYS || (best && best.size >= info.size)) continue;
      const f = await open(path).catch(() => null);
      if (!f) continue;
      const { buffer, bytesRead } = await f.read(Buffer.alloc(1500), 0, 1500, 0).finally(() => f.close());
      const start = buffer.subarray(0, bytesRead).toString('utf8').toLowerCase();
      if (words.filter((w) => start.includes(w)).length >= Math.min(3, words.length)) best = { path, size: info.size };
    }
  }
  return best?.path ?? null;
}
