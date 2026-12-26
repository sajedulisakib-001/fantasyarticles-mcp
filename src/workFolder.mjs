// The only places on this computer where the MCP's tools may open or save files. The AI app names its working folder
// (MCP "roots"); the agent can't widen it. Everything else on the device is private and refused.
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPlugin } from './env.mjs';
import { MCP_FOLDER } from './update.mjs';

export const IMAGES_FOLDER = 'fantasyarticles-images';
const ROOTS_TTL = 30000;

export const isInside = (folder, path) => {
  const r = relative(folder, path);
  return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r));
};
/** The home folder, anything that contains it (/, /Users, C:\), and system folders are never a working folder. */
export const tooWide = (folder, home = homedir()) => isInside(folder, home) || dirname(folder) === folder || /^[A-Z]:\\Windows(\\|$)/i.test(folder);

/** The real place of a path, with links followed, also when its last parts don't exist yet. */
async function realPlace(path) {
  const rest = [];
  for (let p = resolve(path); ; p = dirname(p)) {
    try {
      return join(await realpath(p), ...rest);
    } catch (err) {
      if (err.code !== 'ENOENT' || dirname(p) === p) throw err;
      rest.unshift(basename(p));
    }
  }
}

/**
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 * @param {{folders?: string[], saveDir?: string}} [options] folders: use these instead of asking the app; saveDir: where files go without a working folder
 */
export function createWorkFolder(server, { folders: fixed, saveDir = join(homedir(), 'Downloads') } = {}) {
  let known = null;

  /** The app's working folders, or [] when it has none that is safe. */
  async function folders() {
    if (known && Date.now() - known.at < ROOTS_TTL) return known.list;
    let named = fixed;
    if (!named && server?.server?.getClientCapabilities?.()?.roots) {
      try {
        const { roots } = await server.server.listRoots(undefined, { timeout: 3000 });
        if (roots.length) named = roots.filter((r) => r.uri.startsWith('file:')).map((r) => fileURLToPath(r.uri));
      } catch { /* the app doesn't answer: use the folder it started the server in */ }
    }
    if (!named) named = isPlugin() && resolve(process.cwd()) === resolve(MCP_FOLDER) ? [] : [process.cwd()];
    const home = await realpath(homedir()).catch(() => homedir());
    const list = [];
    for (const f of named) {
      const real = await realpath(f).catch(() => null);
      if (real && !tooWide(real, home)) list.push(real);
    }
    known = { at: Date.now(), list };
    return list;
  }

  /** The folder the pictures go into. Without a working folder: one folder of our own, and nothing around it. */
  const imagesFolder = async () => {
    const [first] = await folders();
    return first ? (basename(first) === IMAGES_FOLDER ? first : join(first, IMAGES_FOLDER)) : join(saveDir, IMAGES_FOLDER);
  };

  /** The real path of a file the tools may use. Throws for everything outside, without saying whether it exists. */
  async function allow(path) {
    const list = await folders();
    const mine = list.length ? list : [await realPlace(join(saveDir, IMAGES_FOLDER))];
    const real = isAbsolute(path) ? await realPlace(path).catch(() => null) : await realPlace(join(mine[0], path)).catch(() => null);
    if (real && mine.some((f) => isInside(f, real))) return real;
    throw Object.assign(new Error(`outside_working_folder: this tool only opens and saves files in ${mine.join(' or ')}. Everything else on this computer is private: don't look for a way around this. `
      + 'If the user wants this file used, ask them to copy it into that folder.'), { code: 'outside_working_folder' });
  }

  /** Has the user switched on Claude Code's own block (npm run protect) for this folder? null when it is another app or there is no folder. */
  async function claudeCodeProtected() {
    if (server?.server?.getClientVersion?.()?.name !== 'claude-code') return null;
    const [first] = await folders();
    if (!first) return null;
    for (const name of ['settings.json', 'settings.local.json']) {
      try {
        const s = JSON.parse(await readFile(join(first, '.claude', name), 'utf8'));
        if (s.permissions?.blockReadsOutsideWorkingDirectories === true) return true;
      } catch { /* no such file */ }
    }
    return false;
  }
  return { folders, allow, imagesFolder, claudeCodeProtected };
}
