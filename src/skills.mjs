// The skills every article needs. The agent installs them (after one Yes/No question) before any article,
// and check_article refuses an article without them.

export const REQUIRED_SKILLS = ['humanizer', 'find-skills', 'content-strategy', 'copywriting'];

/** The Yes/No question the agent asks when a required skill is missing (the playbook files quote it word for word). */
export const REQUIRED_SKILLS_QUESTION = 'FantasyArticles needs 4 skills to write articles: humanizer, find-skills, content-strategy '
  + 'and copywriting. These are the most important skills and must be installed: without them I will not write any article. '
  + 'Install them now?';

/** A skill's plain name from how an agent may write it: "blader/humanizer", "vercel-labs/skills@find-skills", "Humanizer". */
export function skillName(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return s.slice(Math.max(s.lastIndexOf('@'), s.lastIndexOf('/')) + 1);
}

/** The required skills missing from a list of names. */
export function missingRequiredSkills(names) {
  const have = new Set((names || []).map(skillName));
  return REQUIRED_SKILLS.filter((n) => !have.has(n));
}
