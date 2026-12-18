# FantasyArticles MCP server

Lets an AI assistant (Claude Code, Claude Desktop, or any MCP client) write and manage
content on the FantasyArticles site **safely**:

| The AI can | The AI cannot |
|---|---|
| List, search and read posts (site language by default; other languages on request) | Delete anything (there is no delete tool or API route) |
| Create posts — saved as **drafts** for you to publish | Publish, unless its key has "Publish posts" (and, without "Manage all posts", your approval setting still applies) |
| Edit a post's title, text, summary, category, tags, image, SEO fields | Change the author, post format or schedule |
| Upload featured images (public URL or local file; JPG/PNG/WEBP ≤ 5 MB) | Fetch URLs on your machine or private network |
| List, create and rename categories; list and create tags | Move or delete categories |
| Read recent comments (without commenters' email/IP) | Touch users, settings, payments, themes, pages, ads |
| Export posts to a CSV for the live site's **Bulk Post Upload** | Write anything except new `.csv` files |
| Read the shared content report and the article playbook | Change the report (only super admins' keys may add notes) |

Each key belongs to one user and only allows what was ticked on it in **Admin → My AI keys** *and* what that user's role
allows in **Users → Roles & Permissions** (for example, an Author's key only touches the Author's own posts).
All post HTML is cleaned (no scripts, styles or unknown iframes; YouTube/Vimeo embeds allowed),
writes are limited per hour and key, and every API call is logged to `web/writable/logs/ai-api-YYYY-MM-DD.log`
(see **Admin → AI activity**).

## How it fits together

```
Claude ──MCP (stdio)──▶ mcp/src/server.mjs ──HTTPS + token──▶ web/  /api/ai/v1/*  (PHP, CodeIgniter)
   (your computer)          (your computer)                      (your local site)
```

The MCP server runs on **your computer** (Node.js 20+). The hosting only ever needs the PHP site.

## Setup (local site)

1. **Switch the API on** in `web/.env` (this switch can only be changed in the file):
   ```ini
   AI_API_ENABLED = true
   ```
2. **Allow keys for a role**: in **Users → Roles & Permissions**, tick **AI API keys** for each role that may
   use AI (Super Admin always may). A key can never do more than its owner's role:
   Add post → posts, images, CSV; Manage all posts → other people's posts and publishing without approval;
   Categories → categories; Tags → tags; Comments → reading comments.
   **Create a key**: open **Admin → My AI keys → Create a new key**, tick what the AI may do, enter your
   password and copy the key it shows (shown only once). Then copy `mcp/.env.example` to `mcp/.env` and set
   `AI_API_TOKEN=<the key>`. The site's address is **not** set here: the MCP server reads `app.baseURL` from
   `web/.env`, so a new domain is changed in that one place (then restart your AI app).
   - Pause, revoke or change your keys on the same page. Super admins see everyone's keys in **Admin → AI settings**.
   - The older single key in `web/.env` (`AI_API_TOKEN`, `AI_API_USER_ID`, …) still works and also follows
     its user's role. Remove `AI_API_TOKEN` from `web/.env` once you use a key from My AI keys.
3. **Install**: `cd mcp && npm install`
4. **Connect Claude Code** (the token stays in `mcp/.env`, not in Claude's config):
   ```bash
   claude mcp add fantasyarticles -- node --env-file=/path/to/fantasyarticles-mcp/.env /path/to/fantasyarticles-mcp/src/server.mjs
   claude mcp list    # should show: fantasyarticles … ✓ Connected
   ```
   **Claude Desktop** (`claude_desktop_config.json`):
   ```json
   {
     "mcpServers": {
       "fantasyarticles": {
         "command": "node",
         "args": ["--env-file=/path/to/fantasyarticles-mcp/.env",
                  "/path/to/fantasyarticles-mcp/src/server.mjs"]
       }
     }
   }
   ```
5. Ask Claude something like: *"List the categories, then write a draft post about octopus
   intelligence in Science, with a featured image from <public image URL>."*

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

The **playbook** (`mcp/playbook/`) is the AI's rulebook for one great article a day: choose the topic from the
report, research with real sources, 10 title options, a direct answer near the top, FAQ, sources, links to
your other posts, an edit to remove machine-sounding phrases, an image you may use, then a draft plus
ready-to-post sharing pieces. In Claude, run the prompt **setup_agent** once, then either:

- **article_of_the_day**: the AI picks the topic from what readers like (you may give a topic), or
- **write_my_article**: you give the topic and your own information (facts, notes, links, your experience,
  angle, audience, tone). The AI builds the article from your material, checks your facts, keeps your
  voice, and asks before publishing private details. You can also just say it in chat, e.g.
  *"Write an article about my rooftop garden; here are my notes: …"*.

For each article the AI decides which skills it needs (`mcp/playbook/skills.md` maps needs to skills, such as
recent opinions → last30days, scientific data → claude-scientific-skills, image → imagegen). If none fits, it
searches with **find-skills**. It runs a safety check, tells you the cost and risks, and installs nothing
without your yes.

New keys get "Read the content report" automatically. For keys made before, tick it in **Admin → My AI keys
→ Edit**. `check_connection` tells the AI what's missing.

## When the AI can't post

If `create_post` can't get the article onto the site (the site is down, a firewall or bot check
answers instead of the API, the key is paused or refused, or the server errors), nothing is lost:

- the MCP saves the article as a CSV in `~/Downloads/fantasyarticles-post-….csv` (set
  `MANUAL_POST_DIR` in `.env` to use another folder);
- the AI is told **NOT POSTED** and is asked to tell you, with the file path, instead of retrying;
- you upload the file in **Admin → Bulk Post Upload** (or paste the article into Admin → Add Post).

A featured image uploaded only to the site that refused the post isn't in the CSV; add it by hand.
If the site rejects the article itself (`validation_failed`, for example a wrong category id), no CSV is
made: the AI should fix the article and try again.

## Safety checklist for hosting

- Upload only `web/` to hosting — never `mcp/`.
- In the **live** `.env`, keep `AI_API_ENABLED = false` (or leave the AI_API lines out).
- To switch the API off locally, set `AI_API_ENABLED = false`; every call then returns 404.

## Tests

```bash
npm test   # the MCP server's own tests; they use a mock site and need no .env
```

The tests for the site itself (AI API, admin pages, security) live with the site, not in this repo.
