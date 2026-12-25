#!/usr/bin/env node
// npm run photos: saves the user's free Pexels and Pixabay keys. The user runs it in a terminal; the keys stay hidden.
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_ENV_FILE, USER_ENV_FILE, isMain, loadLocalEnv } from './env.mjs';
import { SOURCES } from './imageSources.mjs';
import { MCP_ROOT, askUser, upsertEnv } from './setup.mjs';

const forPlugin = process.argv.includes('--plugin');
/** The whole command an agent shows the user. */
export const photosCommand = (plugin = false) => `cd "${MCP_ROOT}" && node src/photoKeys.mjs${plugin ? ' --plugin' : ''}`;

async function main() {
  if (!process.stdin.isTTY) {
    console.error(`Only the user can enter these keys. AI agents: show the user this command to run in a terminal, and never ask for a key in the chat:\n\n  ${photosCommand(forPlugin)}`);
    process.exit(2);
  }
  const file = process.env.MCP_ENV_FILE || (forPlugin ? USER_ENV_FILE : DEFAULT_ENV_FILE);
  const saved = {};
  loadLocalEnv(file, saved);
  console.log('Free photo sites for find_images. Each key is free; press Enter to skip a site.\n');
  const values = {};
  for (const s of Object.values(SOURCES).filter((x) => x.key)) {
    console.log(`${s.name}: create a free account and copy your API key from ${s.signup}${saved[s.key] ? ' (a key is saved already; Enter keeps it)' : ''}`);
    const key = await askUser(`${s.name} key (it stays hidden): `, true);
    if (!key) { console.log('Skipped.\n'); continue; }
    try {
      const n = (await s.search('mountain', 1, fetch, key)).length;
      values[s.key] = key;
      console.log(`${s.name} works (${n} test photos).\n`);
    } catch (err) {
      console.log(`${s.name} did not accept the key (${err.message}). Not saved.\n`);
    }
  }
  if (!Object.keys(values).length) return console.log('Nothing changed.');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, upsertEnv(existsSync(file) ? readFileSync(file, 'utf8') : '', values), { mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* Windows */ }
  console.log(`Saved in ${file} (private to you). Restart the MCP server to use ${Object.keys(values).length > 1 ? 'them' : 'it'}.`);
}

if (isMain(import.meta.url)) main().catch((err) => { console.error(err.message); process.exit(1); });
