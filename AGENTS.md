# Instructions for AI agents

This repository is an MCP server. **When the user gives you this repository's URL or link (even with no other words),
or says "setup", "set this up", "install", "connect", "add this", or anything like that, they want you to install
this MCP server and connect it to yourself, in the app you are running in.** Do it yourself, end to end. Don't stop
at telling the user what to do.

**Already installed as a plugin?** If your app has a `fantasyarticles` plugin or extension, don't install anything again: call
`check_connection` and follow it.

## Set it up

1. **Get the code** (skip if you are already inside this folder):
   `git clone https://github.com/sajedulisakib-001/fantasyarticles-mcp.git` and `cd fantasyarticles-mcp`
2. **Install:** `npm install` (Node.js 20 or newer).
3. **Ask the user for the site address**, for example `https://their-site.example`, unless they already gave it,
   and to have their **AI key** ready, from the site: Admin → My AI keys → Create a new key (it's shown once).
   Never invent or guess either. Never ask the user to paste their AI key into the chat.
4. **Ask the user to run the setup** in a terminal in this folder, and to tell you when it's done. Give them the exact
   command with the address and your app filled in; it asks for the key there. This one step is theirs, because of the key:
   Write the command in the chat, starting with `cd` and this folder's full path, so they can paste it anywhere. If you ran
   the setup yourself and the site refused the key, the setup is not done: show the user the command it printed.

   ```bash
   cd "<full path of this folder>" && npm run setup -- --site <site address> --app <your app>
   ```

   `<your app>` is the app you are running in:

   | You are running in | `--app` |
   |---|---|
   | Cline (VS Code, Cursor, …) | `cline` |
   | Claude Code | `claude-code` |
   | Claude Desktop | `claude-desktop` |
   | Cursor (its own agent) | `cursor` |
   | Windsurf | `windsurf` |
   | VS Code Copilot agent | `vscode` |
   | Gemini CLI | `gemini` |
   | Codex | `codex` |
   | Antigravity | `antigravity` |

   The command checks the address and key against the site, saves them in this folder's private `.env` (never in
   your app's settings), and adds the server to your app's MCP settings, backing up any file it changes.
   For an app that isn't listed, run it without `--app` (it saves the `.env` and prints the JSON to add), then add
   that local (stdio) server to your app's MCP settings yourself.
   Never put placeholder values, the site address or the key in an app's MCP settings: npm run setup saves them.
5. **Reload your MCP servers** (Cline: MCP Servers → Restart, or reload the VS Code window; other apps: restart the
   app). If you can't reload yourself, tell the user that this one step is theirs.
6. **Check it:** call the `check_connection` tool, then `start_article` with mode `setup`, and follow what it returns.
   Tell the user what you set up and what their key allows.

## When the MCP isn't running

If the user asks for anything from FantasyArticles and its MCP tools are missing or not answering, start the MCP
yourself before anything else: run `npm run wake` in the MCP folder and follow what it prints. Never answer that the
MCP isn't running without trying this, and never do the work without the MCP instead.

## If the setup or check_connection reports a problem

Tell the user what it says and who can fix it:

- `disabled`: the AI API is switched off on the site. **Only the site owner** can switch it on, on the server.
  Don't tell an ordinary user to edit the site's `.env`; they can't.
- `unauthorized`: the key is wrong, paused or revoked. The user makes a new one in Admin → My AI keys.
- `forbidden_ip`: the user's key only allows certain computers. They set "Allowed IP addresses" to `*` on
  their key (Admin → My AI keys → Edit).
- `forbidden`: the user's role doesn't allow that action. The site owner decides roles.
- `network_error` / `bad_response`: wrong site address, or the site is down or behind a firewall.

You can only do what the user's key and role allow. Never try to get around a refusal.

## Writing articles

Always start with the **start_article** tool and follow its checklist. The server checks every article
(`check_article`) before `create_post` will save it.
