// Where the MCP server finds the site's address. There is one place to change it: app.baseURL in the
// site's own .env (web/.env). SITE_URL is only an override, for pointing the AI at a different copy of the site.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_SITE_ENV_FILE = fileURLToPath(new URL('../../web/.env', import.meta.url));

function cleanUrl(value) {
  const v = String(value ?? '').trim();
  if (!/^https?:\/\/[^\s/]+/i.test(v)) return null;
  try {
    const u = new URL(v);
    return `${u.protocol}//${u.host}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** app.baseURL from a CodeIgniter .env file (quotes, comments and CRLF allowed), or null. */
export function readBaseUrl(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  let found = null;
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^\s*app\.baseURL\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[1].trim();
    const q = v.match(/^(['"])(.*)\1/);
    v = q ? q[2] : v.replace(/\s+#.*$/, '');
    found = cleanUrl(v);
  }
  return found;
}

/**
 * @param {Record<string, string|undefined>} env
 * @returns {{url: string, from: string}}
 */
export function resolveSiteUrl(env = process.env) {
  const override = String(env.SITE_URL ?? '').trim();
  if (override) {
    const url = cleanUrl(override);
    if (!url) throw new Error(`SITE_URL is not a valid http(s) address: "${override}". Remove it to use app.baseURL from the site's .env.`);
    return { url, from: 'SITE_URL' };
  }
  const file = String(env.SITE_ENV_FILE ?? '').trim() || DEFAULT_SITE_ENV_FILE;
  const url = readBaseUrl(file);
  if (!url) {
    throw new Error('No site address: set SITE_URL in the MCP\'s .env to your FantasyArticles site address '
      + '(run: npm run setup). On the site owner\'s own computer it can also come from app.baseURL in ' + file + '.');
  }
  return { url, from: file };
}
