// The skills every article needs. The user's own installed skill always comes first. For each one that is missing on this
// computer the server has a copy (included-skills/<name>, unchanged, with its MIT licence) that agents read with get_playbook.
// The copies are not in skills/, because apps load that folder and would show an installed skill twice.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_SKILLS = ['humanizer', 'find-skills', 'content-strategy', 'copywriting'];

/** What every text says about them (the playbook files quote it word for word). */
export const SKILLS_RULE = 'Four skills are used for every article: humanizer, find-skills, content-strategy and copywriting. The MCP looks for each one on this computer and has its own copy for each that is missing, '
  + 'so never ask the user to install them. Use the installed skill in your app; read a missing one with get_playbook, part "humanizer", "find-skills", "content-strategy" or "copywriting".';

/** Where the server's own copy of a skill is. */
export const skillFile = (name) => fileURLToPath(new URL(`../included-skills/${name}/SKILL.md`, import.meta.url));

/** A skill's plain name from how an agent may write it: "blader/humanizer", "vercel-labs/skills@find-skills", "humanizer:humanizer". */
export function skillName(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return s.slice(Math.max(s.lastIndexOf('@'), s.lastIndexOf('/'), s.lastIndexOf(':')) + 1);
}

/** Copies whose file is gone (a broken installation of this server). */
export const missingSkillFiles = () => REQUIRED_SKILLS.filter((n) => !existsSync(skillFile(n)));

const folders = (dir) => {
  try { return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => join(dir, d.name)); } catch { return []; }
};

/**
 * The required skills that are already installed. Looks only for these four names, in the skills folders of the AI apps
 * (in the working folder and for the whole computer) and in other installed plugins; it never opens a file.
 * @returns {string[]}
 */
export function installedSkills(workFolders = [], home = homedir()) {
  const places = [...workFolders, home].flatMap((f) => ['.claude', '.agents', '.codex', '.cursor', '.gemini', '.copilot'].map((app) => join(f, app, 'skills')));
  // Claude Code plugins: cache/<marketplace>/<plugin>/<version>, with skills/<name> or the skill itself at the top. Our own old versions don't count.
  const plugins = folders(join(home, '.claude', 'plugins', 'cache')).flatMap(folders).filter((p) => basename(p) !== 'fantasyarticles').flatMap((p) => folders(p).map((v) => [basename(p), v]));
  return REQUIRED_SKILLS.filter((s) => places.some((p) => existsSync(join(p, s, 'SKILL.md')))
    || plugins.some(([plugin, v]) => existsSync(join(v, 'skills', s, 'SKILL.md')) || (plugin === s && existsSync(join(v, 'SKILL.md')))));
}

/** One line for the agent: which skill to take from where. */
export function skillsLine(installed) {
  const own = REQUIRED_SKILLS.filter((s) => !installed.includes(s));
  return `Skills, checked one by one: ${installed.length ? `installed here, use them in your app: ${installed.join(', ')}. ` : 'none is installed. '}${own.length ? `Not installed, read the MCP's copy with get_playbook: ${own.join(', ')}. ` : ''}Install nothing.`;
}
