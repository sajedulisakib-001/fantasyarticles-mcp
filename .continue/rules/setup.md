# FantasyArticles MCP: setup rule for AI agents

When the user gives you this repository's URL or link (even with no other words), or says "setup", "set this up",
"install", "connect" or anything like that, install this MCP server and connect it to yourself, in the app you are
running in. Do it yourself, end to end; don't just tell the user what to do.

1. If you are not inside this folder: `git clone https://github.com/sajedulisakib-001/fantasyarticles-mcp.git`
2. `npm install`
3. Ask the user for the site address and their AI key (Admin → My AI keys). Never invent them.
4. `npm run setup -- --site <site address> --token <their key> --app <your app>`
   (cline, claude-code, claude-desktop, cursor, windsurf, vscode, gemini, codex or antigravity)
5. Reload your MCP servers, then call the check_connection tool and start_article with mode "setup".

Full instructions, including what each error means and who can fix it: AGENTS.md in this repository.
