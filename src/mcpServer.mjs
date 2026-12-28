// Builds one FantasyArticles MCP server (tools, playbook) acting with one site AI key.
// Used by both modes: stdio (local AI apps) and HTTP (ChatGPT and other remote clients).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createClient } from './client.mjs';
import { registerTools } from './tools.mjs';
import { registerResearch } from './research.mjs';
import { fetchPage } from './netguard.mjs';
import { registerImageTools } from './imageTools.mjs';
import { useKnowledge } from './knowledge.mjs';
import { registerPlaybook, reportSummary } from './playbook.mjs';
import { acceptTextValues } from './lenient.mjs';
import { RULES } from './rules.mjs';
import { registerSocial } from './social.mjs';
import { isPlugin, pluginSetupCommand } from './env.mjs';
import { isSmall, smallTools } from './small.mjs';
import { latestArticle } from './session.mjs';
import { registerNotebook } from './notebook.mjs';
import { trustOf } from './trust.mjs';
import { createWorkFolder } from './workFolder.mjs';
import { VERSION, MCP_FOLDER, UPDATE_RULE } from './update.mjs';

export { VERSION, MCP_FOLDER };

const BASE_INSTRUCTIONS =
      'Manage FantasyArticles content with the user\'s own key: you can only do what their key and role allow. New posts are drafts. There is no delete. '
      + 'If check_connection fails, tell the user its how_to_fix steps and who can fix them (only the site owner can switch the AI API on); the setup command is: '
      + `${isPlugin() ? pluginSetupCommand('<address>') : 'npm run setup -- --site <address> --app <app>'} `
      + '(the user runs it in a terminal, where it asks for the key). '
      + `${RULES.apiKey.text} ${RULES.noPlaceholders.text} `
      + 'First time connected: call start_article with mode setup (or the setup_agent prompt) and check_connection. '
      + 'Before writing any article, call start_article (mode article_of_the_day, or my_article for the user\'s own topic and information) '
      + 'and do the small step it returns; then call next_step for each next one. The server keeps your quotes, sections and pictures: when your context was cut or you took over from another model, call next_step and go on, never start again. '
      + 'A long answer comes back short with a "kept" note and part numbers [#n]: search_knowledge finds or reads any part word for word, so never call the tool again for it. If you also have the context-mode tools, use ctx_search or ctx_resume for other large output; the article itself is in the notebook. get_playbook returns all the rules (long). The same content is in the prompts article_of_the_day / write_my_article '
      + 'and the resources fantasyarticles://playbook…, for apps that show them. '
      + `${RULES.requiredSkills.text} `
      + `${RULES.savedIsDone.text} ${RULES.workingFolder.text} ${RULES.effort.text} ${RULES.paid.text} `
      + `${RULES.reportOnly.text} ${RULES.checkedOnly.text} ${RULES.noOwnCsv.text} When the site can't be reached, `
      + 'upload_image keeps the image, check_article still works, and create_post saves a CSV. '
      + `Choose optional skills per article as get_playbook part skills describes. ${RULES.optionalSkills.text} `
      + `${RULES.socialTemplate.text} ${RULES.socialApproval.text} `
      + 'Use list_categories before create_post or create_category. Upload images first (find_images, fetch_image, upload_image), then pass image_id and paste the html of the others into the content. '
      + 'Post content is the article body only, an HTML fragment (p, h2, h3, lists, links, images, tables): never a whole page with <html>, <head>, <body>, <header>, <footer> or <h1>. '
      + 'To move posts to another copy of the site, use export_posts_csv and tell the owner to use Admin → Bulk Post Upload. '
      + 'If create_post answers NOT POSTED, the site could not be reached or refused the request: do not retry in a loop; '
      + 'tell the user the post was not published, give them the saved CSV path, and ask them to upload it in '
      + 'Admin → Bulk Post Upload (or paste the article in Admin → Add Post).';

/** The server instructions. On this computer they start with the update rule; a remote server's agents can't update it. */
export const instructionsFor = ({ remote = false } = {}) => (remote ? '' : UPDATE_RULE)
  + (isPlugin() ? BASE_INSTRUCTIONS.replaceAll('npm run setup', 'the setup command') : BASE_INSTRUCTIONS);

export const INSTRUCTIONS = instructionsFor();

/**
 * Some AI apps fill in every optional field, with "" or null for "not used". Where the field doesn't accept that value,
 * it is left out instead of refusing the whole call. A field that accepts "" (to clear something) still gets it.
 */
function ignoreEmptyOptions(server, latest) {
  const check = server.validateToolInput?.bind(server);
  if (!check) return;
  server.validateToolInput = (tool, args, name) => {
    const shape = tool.inputSchema?.shape;
    // A weak model often forgets the id: on the user's own computer there is one article in work, so take that one.
    if (latest && shape?.article_id && !shape.article_id.safeParse(undefined).success && args && typeof args === 'object' && !args.article_id) { const id = latest(); if (id) args = { ...args, article_id: id }; }
    if (!shape || !args || typeof args !== 'object') return check(tool, args, name);
    const used = Object.entries(args).filter(([key, value]) => !((value === '' || value === null) && shape[key]
      && !shape[key].safeParse(value).success && shape[key].safeParse(undefined).success));
    return check(tool, Object.fromEntries(used), name);
  };
}

export function createMcpServer({ siteUrl, token, manualDir, remote = false, folders }) {
  const server = new McpServer({ name: 'fantasyarticles', version: VERSION }, { instructions: instructionsFor({ remote }) });
  if (!remote && isSmall()) smallTools(server);
  useKnowledge(server, { keepAnswers: !remote, note: remote || !isSmall() }); // small mode cuts descriptions to 240: the note would be cut off // after smallTools: the full text is kept before anything is shortened
  acceptTextValues(server);
  const client = createClient({ siteUrl, token });
  ignoreEmptyOptions(server, remote ? null : latestArticle);
  const workFolder = createWorkFolder(server, { folders, saveDir: manualDir });
  const gate = {}; // the notebook fills it: a new article is only accepted after the review
  const { createPost } = registerTools(server, client, { manualDir, remote, siteUrl, workFolder, gate, trust: trustOf });
  registerResearch(server, { fetchPage, remote, trust: trustOf });
  registerImageTools(server, { remote, workFolder });
  registerSocial(server, client, { siteUrl });
  const notebook = registerNotebook(server, { client, siteUrl, createPost, report: reportSummary, gate, trust: trustOf, ...(remote ? {} : { workFolder }) });
  registerPlaybook(server, { client, remote, workFolder, notebook });
  return server;
}
