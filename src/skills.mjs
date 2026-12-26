// The skills every article needs. They come with this server (skills/<name>, unchanged, with their MIT licences), so nobody installs them.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const REQUIRED_SKILLS = ['humanizer', 'find-skills', 'content-strategy', 'copywriting'];

/** What every text says about them (the playbook files quote it word for word). */
export const SKILLS_RULE = 'The four required skills (humanizer, find-skills, content-strategy and copywriting) come with this MCP: never ask the user to install them. '
  + 'If your app doesn\'t show one, read it with get_playbook, part "humanizer", "find-skills", "content-strategy" or "copywriting".';

/** Where a skill that comes with the server is. */
export const skillFile = (name) => fileURLToPath(new URL(`../skills/${name}/SKILL.md`, import.meta.url));

/** A skill's plain name from how an agent may write it: "blader/humanizer", "vercel-labs/skills@find-skills", "fantasyarticles:humanizer". */
export function skillName(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return s.slice(Math.max(s.lastIndexOf('@'), s.lastIndexOf('/'), s.lastIndexOf(':')) + 1);
}

/** Required skills whose file is gone (a broken installation of this server). */
export const missingSkillFiles = () => REQUIRED_SKILLS.filter((n) => !existsSync(skillFile(n)));
