import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** mcp/.env, next to the src folder. */
export const DEFAULT_ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));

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
