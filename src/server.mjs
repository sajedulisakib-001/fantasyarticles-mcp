#!/usr/bin/env node
// FantasyArticles MCP server (stdio). Needs AI_API_TOKEN; the site address comes from app.baseURL in the site's .env.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createClient } from './client.mjs';
import { registerTools } from './tools.mjs';
import { registerPlaybook } from './playbook.mjs';
import { resolveSiteUrl } from './config.mjs';

let siteUrl;
try {
  siteUrl = resolveSiteUrl(process.env).url;
} catch (err) {
  process.stderr.write(`fantasyarticles-mcp: ${err.message}\n`);
  process.exit(1);
}
const token = (process.env.AI_API_TOKEN || '').trim();
if (!token) {
  process.stderr.write('fantasyarticles-mcp: set AI_API_TOKEN in mcp/.env (see mcp/.env.example).\n');
  process.exit(1);
}

const server = new McpServer(
  { name: 'fantasyarticles', version: '0.2.0' },
  {
    instructions:
      'Manage FantasyArticles content. New posts are drafts the owner publishes. There is no delete. '
      + 'First time connected: run the setup_agent prompt (or read fantasyarticles://playbook/setup) and call check_connection. '
      + 'Before writing any article, call get_content_insights and follow fantasyarticles://playbook '
      + '(the article_of_the_day prompt runs the whole workflow; write_my_article builds an article from the user\'s own topic and information). '
      + 'Choose skills per article as fantasyarticles://playbook/skills describes; install none without the user\'s yes. '
      + 'Use list_categories before create_post or create_category. Upload images first, then pass image_id. '
      + 'To move posts to another copy of the site, use export_posts_csv and tell the owner to use Admin → Bulk Post Upload. '
      + 'If create_post answers NOT POSTED, the site could not be reached or refused the request: do not retry in a loop; '
      + 'tell the user the post was not published, give them the saved CSV path, and ask them to upload it in '
      + 'Admin → Bulk Post Upload (or paste the article in Admin → Add Post).',
  },
);

const manualDir = (process.env.MANUAL_POST_DIR || '').trim() || undefined;
registerTools(server, createClient({ siteUrl, token }), { manualDir });
registerPlaybook(server);
await server.connect(new StdioServerTransport());
