# First-time setup for an AI agent

Follow this once, when the FantasyArticles MCP server is first connected, or when the user asks
you to set it up again. It works the same in any AI app (Claude, ChatGPT, Antigravity, Codex,
Gemini, Cursor, VS Code, Windsurf …).

**Tools or prompts.** Everything here is available as tools: `get_playbook` (the rules) and
`start_article` (step-by-step instructions for one article). If your app also shows MCP prompts
and resources, the same content is there too: the prompts `article_of_the_day` and `write_my_article`,
and the resources `fantasyarticles://playbook…` (same text as `get_playbook`). Use whichever your app supports.

## 1. Check the connection

Call `check_connection`.

- **Connected:** note the user name, the key's permissions and the site language it reports.
- **Missing permissions:** writing the article of the day needs `read_content`, `create_posts`,
  `upload_images` and `read_insights`. Tell the user which are missing. They tick them in
  **Admin → My AI keys → Edit**, and their role must allow them (**Users → Roles & Permissions**).
- **Not connected:** show the user the reason `check_connection` gives and the fix it suggests.
  You can still write: posts are saved as CSV files they upload by hand.

Never ask the user to paste their AI key into the chat. It belongs only in the MCP server's
`.env` file, the MCP settings of their AI app, or (for ChatGPT) the MCP server's own sign-in page.

## 2. Read the playbook and the report

1. Read the article-of-the-day rules: `get_playbook` with part `article` (or the resource
   `fantasyarticles://playbook`; get_playbook is the same text).
2. Call `get_content_insights` and give the user a 5-line summary: the most-read posts, the
   strongest categories, content gaps, anything trending, and how much the data can be trusted.

## 3. Set up the skills (do this properly, step by step)

Read the skills rules: `get_playbook` part `skills` (resource `fantasyarticles://playbook/skills`, same text).

Four skills are used for every article: humanizer, find-skills, content-strategy and copywriting. The MCP looks for each one on this computer and has its own copy for each that is missing, so never ask the user to install them. Use the installed skill in your app; read a missing one with get_playbook, part "humanizer", "find-skills", "content-strategy" or "copywriting".

Install nothing without the user's clear yes. When an optional skill was installed, confirm that it really appears in the list of skills
(`npx skills list`, or `npx skills add` again when it failed) before you say so.

Optional skills from the table are offered only when an article needs them (start_article's SKILLS
step), and installed only after the user's yes. For every article, `check_article` asks which skills you
used.

## 3a. Choose the image tool

`check_connection` lists what works on this computer (`machine.image_options`). Tell the user the built-in editor is ready and
free, and ask in one question whether they also want another tool (Canva or another online one, a desktop editor, or image
generation). Offer only what can work here, set up only what they choose, and follow `get_playbook` part `images`.

## 3b. Two ways to ask for an article

Tell the user they can ask in two ways:

- **Article of the day** (`start_article` mode `article_of_the_day`, or the prompt `article_of_the_day`):
  you find the topic from what people search for and talk about now (they may give a topic).
- **Their own article** (`start_article` mode `my_article`, or the prompt `write_my_article`): they give the topic and their own facts, notes, links, experience, angle,
  audience and tone, and you build the article from their material.

Tell the user the site covers every field (technology, AI, science, space, maths, history and how
companies started, people who made history, entertainment, music, gaming, viral stories, sports,
health, money, travel, food and more): `get_playbook` part `subjects`. Each article has a type
(history, biography, explainer, news, fact check, how-to, list, comparison or guide) with its own
rules: part `article_types`.

## 4. Remember the basics

If your app has memory (or project instructions/rules files), save: the site language id, the categories that do best, the user's
preferences (tone, topics to avoid, how often to post) and which skills are installed.
Don't save the API key or anything from `.env` files.

## 5. Daily use

Each day the user wants a post, call `start_article` with mode `article_of_the_day` (or run the
prompt **article_of_the_day**), optionally with a topic, and follow what it returns.
Ask the user how often to post. The report suggests a steady rhythm, for example 3 posts a week.
