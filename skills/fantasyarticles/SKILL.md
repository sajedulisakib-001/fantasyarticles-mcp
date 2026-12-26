---
name: fantasyarticles
description: Use whenever the user asks for anything from FantasyArticles (write or post an article, article of the day, drafts, categories, images, pictures for Facebook or Instagram, check the connection), also when the fantasyarticles tools are missing or not answering.
---

# FantasyArticles MCP

1. Start with the `check_connection` tool, and with `start_article` before any article. Follow what they return.
2. If `check_connection` says NOT SET UP YET, give the user its steps. They enter their AI key themselves, never in the chat.
3. If the tools are missing, the plugin is off or still installing its packages (the first start takes about a minute).
   Ask the user to reload the plugin or restart the app, then try again. Node.js 20 or newer must be installed.
4. Never do the work without the tools instead.
5. Before any article: `start_article`, then `next_step` again and again until `save_article` says DRAFT SAVED. An article is finished only when save_article says DRAFT SAVED. The user's request for an article includes saving it as a draft on their site: never ask whether to save it, and never write the article into a file instead.
   Is there already an article in a file? `import_article` takes it into the notebook.
