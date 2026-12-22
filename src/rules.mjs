// The one place for rules and limits that appear in more than one text (server instructions, checklist, playbook,
// setup files, tool descriptions). Code imports them from here. Markdown files quote them word for word, and
// tests/mcp/rules.test.mjs fails when a copy is missing or changed, or when a text contradicts a rule.
import { REQUIRED_SKILLS_QUESTION } from './skills.mjs';

/** Every number the server checks. The playbook must state the same ones. */
export const LIMITS = {
  sources: 3,
  sites: 3,
  historySources: 4,
  historyYears: 3,
  words: 500,
  sections: 3,
  internalLinks: 2,
  tagsMin: 3,
  tagsMax: 6,
  metaDescriptionMin: 50,
  metaDescriptionMax: 200,
};

/** Files every AI app reads first; all carry the same setup rule. */
export const SETUP_FILES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursor/rules/setup.mdc',
  '.windsurfrules', '.clinerules', '.roo/rules/setup.md', '.continue/rules/setup.md', 'llms.txt'];

/** id → the exact wording, and every place that must carry it ("instructions" and "checklist" are built in code). */
export const RULES = {
  requiredSkills: {
    text: REQUIRED_SKILLS_QUESTION,
    in: ['checklist', 'playbook/skills.md', 'playbook/setup.md'],
  },
  optionalSkills: {
    text: 'Install no optional skill without the user\'s yes.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md', 'playbook/skills.md'],
  },
  skillUsed: {
    text: 'A skill counts as used only if you opened its SKILL.md (or your app loaded it) and followed it for this article.',
    in: ['checklist', 'playbook/skills.md'],
  },
  topicOrder: {
    text: 'Choose the topic from what people search for and talk about now; the reader report only breaks ties and warns about repeats.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/subjects.md'],
  },
  neverInvent: {
    text: 'Never invent facts, numbers, quotes, people or links.',
    in: ['checklist', 'playbook/article-of-the-day.md'],
  },
  ownExperience: {
    text: 'The user\'s own experience needs no source, but the article must say it is theirs.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/article-types.md', 'playbook/your-article.md'],
  },
  images: {
    text: 'Images come only from find_images, from the user, or from an image tool the user chose: never copy one from another web page.',
    in: ['checklist', 'playbook/article-of-the-day.md'],
  },
  imageDownload: {
    text: 'Never download a web image with curl, wget, a browser or a script: only this MCP\'s image tools may fetch one.',
    in: ['checklist', 'playbook/article-of-the-day.md'],
  },
  reportOnly: {
    text: 'Report only file paths, ids, links and skills that a tool returned or confirmed.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md', 'playbook/your-article.md'],
  },
  noPlaceholders: {
    text: 'Never put placeholder values, the site address or the key in an app\'s MCP settings: npm run setup saves them.',
    in: ['instructions', 'AGENTS.md'],
  },
  checkedOnly: {
    text: 'Never give the user article text to publish by hand unless check_article passed it.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md'],
  },
  apiKey: {
    text: 'Never ask the user to paste their AI key into the chat.',
    in: ['instructions', 'playbook/setup.md', ...SETUP_FILES],
  },
};

/** Wordings that contradict a rule above. No agent-facing text may contain them. */
export const CONTRADICTIONS = [
  { rule: 'topicOrder', pattern: /choos\w* (?:the|a) topic from (?:the|what readers|content)|start from the report|picks the topic from what readers|choose from the content report/i },
  { rule: 'requiredSkills', pattern: /if (?:the )?humanizer (?:skill )?is installed|on every draft if installed|find-skills\*{0,2}[^.\n]{0,60}, or, without/i },
  { rule: 'apiKey', pattern: /ask the user for (?:the|their) (?:site address and (?:their|the user's) (?:AI )?key|AI key)|site address and the user's AI key/i },
  { rule: 'images', pattern: /images are added from public URLs/i },
];
