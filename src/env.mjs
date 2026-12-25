import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** mcp/.env, next to the src folder. */
export const DEFAULT_ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));

/** True when node was started with this file, also through a shortcut (symlink) to its folder. */
export function isMain(url) {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url));
  } catch {
    return false;
  }
}

/** The user's own settings file: a plugin's folder is replaced on every update, this one stays. */
export const USER_ENV_FILE = join(homedir(), '.fantasyarticles', '.env');

/** True when an AI app installed this folder as a plugin (src/plugin.mjs sets it). */
export const isPlugin = (env = process.env) => env.FA_MCP_PLUGIN === '1';

/** The setup command for a plugin: it saves the address and key in USER_ENV_FILE. */
export const pluginSetupCommand = (site = 'https://your-site.example') =>
  `node "${fileURLToPath(new URL('./setup.mjs', import.meta.url))}" --app plugin --site ${site}`;

/**
 * Reads KEY=VALUE lines from the MCP's own .env so an agent's config only needs
 * "node /path/to/src/server.mjs". Values already set (by the agent's config) are kept.
 * Returns false when the file doesn't exist.
 */
export function loadLocalEnv(file = DEFAULT_ENV_FILE, env = process.env) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return false;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2];
    const quoted = value.match(/^(['"])(.*)\1$/);
    value = quoted ? quoted[2] : value.replace(/\s+#.*$/, '').trim();
    if (env[m[1]] === undefined) env[m[1]] = value;
  }
  return true;
}

/** Fills in what is missing from USER_ENV_FILE. The key saved there is only for the site saved there. */
export function loadUserEnv(env = process.env, file = USER_ENV_FILE) {
  const saved = {};
  if (!loadLocalEnv(file, saved)) return false;
  const same = (a, b) => String(a).trim().replace(/\/+$/, '').toLowerCase() === String(b).trim().replace(/\/+$/, '').toLowerCase();
  if (env.SITE_URL !== undefined && saved.SITE_URL !== undefined && !same(env.SITE_URL, saved.SITE_URL)) delete saved.AI_API_TOKEN;
  for (const [k, v] of Object.entries(saved)) if (env[k] === undefined) env[k] = v;
  return true;
}
