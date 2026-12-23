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

Four skills are required: **humanizer** (removes machine-sounding writing), **find-skills** (finds a skill
for a particular article later), **content-strategy** (topic and angle) and **copywriting** (titles and hooks).
They are free, need no API keys, and have MIT licences. Without them no article is written.

1. **Check what your app can do.** Can you run shell commands (for `npx skills add`)? Does your app
   have skills or plugins? If not (for example ChatGPT), tell the user that this app can't install the
   required skills, so it can't write FantasyArticles articles, and that an app with skills (Claude Code,
   Codex, Cursor, Gemini CLI, Antigravity, VS Code …) can. Then go to step 3b.
2. **See what is already installed.** Look at your list of available skills (and run `npx skills list`
   if your app supports it). Tell the user which of these are installed: humanizer, find-skills,
   content-strategy, copywriting, marketing-psychology, social-content, last30days.
3. **If any required skill is missing, ask one Yes/No question.** Ask exactly this, as a Yes/No choice (your
   app's question tool with the two options Yes and No; otherwise a message ending in "Yes / No"), and wait
   for the answer:

   > FantasyArticles needs 4 skills to write articles: humanizer, find-skills, content-strategy and copywriting. These are the most important skills and must be installed: without them I will not write any article. Install them now?

4. **Install nothing without the user's clear yes.** **Yes:** set them up yourself, as the skills rules'
   section "Installing the required skills" describes: check node, npx and git first, ask with a warning
   before changing anything outside this project, install one skill at a time (project scope; `-g` only if
   the user wants it for every project), and hand over to the user what your app blocks or can't do.
   **No:** install nothing, and tell the user that no article will be written until they say Yes.
5. **Confirm each install worked:** the skill now appears in `npx skills list` (a folder alone is not
   enough: an install that printed "Installation failed" failed). Never say a skill is installed until you
   have confirmed it, and when the user has done a step for you, check again before you carry on.
6. **Remember** which skills are installed (step 4 below), so every article uses them.

Optional skills from the table are offered only when an article needs them (start_article's SKILLS
step), and installed only after the user's yes. For every article, `check_article` asks which skills you
used and checks that the four required skills are installed.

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
