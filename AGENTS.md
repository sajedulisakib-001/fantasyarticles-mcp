# Instructions for AI agents

If a user asks you to set up, install or connect this MCP server, **set it up in your own app yourself**.
Don't stop at telling the user what to do.

## Set it up (one command)

1. Install it: `npm install` in this folder.
2. Ask the user for two things, unless they already gave them. Never invent or guess them:
   - **the site address**, for example `https://their-site.example`;
   - **their AI key**, from the site: Admin → My AI keys → Create a new key (it's shown once).
3. Run the setup for **your own app**:

   ```bash
   npm run setup -- --site <site address> --token <their key> --app <your app>
   ```

   `<your app>` is one of: `cline`, `claude-code`, `claude-desktop`, `cursor`, `windsurf`, `vscode` (Copilot),
   `gemini`, `codex`, `antigravity`. The command checks the address and key against the site, saves them in this
   folder's private `.env` (never in your app's settings), and adds the server to your app's MCP settings
   (backing up any file it changes).
4. Reload your MCP servers (Cline: MCP Servers → Restart, or restart VS Code; other apps: restart the app).
5. Call the **check_connection** tool, then **start_article** with mode `setup`, and follow what it returns.

If your app isn't in the list, run `npm run setup -- --site … --token …` (it saves the `.env`), then add a
local (stdio) MCP server to your app: command = the full path of `node`, argument = the full path of
`src/server.mjs`. The setup prints the exact JSON.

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
