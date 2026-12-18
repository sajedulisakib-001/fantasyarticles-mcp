// Builds one FantasyArticles MCP server (tools, playbook) acting with one site AI key.
// Used by both modes: stdio (local AI apps) and HTTP (ChatGPT and other remote clients).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createClient } from './client.mjs';
import { registerTools } from './tools.mjs';
import { registerPlaybook } from './playbook.mjs';

export const VERSION = '0.3.0';

export const INSTRUCTIONS =
      'Manage FantasyArticles content. New posts are drafts the owner publishes. There is no delete. '
      + 'First time connected: call start_article with mode setup (or the setup_agent prompt) and check_connection. '
      + 'Before writing any article, call start_article (mode article_of_the_day, or my_article for the user\'s own topic and information) '
      + 'and follow what it returns; get_playbook returns the rules. The same content is in the prompts article_of_the_day / write_my_article '
      + 'and the resources fantasyarticles://playbook…, for apps that show them. '
      + 'Choose skills per article as get_playbook part skills describes; install none without the user\'s yes. '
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
