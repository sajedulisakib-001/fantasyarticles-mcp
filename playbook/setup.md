# First-time setup for an AI agent

Follow this once, when the FantasyArticles MCP server is first connected, or when the user asks
you to set it up again.

## 1. Check the connection

Call `check_connection`.

- **Connected:** note the user name, the key's permissions and the site language it reports.
- **Missing permissions:** writing the article of the day needs `read_content`, `create_posts`,
  `upload_images` and `read_insights`. Tell the user which are missing. They tick them in
  **Admin → My AI keys → Edit**, and their role must allow them (**Users → Roles & Permissions**).
- **Not connected:** show the user the reason `check_connection` gives and the fix it suggests.
  You can still write: posts are saved as CSV files they upload by hand.

Never ask the user to paste their API key into the chat. It belongs only in the MCP server's
`.env` file.

## 2. Read the playbook and the report

1. Read the resource `fantasyarticles://playbook` (the article-of-the-day rules).
2. Call `get_content_insights` and give the user a 5-line summary: the most-read posts, the
   strongest categories, content gaps, anything trending, and how much the data can be trusted.

## 3. Offer optional skills

Read `fantasyarticles://playbook/skills`. Offer the user the free writing skills (humanizer,
content-strategy, copywriting, marketing-psychology, social-content) and **find-skills**, which lets
you find a skill later for a particular article. For each one, say what it adds, whether it costs
money or needs an API key, and give the install command. Mention that other skills from the list are
offered only when an article needs them. **Install nothing without the user's clear yes.** The
playbook works without any of them.

## 3b. Two ways to ask for an article

Tell the user they can ask in two ways:

- **article_of_the_day**: you choose the topic from what readers like (they may give a topic).
- **write_my_article**: they give the topic and their own facts, notes, links, experience, angle,
  audience and tone, and you build the article from their material.

## 4. Remember the basics

If you have memory, save: the site language id, the categories that do best, the user's
preferences (tone, topics to avoid, how often to post) and which optional skills are installed.
Don't save the API key or anything from `.env` files.

## 5. Daily use

Each day the user wants a post, run the prompt **article_of_the_day** (optionally with a topic).
Ask the user how often to post. The report suggests a steady rhythm, for example 3 posts a week.
