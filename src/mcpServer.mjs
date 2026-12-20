// Builds one FantasyArticles MCP server (tools, playbook) acting with one site AI key.
// Used by both modes: stdio (local AI apps) and HTTP (ChatGPT and other remote clients).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createClient } from './client.mjs';
import { registerTools } from './tools.mjs';
import { registerPlaybook } from './playbook.mjs';

export const VERSION = '0.3.0';

export const INSTRUCTIONS =
      'Manage FantasyArticles content with the user\'s own key: you can only do what their key and role allow. New posts are drafts. There is no delete. '
      + 'If check_connection fails, tell the user its how_to_fix steps and who can fix them (only the site owner can switch the AI API on); the setup command is: npm run setup -- --site <address> --token <key> --app <app>. '
      + 'First time connected: call start_article with mode setup (or the setup_agent prompt) and check_connection. '
      + 'Before writing any article, call start_article (mode article_of_the_day, or my_article for the user\'s own topic and information) '
      + 'and follow what it returns; get_playbook returns the rules. The same content is in the prompts article_of_the_day / write_my_article '
      + 'and the resources fantasyarticles://playbook…, for apps that show them. '
      + 'Four skills are required before any article: humanizer, find-skills, content-strategy and copywriting. If any is missing, '
      + 'ask the user the Yes/No question from start_article step 0; install them on Yes, and write no article on No. '
      + 'Choose optional skills per article as get_playbook part skills describes; install none of those without the user\'s yes. '
      + 'Use list_categories before create_post or create_category. Upload images first, then pass image_id. '
      + 'Post content is the article body only, an HTML fragment (p, h2, h3, lists, links, images, tables): never a whole page with <html>, <head>, <body>, <header>, <footer> or <h1>. '
      + 'To move posts to another copy of the site, use export_posts_csv and tell the owner to use Admin → Bulk Post Upload. '
      + 'If create_post answers NOT POSTED, the site could not be reached or refused the request: do not retry in a loop; '
      + 'tell the user the post was not published, give them the saved CSV path, and ask them to upload it in '
      + 'Admin → Bulk Post Upload (or paste the article in Admin → Add Post).';

export function createMcpServer({ siteUrl, token, manualDir, remote = false }) {
  const server = new McpServer({ name: 'fantasyarticles', version: VERSION }, { instructions: INSTRUCTIONS });
  const client = createClient({ siteUrl, token });
  registerTools(server, client, { manualDir, remote, siteUrl });
  registerPlaybook(server, { client });
  return server;
}
