#!/usr/bin/env node
// Small-context mode (npm run small): for models that remember little. The app sends the list of tools with every message,
// so this mode offers only the tools that writing needs, with short descriptions. The checks stay exactly the same.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_ENV_FILE, USER_ENV_FILE, isMain } from './env.mjs';
import { upsertEnv } from './setup.mjs';

export const SMALL_TOOLS = ['update_mcp', 'check_connection', 'start_article', 'next_step', 'save_notes', 'save_section', 'import_article', 'review_article', 'save_article', 'find_trends', 'news_search', 'research', 'read_source',
  'market_data', 'find_images', 'use_web_image', 'fetch_image', 'design_featured_image', 'edit_image', 'upload_image', 'list_posts', 'create_category', 'get_playbook', 'search_knowledge']; // pictures for Facebook and Instagram: in the admin, or with this mode off
export const isSmall = (env = process.env) => /^(1|on|true|yes)$/i.test((env.SMALL_CONTEXT || '').trim());

/** context-mode cuts long answers of every tool, so with it small mode is on unless the user switched it off (SMALL_CONTEXT=off). */
export function smallByDefault(env = process.env, home = homedir()) {
  if ((env.SMALL_CONTEXT || '').trim()) return false;
  const used = [join(home, '.context-mode'), join(home, '.claude', 'plugins', 'cache', 'context-mode')].some((p) => existsSync(p));
  if (used) env.SMALL_CONTEXT = 'on';
  return used;
}

/** The first sentences of a text, up to a length. */
export function firstWords(text, max) {
  const t = String(text ?? '').trim();
  if (t.length <= max) return t;
  const end = Math.max(...['. ', '; ', ': ', '('].map((x) => t.lastIndexOf(x, max)));
  return `${t.slice(0, end > max / 3 ? end : t.lastIndexOf(' ', max)).trim().replace(/[;:,.(]$/, '')}.`;
}

/** Apps and plugins (context-mode) cut a tool's answer above 4,096 bytes, and what is left is useless. So we shorten it ourselves, sensibly. */
export const ANSWER_MAX = 3900;
const size = (t) => Buffer.byteLength(t);
export function cutBytes(text, max = ANSWER_MAX) {
  if (size(text) <= max) return text;
  return `${Buffer.from(text).subarray(0, max - 4).toString('utf8').replace(/\uFFFD+$/, '')}…`;
}
const EXTRA = ['license_url', 'image_url', 'credit', 'more_photos', 'user', 'lang_id', 'created_at', 'doi', 'machine', 'slug', 'summary_html', 'image', 'image_id'];

/** A JSON answer made to fit: extra fields go first, then long texts get shorter, then the ends of the longest lists. */
export function fitAnswer(text, max = ANSWER_MAX) {
  if (size(text) <= max) return text;
  let d;
  try { d = JSON.parse(text); } catch { return cutBytes(text, max); }
  if (!d || typeof d !== 'object') return cutBytes(text, max);
  const walk = (v, fn, depth = 0) => {
    if (!v || typeof v !== 'object') return;
    fn(v, depth);
    Object.values(v).forEach((x) => walk(x, fn, depth + 1));
  };
  walk(d, (o) => { if (!Array.isArray(o)) for (const k of EXTRA) delete o[k]; });
  let left = false;
  const now = () => JSON.stringify(left && !Array.isArray(d) ? { ...d, shortened: 'The rest was left out. Ask a narrower question if you need more.' } : d);
  for (const longest of [240, 160, 110]) {
    if (size(now()) <= max) break;
    walk(d, (o, depth) => { if (depth > 0) for (const [k, v] of Object.entries(o)) if (typeof v === 'string' && v.length > longest && !/url|page|ref/.test(k)) o[k] = `${v.slice(0, longest)}…`; });
  }
  while (size(now()) > max) {
    let long = null;
    walk(d, (o) => { if (Array.isArray(o) && o.length > 1 && (!long || size(JSON.stringify(o)) > size(JSON.stringify(long)))) long = o; });
    if (!long) return cutBytes(now(), max);
    long.pop();
    left = true;
  }
  return now();
}

/** Registers only the writing tools on this server, with short descriptions. */
export function smallTools(server) {
  const register = server.registerTool.bind(server);
  server.registerTool = (name, config, handler) => {
    if (!SMALL_TOOLS.includes(name)) return undefined;
    const inputSchema = Object.fromEntries(Object.entries(config.inputSchema || {}).map(([k, s]) => [k, s.description ? s.describe(firstWords(s.description, 90)) : s]));
    const short = async (...args) => {
      const r = await handler(...args);
      return { ...r, content: r.content.map((c) => (c.type === 'text' ? { ...c, text: fitAnswer(c.text) } : c)) };
    };
    return register(name, { description: firstWords(config.description, 240), inputSchema }, short);
  };
}

function main() {
  const wish = (process.argv[2] || 'on').toLowerCase();
  if (!['on', 'off'].includes(wish)) throw new Error('Use: npm run small -- on   or   npm run small -- off');
  const file = process.env.MCP_ENV_FILE || (process.argv.includes('--plugin') ? USER_ENV_FILE : DEFAULT_ENV_FILE);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, upsertEnv(existsSync(file) ? readFileSync(file, 'utf8') : '', { SMALL_CONTEXT: wish }), { mode: 0o600 });
  console.log(`Small-context mode is ${wish}. Restart the MCP server (or your AI app) to use it.`);
}
if (isMain(import.meta.url)) try { main(); } catch (err) { console.error(err.message); process.exit(1); }
