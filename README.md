# FantasyArticles MCP server

> **AI agents:** if the user gave you this repository's URL or said "setup" (or anything like it), install this MCP
> server and connect it to yourself now: follow [AGENTS.md](AGENTS.md). In short: `npm install`, ask for
> the site address, then ask the user to run `npm run setup -- --site <address> --app <your app>` in a terminal, where it
> asks for their AI key. Never ask the user to paste their AI key into the chat.

Lets an AI assistant write and manage content on the FantasyArticles site **safely**. It works with
any app that supports MCP: Claude, ChatGPT, Antigravity, Codex, Gemini CLI, Cursor, VS Code (Copilot),
Windsurf and others.

| The AI can | The AI cannot |
|---|---|
| List, search and read posts (site language by default; other languages on request) | Delete anything (there is no delete tool or API route) |
| Create posts — saved as **drafts** for you to publish, **only after the article passed `check_article`** | Publish, unless its key has "Publish posts" (and, without "Manage all posts", your approval setting still applies) |
| Edit a post's title, text, summary, category, tags, image, SEO fields | Change the author, post format or schedule |
| Find openly licensed images, look at them, edit them (crop, light, title) and use several per post, with their credit; or your own / a generated image (local apps) | Use any other web image, or fetch URLs on your machine or private network |
| List, create and rename categories; list and create tags | Move or delete categories |
| Read recent comments (without commenters' email/IP) | Touch users, settings, payments, themes, pages, ads |
| Export posts to a CSV for the live site's **Bulk Post Upload** | Write anything except new `.csv` files and new images in the `fantasyarticles-images` folder |
| Read the shared content report and the article playbook | Change the report (only super admins' keys may add notes) |

Each key belongs to one user and only allows what was ticked on it in **Admin → My AI keys** *and* what that user's role
allows in **Users → Roles & Permissions** (for example, an Author's key only touches the Author's own posts).
All post HTML is cleaned (no scripts, styles or unknown iframes; YouTube/Vimeo embeds allowed),
writes are limited per hour and key, and every API call is logged to `web/writable/logs/ai-api-YYYY-MM-DD.log`
(see **Admin → AI activity**).

## How it fits together

```
AI app ──MCP──▶ src/server.mjs ──HTTPS + your AI key──▶ the site  /api/ai/v1/*  (PHP)
                (your computer)
```

The MCP server runs on **each user's own computer** (Node.js 20+), in their own AI app; the site's server only
provides the AI API. Every user connects with **their own key**, and can only do what that key and their role
on the site allow. ChatGPT works from OpenAI's servers, so it reaches the MCP server through a tunnel
([ChatGPT](#chatgpt) below).

## For AI agents

Read [AGENTS.md](AGENTS.md): set the server up **in your own app**. Ask the user for the site address, then have them
run the setup command in a terminal, where it asks for their key (the key never goes into the chat):

```bash
npm install
npm run setup -- --site https://their-site.example --app <your app>
```

## Install as a plugin (from the GitHub link)

Many AI apps can add this repository as a plugin. You need Node.js 20 or newer on your computer.

| App | How to add it |
|---|---|
| Claude (desktop app) | Add marketplace → `https://github.com/sajedulisakib-001/fantasyarticles-mcp`, then install **fantasyarticles** |
| Claude Code | `/plugin marketplace add sajedulisakib-001/fantasyarticles-mcp`, then `/plugin install fantasyarticles@fantasyarticles` |
| Codex, ChatGPT desktop app | `codex plugin marketplace add sajedulisakib-001/fantasyarticles-mcp`, then install it in the app |
| GitHub Copilot CLI | `copilot plugin install sajedulisakib-001/fantasyarticles-mcp` |
| VS Code | Agent Customizations → Plugins → add → the repository link |
| Gemini CLI | `gemini extensions install https://github.com/sajedulisakib-001/fantasyarticles-mcp` |
| Antigravity | `agy plugin install https://github.com/sajedulisakib-001/fantasyarticles-mcp` |
| Devin Desktop (before: Windsurf), Devin CLI | `devin plugins install sajedulisakib-001/fantasyarticles-mcp` |
| Cursor | A team admin can import the repository as a team marketplace. Everyone else: use the setup command below |
| Cline, Claude Desktop's own MCP list, other apps | No plugins from a link: use the setup command below |

Then give it your site address and AI key: fill in the plugin's settings if your app shows them (Claude, Gemini CLI), or ask
your AI *"check the FantasyArticles connection"* and run the command it shows in a terminal. That command saves them in
`.fantasyarticles/.env` in your home folder, private to you, so a plugin update doesn't remove them. Reload the plugin afterwards.

The app updates the plugin. Use either the plugin or the setup command below in one app, not both, or it has every tool twice.

## Setup (each user)

1. **Get your AI key:** on the site, **Admin → My AI keys → Create a new key**. Tick what the AI may do, enter
   your password, and copy the key (shown only once). Set "Allowed IP addresses" to `*` so it works from your
   computer wherever you are (the key is still required).
2. **Install and connect, one command:**
   ```bash
   npm install
   npm run setup -- --site https://your-site.example --app cline
   ```
   It asks for your key, checks the address and key against the site, saves them in this folder's private `.env` (never in your
   app's settings), and adds the server to your app. Apps: `cline`, `claude-code`, `claude-desktop`, `cursor`,
   `windsurf`, `vscode`, `gemini`, `codex`, `antigravity` (comma-separated for several). Run it without flags in
   a terminal and it asks for what's missing.
3. **Reload your app** (Cline: MCP Servers → Restart; others: restart the app), then ask it:
   *"Check the FantasyArticles connection"*, *"Set up FantasyArticles"*, and later *"Write today's article"*.

**Updating.** Tell your AI *"update the MCP"*, or run this in this folder:

```bash
npm run update
```

It gets the latest version from GitHub, installs its packages and checks that the server starts. Then restart the MCP
server (or your app), because a new version works only after a restart. Your `.env` stays as it is, and files you changed
here are never overwritten: the command stops and names them. The AI also does this once per session, before its first
task. (ChatGPT and other remote apps can't: whoever runs the server updates it.)

Coming from version 1.3.0 or older, run `git checkout main`, `git pull` and `npm install` once; those versions don't have the command yet.

**When the MCP isn't running.** The setup also adds a small `fantasyarticles` skill to your app (all apps except Claude
Desktop), because an agent can't read this server's own rules while it is off. The rule for agents:

If the user asks for anything from FantasyArticles and its MCP tools are missing or not answering, start the MCP
yourself before anything else: run `npm run wake` in the MCP folder and follow what it prints. Never answer that the
MCP isn't running without trying this, and never do the work without the MCP instead.

You can run `npm run wake` yourself too. It only checks and repairs; your app still has to load the server.

The sections below show what the setup writes, if you prefer to do it by hand. Replace
`/path/to/fantasyarticles-mcp` with this folder, and `node` with its full path if your app can't find it.

## Setup (site owner, once)

1. **Switch the AI API on** in the site's own `.env`, on the server. Only the owner can do this:
   ```ini
   AI_API_ENABLED = true
   ```
2. **Choose who may use AI:** in **Users → Roles & Permissions**, tick **AI API keys** for each role that may
   (Super Admin always may). A key can never do more than its owner's role: Add post → posts, images, CSV;
   Manage all posts → other people's posts and publishing without approval; Categories → categories;
   Tags → tags; Comments → reading comments.
3. Super admins see everyone's keys in **Admin → AI settings**, and every AI request in **Admin → AI activity**.

### Cline

`npm run setup -- … --app cline` writes Cline's `cline_mcp_settings.json` (in VS Code's or Cursor's
`globalStorage/saoudrizwan.claude-dev/settings/` folder). By hand, add in Cline → MCP Servers → Configure:

```json
{
  "mcpServers": {
    "fantasyarticles": {
      "command": "node",
      "args": ["/path/to/fantasyarticles-mcp/src/server.mjs"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

### Claude Code

```bash
claude mcp add fantasyarticles -- node /path/to/fantasyarticles-mcp/src/server.mjs
claude mcp list    # should show: fantasyarticles … ✓ Connected
```

### Claude Desktop, Antigravity, Cursor, Windsurf, Gemini CLI

They use the same JSON. Put it in the app's MCP config file:

| App | File |
|---|---|
| Claude Desktop | `claude_desktop_config.json` (Settings → Developer → Edit Config) |
| Antigravity | `mcp_config.json` (Agent panel → … → MCP Servers → Manage MCP Servers → View raw config) |
| Cursor | `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project) |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` (or run `gemini mcp add fantasyarticles node /path/to/fantasyarticles-mcp/src/server.mjs`) |

```json
{
  "mcpServers": {
    "fantasyarticles": {
      "command": "node",
      "args": ["/path/to/fantasyarticles-mcp/src/server.mjs"]
    }
  }
}
```

### Codex (OpenAI's coding agent: CLI, IDE extension and app)

```bash
codex mcp add fantasyarticles -- node /path/to/fantasyarticles-mcp/src/server.mjs
```

or in `~/.codex/config.toml`:

```toml
[mcp_servers.fantasyarticles]
command = "node"
args = ["/path/to/fantasyarticles-mcp/src/server.mjs"]
```

### VS Code (Copilot agent mode)

`.vscode/mcp.json` in your project (or **MCP: Add Server** from the command palette):

```json
{
  "servers": {
    "fantasyarticles": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/fantasyarticles-mcp/src/server.mjs"]
    }
  }
}
```

### Any other MCP app

Add a local (stdio) MCP server with command `node` and argument `/path/to/fantasyarticles-mcp/src/server.mjs`.
App menus and file locations change between versions; if one above differs, look for "MCP servers" in the app's settings.

### ChatGPT

ChatGPT runs on OpenAI's servers and can't start a program on your computer. Instead:

1. **Open a tunnel** that gives this computer's MCP server a public https address, for example with
   [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/):
   ```bash
   cloudflared tunnel --url http://localhost:8787
   ```
   It prints an address like `https://something.trycloudflare.com`. Put it in `.env`:
   `MCP_PUBLIC_URL=https://something.trycloudflare.com`
2. **Start the server in HTTP mode** (second terminal): `npm run http`. It prints the URL to add in ChatGPT.
3. **In ChatGPT** (web): Settings → Apps & Connectors (called Plugins in some versions) → add a custom
   MCP server / connector with the URL `https://something.trycloudflare.com/mcp` and **OAuth** sign-in.
   Your ChatGPT plan must allow custom MCP connectors.
4. ChatGPT opens a FantasyArticles sign-in page: paste your AI key from **Admin → My AI keys**. ChatGPT
   then acts with that key only. The key stays on your computer; ChatGPT never sees it.

Good to know:
- It works only while both commands run. Stop them with Ctrl+C.
- A quick tunnel gets a new address each time: update `MCP_PUBLIC_URL` and the connector. A named
  Cloudflare tunnel keeps one address.
- The HTTP server listens on this computer only (127.0.0.1); the tunnel is the only way in. Each person
  signs in with their own key; sign-ins last until the server restarts.
- Apps connected this way never touch files on your computer: images come only from `find_images`,
  the content report comes from the site, and CSVs (for Bulk Post Upload, or when a post can't be
  delivered) are returned in the chat for you to save, not written to your disk.
- The same HTTP mode works for other apps that connect to remote MCP servers by URL with OAuth.

## What the AI writes about

Every field: technology and AI, science, space and maths, history and how companies started, people who
made history, entertainment, music, games, viral stories (fact-checked), world news explained, sports,
health, money, travel, food, culture and more: the subject map in `playbook/subjects.md`. Each article
has a type with its own rules (`playbook/article-types.md`): history, biography, explainer, news, fact
check, how-to, list, comparison or guide. If no category fits a new article, the AI creates one (as a
subcategory of the closest category, when its key allows it) and tells you.

## How every article is checked

The AI can't save an article until the server has checked it (`check_article`):

- **Real sources:** at least 5 sources from 4 different sites (8 from 6 when you ask for maximum effort). The server opens each page and looks for the
  sentence the AI quotes from it, so made-up facts and links fail. Every source must be linked in the article.
- **Licensed images, several per post:** at least 2 images (4 at maximum effort), each opened and looked at by the AI. They must come from `find_images` (Openverse, Wikimedia Commons, NASA, iNaturalist, the Cleveland Museum of Art, and
  Pexels and Pixabay with your free keys: `npm run photos`), from another website whose open licence `use_web_image` has
  checked (CC0, public domain, CC BY, CC BY-SA; never non-commercial or no-derivatives images) or be your own / a generated image with a
  credit. The credit (title, creator, licence) is saved as the image caption and added under the article
  or in the picture's caption. AI-generated pictures are refused in history, biography, news and fact-check articles.
- **A designed featured image:** with a working folder, `design_featured_image` turns 1 to 3 of these photos into a cover the way a
  magazine art director would: it corrects and colour-grades them as one set, can combine them, and places an optional short headline where
  the photo has room, else on a band beside it, so the subject is never covered. The agent compares up to 4 options and uploads the best.
  Styles: text on the photo, a fade, a side panel, a band, a lens (a round close-up of one detail), a spotlight on the subject, a big
  number from the title, a duotone poster with a serif headline, a print taped on paper, a callout (a ring on the key detail with a
  line to the headline), 2 or 3 photos combined, an inset, and the photo alone.
  The fonts (DM Sans, Libre Baskerville) come with the MCP under the SIL Open Font License (`fonts/OFL.txt`).
- **Skills:** the 4 required skills (humanizer, find-skills, content-strategy, copywriting) are taken from your computer, or from the MCP's copy when one is missing.
  The AI must list the skills it used, including the humanizer on the final draft.
- **The whole internet, for every article:** the AI's own web search comes first, then `news_search` (recent reports from news organisations,
  sorted by country) and `research` (papers, books, archives, data). Wikipedia is never the starting point and doesn't count for recent events.
  Every cited page has to be opened. The server keeps the receipts.
