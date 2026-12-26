// The one place for rules and limits that appear in more than one text (server instructions, checklist, playbook,
// setup files, tool descriptions). Code imports them from here. Markdown files quote them word for word, and
// tests/mcp/rules.test.mjs fails when a copy is missing or changed, or when a text contradicts a rule.
import { SKILLS_RULE } from './skills.mjs';

/** What an article must reach. Balanced is the default; the user can ask for more, never less. */
export const EFFORT = {
  balanced: { sources: 5, sites: 4, lookups: 6, kinds: 2, imagesMin: 2, imagesMax: 4 },
  maximum: { sources: 8, sites: 6, lookups: 10, kinds: 3, imagesMin: 4, imagesMax: 6 },
};

/** Every other number the server checks. The playbook must state the same ones. */
export const LIMITS = {
  sources: EFFORT.balanced.sources,
  sites: EFFORT.balanced.sites,
  score: 70,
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
    text: SKILLS_RULE,
    in: ['instructions', 'checklist', 'playbook/skills.md', 'playbook/setup.md'],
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
  readSources: {
    text: 'Open every source you cite with read_source: check_article refuses sources you never opened.',
    in: ['checklist', 'playbook/article-of-the-day.md'],
  },
  numbers: {
    text: 'Every number and date must be on one of your source pages, or be listed in derived_numbers with its working.',
    in: ['checklist', 'playbook/article-of-the-day.md'],
  },
  verifyAll: {
    text: 'Check every fact again before you save: reopen the source, compare the wording, and look for a second source for anything surprising.',
    in: ['checklist', 'playbook/article-of-the-day.md'],
  },
  paid: {
    text: 'Ask the user before anything that costs money, every time.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md', 'playbook/skills.md', 'playbook/images.md'],
  },
  effort: {
    text: 'The balanced level is the minimum, never a target to stop at. When the user asks for more sources or for as much as possible, start with effort "maximum" or min_sources.',
    in: ['instructions', 'playbook/article-of-the-day.md'],
  },
  religion: {
    text: 'Never choose a religious topic; mention religion only where a historical or war fact needs it, neutrally and without commentary.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/article-types.md', 'playbook/subjects.md'],
  },
  conflicts: {
    text: 'Wars and conflicts: stay neutral, use sources from each side and an independent one, say who gives each number of victims, and show no graphic images.',
    in: ['checklist', 'playbook/article-types.md'],
  },
  datedFigures: {
    text: 'Every price, rate or market figure needs its date ("as of …") and its source.',
    in: ['checklist', 'playbook/article-types.md'],
  },
  latestFirst: {
    text: 'For anything recent, search the last 7 days first, then month by month, with the month and year in the search words, in English and in the languages of the countries concerned.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/article-types.md', 'playbook/your-article.md'],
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
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/images.md'],
  },
  imageLook: {
    text: 'Look at every image before you use it: right subject, right place and time, no watermark; if you are not sure, choose another.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/images.md'],
  },
  generatedImages: {
    text: 'A generated image is an illustration only, labelled "AI-generated image", and never stands in for a historical, news or documentary photo.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/images.md', 'playbook/skills.md'],
  },
  imageDownload: {
    text: 'Never download a web image with curl, wget, a browser or a script: only this MCP\'s image tools may fetch one.',
    in: ['checklist', 'playbook/article-of-the-day.md', 'playbook/images.md'],
  },
  savedIsDone: {
    text: 'An article is finished only when save_article says DRAFT SAVED. The user\'s request for an article includes saving it as a draft on their site: never ask whether to save it, and never write the article into a file instead.',
    in: ['instructions', 'playbook/article-of-the-day.md', 'playbook/your-article.md'],
  },
  reportOnly: {
    text: 'Report only file paths, ids, links and skills that a tool returned or confirmed.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md', 'playbook/your-article.md'],
  },
  noPlaceholders: {
    text: 'Never put placeholder values, the site address or the key in an app\'s MCP settings: npm run setup saves them.',
    in: ['instructions', 'AGENTS.md'],
  },
  noOwnCsv: {
    text: 'Never write a CSV file for posts yourself: only create_post and export_posts_csv make files that carry the images.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md'],
  },
  checkedOnly: {
    text: 'Never give the user article text to publish by hand unless check_article passed it.',
    in: ['instructions', 'checklist', 'playbook/article-of-the-day.md'],
  },
  socialTemplate: {
    text: 'The website draws every picture for Facebook and Instagram in its own fixed template: use create_social_image, never another image tool, design or format.',
    in: ['instructions', 'playbook/article-of-the-day.md'],
  },
  socialApproval: {
    text: 'Publish on Facebook or Instagram only after the user saw exactly this picture and its caption and clearly said yes; ask again for every picture.',
    in: ['instructions', 'playbook/article-of-the-day.md'],
  },
  workingFolder: {
    text: 'Stay in the working folder: never open, list or search any other place on this device (home folder, Desktop, Documents, Downloads, other projects, browser or app data), with any tool or command. '
      + 'The only exceptions are the installed skills you use and this MCP\'s own commands. If something outside is needed, ask the user to copy it into the working folder.',
    in: ['instructions', 'playbook/article-of-the-day.md'],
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
  { rule: 'socialApproval', pattern: /never post to social media yourself/i },
  { rule: 'images', pattern: /images are added from public URLs/i },
];