- **Only trusted websites:** the server checks each one: known organisations and newspapers count; for others it asks Wikipedia how many of its
  articles cite the site and, when nobody does, a public register how old the address is (only the website's name is sent). Blogs, social media
  and sites known for false reports are refused; little-known sites don't count toward the number of sources.
- **No country forgotten:** for recent events all over the world, the AI also has to search the regions where nothing was found, and write about
  each country with a report or say why it is left out. The check report lists them.
- **Always saved as a draft:** asking for an article includes saving it on your site. In Claude Code the plugin has two small hooks (`hooks/`):
  they send an agent back that wants to stop while an article of this folder is unfinished (at most three times without any change), and they
  stop it from writing the article into a file instead. They only read the MCP's own notebooks. Other apps get the same rule as text.
- **An article in a file isn't lost:** `import_article` takes a .md, .txt or .html file from the working folder into the notebook, opens its
  links, removes the bad ones, and the normal checks follow.
- **Not a repeat:** when the topic is saved, the server looks for posts on the same topic (drafts too), in other words as well, and the
  agent opens and compares them. Before saving, the finished text is compared with every post whose title looks alike: 20% of the same
  wording or 85% of the same subject matter is refused, and so is a nearly identical title. A different article on a close subject passes.
- **Real numbers:** every number and date must be on a source page, or be worked out from one with the working shown.
- **Quality score:** 0 to 100, at least 70 to pass.
- **Article type rules:** history and biography articles need real dates and a primary or scholarly source; news and fact
  checks must give the date; fact checks need a verdict; health and money articles must say they are not advice.
- **The process itself:** the AI must start with `start_article` (it gets the checklist, the rules and a
  summary of the reader report, plus an ARTICLE ID that `check_article` requires).
- **Structure and style:** at least 3 sections, a Sources heading, an FAQ, links to 2 of our own posts once the
  site has posts, and no machine-sounding phrases ("delve", "rich tapestry" …).
- **SEO fields:** `create_post` requires a summary, a meta description and 3 to 6 tags.
- **Length:** at least 1,500 words for explainers, history, biographies and guides, 1,000 for how-tos, lists and comparisons, 600 for news and fact checks. No post with the same title already on the site.
- **Clear for beginners:** terms are explained where they first appear, explainers and guides have everyday examples, and nothing is said twice.
- **The review (`review_article`):** every statement of the finished article is shown next to lines from the source pages, and a fresh reader says whether they prove it. The server checks the numbers itself and calculates simple sums. It also mixes in wrong statements: a reader who accepts one gets nothing counted, and a model that keeps failing can't finish the review. Then each part is read as a beginner, and unclear wording has to be rewritten.
- **A report for you:** the server (not the writing AI) saves `fantasyarticles-reports/<article>-check-report.html` in the working folder. Open it in a browser: a green, yellow or red verdict in plain words, a 3-minute check that needs no knowledge of the subject, and every fact with a link that opens the source at the right line. It makes mistakes much less likely, not impossible: a source can be wrong itself.

It returns a `verification_id`; `create_post` refuses anything without one, and any change to the article
needs a new check. Pages that only show their text with JavaScript can't be checked: the AI must use another
source for that fact.

### Benchmark

`npm run bench` shows how well an AI writes six fixed topics through this server, and compares versions. It costs money, so it
starts only with `--yes` and a budget. See `bench/README.md`.

### Pictures for Facebook and Instagram

Needs website 3.3.0 or newer, and "Make pictures for Facebook and Instagram" ticked on the key. Say, for example,
"make the Facebook picture for post 120".

- `create_social_image` has the site draw a 1080 × 1080 picture in its own fixed template from an article: the agent only
  chooses the words, the yellow key phrases, the photo and the caption. It sees the finished picture.
- `list_social_images` shows the pictures made and where they were published.
- `publish_social_image` publishes one on the site's own Facebook page and Instagram, only after you saw it and said yes. The key
  needs "Publish pictures on the site's Facebook page and Instagram", which is off by default. A super admin connects the
  accounts once in **Admin → Social media**.

### Image tools

The built-in editor needs no screen, no Python and no account, on Windows, macOS and Linux (x64 or ARM). During setup the AI
also offers other tools, and you choose: Canva or another online editor, a desktop editor such as GIMP (needs a screen), or
image generation with your own key. See `playbook/images.md`. Images inside an article reach the site directly; when the site
is offline they go into the CSV (column `content_image_urls`, site version 3.2.0 or newer).

### Research sources

Free, no keys: Wikipedia, OpenAlex, Crossref, arXiv, PubMed, Open Library, Internet Archive, Wikipedia Current events, Hacker News, GDELT news, World Bank and
European Central Bank rates. Optional keys in the MCP's `.env`:

| Key | Adds | Cost |
|---|---|---|
| `FRED_API_KEY` | US market and economic series (oil, S&P 500 …) | free key |
| `OPENALEX_API_KEY` | a higher daily limit for papers | free key |
| `BRAVE_SEARCH_API_KEY` | `web_search`, a second web search engine | may cost money; the AI asks you first each time |

Search engines without an official API for this (Google, Bing, Yandex, Baidu) are not scraped, and sites that answer with a
bot check are skipped. The server makes invented facts much harder, but no tool can prove that an article is true: read the draft.

## Moving posts with a CSV file

When the AI works on one copy of the site and the posts belong on another (or the AI cannot reach
a site's API), move them with the site's own bulk upload:

1. Ask the AI: *"Export posts 51 and 52 to CSV."* → it writes `~/Downloads/fantasyarticles-export-….csv`.
2. On the live site open **Admin → Bulk Post Upload**, upload the file, choose draft or publish.
3. Read the warnings the AI reports:
   - **category ids** must exist on the live site with the same meaning;
   - images uploaded from a **public URL** come across automatically; images uploaded from a
     local file do not — add those by hand on the live site.
   - text that starts like a spreadsheet formula (`=`, `@`, `+x`, `-x`) gets a `'` in front so the
     file is safe to open in Excel; the warning tells you which post and field.

## Better articles: the content report and the playbook

Every user's AI reads the same **content report**, built from all published articles and how readers
respond to them (views, views in the last 30 days, reactions, comments, saves). It lists the most liked
posts, what's trending, which categories, tags, title words and formats do best, content gaps and old
favourites worth refreshing, plus plain-English recommendations. You can see it in **Admin → AI insights**.

- The numbers are built for a small site: outliers are capped, small groups are pulled toward the
  average and marked low confidence, and a title word only counts if a statistical test says it's
  unlikely to be luck.
- **Editor notes** refine it. Super admins write them on the AI insights page, or their AI adds them with
  `add_insight_note` (the key needs "Add notes to the content report"). Every agent gets the notes with
  the report.
- The report is rebuilt at most once an hour. **Rebuild now** on the page forces it.
- If the AI can't reach the site, click **Download for your AI** and give it the file
  (`get_content_insights` with `file_path`).

The **playbook** (`playbook/`) is the AI's rulebook for one great article a day: find the topic from what people
search for and talk about now (the report only breaks ties), research with real sources, 10 title options, a direct answer near the top, FAQ, sources, links to
your other posts, an edit to remove machine-sounding phrases, an image you may use, then a draft plus
ready-to-post sharing pieces. Ask your AI once to *"set up FantasyArticles"*, then ask for articles in two ways.
Every app gets these as tools (`start_article`, `get_playbook`); apps that show MCP prompts (like Claude) also
list them as **setup_agent**, **article_of_the_day** and **write_my_article**.

- **Article of the day**: the AI finds the topic from current demand and research (you may give a topic), or
- **Your own article**: you give the topic and your own information (facts, notes, links, your experience,
  angle, audience, tone). The AI builds the article from your material, checks your facts, keeps your
  voice, and asks before publishing private details. You can also just say it in chat, e.g.
  *"Write an article about my rooftop garden; here are my notes: …"*.

**Skills.** Every article uses **humanizer**, **find-skills**, **content-strategy** and **copywriting**. The MCP looks for each one on
your computer. The ones you have are used as they are; for each missing one the agent reads the MCP's own copy. Nothing is
installed and no skill appears twice. `check_connection` shows which is which.

The copies are unchanged, under their MIT licences, which stand next to them in `included-skills/`: humanizer by Siqi Chen
(`blader/humanizer`), find-skills by Vercel (`vercel-labs/skills`), content-strategy and copywriting by Corey Haines
(`coreyhaines31/marketingskills`).

For each article the AI also decides which optional skills it needs (`playbook/skills.md` maps needs to skills, such as
recent opinions → last30days, scientific data → claude-scientific-skills, image → imagegen). If none fits, it
searches with **find-skills**. It runs a safety check, tells you the cost and risks, and installs no optional
skill without your yes.

New keys get "Read the content report" automatically. For keys made before, tick it in **Admin → My AI keys
→ Edit**. `check_connection` tells the AI what's missing.

## Privacy: only the working folder

- **The MCP's own tools** open and save files only in the working folder that your AI app names. Pictures, reports and CSV paths anywhere else are refused, also through links and `..`. A whole home folder never counts as a working folder. Without a working folder they use only `Downloads/fantasyarticles-images`. (A new CSV without a path of its own is still saved in `Downloads`; nothing there is read.)
- **Your own photo or a downloaded report:** put it in the working folder first.
- **The agent's other tools** (reading files, terminal commands) belong to your AI app, and no MCP can block them. Every agent gets the rule to stay in the working folder, but only the app can enforce it.
- **Claude Code** can. Run this once in a terminal, in the MCP folder, with the folder you write articles in, then restart Claude Code:

```sh
npm run protect -- "/path/to/your/folder"
```

It refuses reads outside that folder and runs terminal commands in a sandbox (macOS, Linux and WSL2; on Windows itself only the file tools are covered). Some commands, such as `npx`, may then ask you or fail.
- **Other apps:** keep approval on for terminal commands and for files outside the folder, and open only the article folder, never your home folder.

## Models with a small memory (free models, FreeLLMAPI)

The server remembers the article, not the model:

- **`next_step`** gives one small step at a time (about 1,000 tokens at most) and says what is still missing.
- **`read_source`** shows numbered sentences. The agent keeps a sentence by its number (`save_notes`), and the server stores the exact words, so quotes can't be invented or mixed up.
- **`save_section`** takes one section at a time, in HTML or Markdown, and checks it at once. `[source 2]`, `[image 80]` and `[post 31]` become links and pictures.
- **`save_article`** puts everything together, runs the same full check as before and saves the draft.
- The notebook is a private file in `~/.fantasyarticles/articles` for a week. After a restart, a cut context or a switch to another model, the agent calls `next_step` and goes on.
- **Long answers are kept, not lost:** a research, web page or list answer over about 3,900 bytes comes back short, with its main points
  and part numbers, and `search_knowledge` finds or reads any part word for word (typos are fixed, "quoted" words match exactly, and it says
  which words are in nothing kept). Rules and checks (`get_playbook`, `next_step`, the review) always come back whole. Public web material
  is kept for a week as private files in `~/.fantasyarticles/articles/knowledge`; your site's own posts, comments and statistics stay in
  memory only. A hosted (HTTP) server keeps nothing.

With small models also turn on small-context mode, in a terminal in the MCP folder, then restart your AI app. It halves the tool list that the app sends with every message; the checks stay the same:

```sh
npm run small -- on
```

When the context-mode plugin is installed, small-context mode is on by itself, because that plugin cuts long answers. `npm run small -- off` switches it off.

Using FreeLLMAPI? Set `FREELLMAPI_CONTEXT_HANDOFF=on_model_switch` in its settings, choose models that support tools, and leave out models under about 32,000 tokens: your AI app's own instructions can already fill those. The context-mode plugin is a good extra for other large output, but the article doesn't depend on it.

A model with a very large context can still get the whole playbook at once: `start_article` with `full: true`.

## When the AI can't post

If `create_post` can't get the article onto the site (the site is down, a firewall or bot check
answers instead of the API, the key is paused or refused, or the server errors), nothing is lost:

- the MCP saves the article as a CSV in `~/Downloads/fantasyarticles-post-….csv` (set
  `MANUAL_POST_DIR` in `.env` to use another folder);
- the AI is told **NOT POSTED** and is asked to tell you, with the file path, instead of retrying;
- you upload the file in **Admin → Bulk Post Upload** (or paste the article into Admin → Add Post).

If the image itself couldn't be uploaded, its address (or file path) is in the CSV or the AI's message. An image that
was already uploaded to the site that then refused the post isn't in the CSV; add it by hand.
If the site rejects the article itself (`validation_failed`, for example a wrong category id), no CSV is
made: the AI should fix the article and try again.

## Safety checklist for hosting

- Upload only `web/` to hosting — never `mcp/`.
- Set `AI_API_ENABLED = true` only on a site where the AI should write. On any other copy keep it `false` (or leave the
  AI_API lines out); every call then returns 404.

## Tests

```bash
npm test   # the MCP server's own tests; they use a mock site and need no .env
```

The tests for the site itself (AI API, admin pages, security) live with the site, not in this repo.
