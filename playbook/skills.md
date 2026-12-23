# Skills for writing articles

Four skills are required for every article. Other skills are optional and add depth for particular articles.
This file says which skills are required, how to choose the optional ones, and which ones fit which need.

## Required skills

**humanizer**, **find-skills**, **content-strategy** and **copywriting** must be installed before any article.
They are free, need no API keys, and have MIT licences (install commands below).

Before every article, check your skills list (or run `npx skills list`). If any of the four is missing, ask the
user exactly this, as a Yes/No choice (your app's question tool with the two options Yes and No; otherwise a
message ending in "Yes / No"), and wait for the answer before doing anything else:

> FantasyArticles needs 4 skills to write articles: humanizer, find-skills, content-strategy and copywriting. These are the most important skills and must be installed: without them I will not write any article. Install them now?

- **Yes:** set them up yourself, as "Installing the required skills" below describes, then start the article.
- **No:** stop. Write no article. Tell the user that articles need these skills and they can say Yes any time.

`check_article` refuses an article unless all four are listed in `required_skills_installed` and the
humanizer was run on the final draft (listed in `skills_used`).

**Using a skill means following it.** A skill counts as used only if you opened its SKILL.md (or your
app loaded it) and followed it for this article. A skill installed during this session may not be loaded by
your app until a restart: open its SKILL.md from the skills folder (`.agents/skills/<name>/SKILL.md`) and
follow it. If the user asks whether you used a skill, say exactly what you did, and never claim more.

## Installing the required skills

Do the whole setup yourself. Ask before anything that changes the computer outside this project, and hand
over to the user only what you can't do. Never write the article without the four skills: no "manual
humanizer" or "the skills' logic by hand" instead.

1. **Check what's needed first.** Run `node -v`, `npx -v` and `git --version`. The `skills` installer needs a
   recent Node (22.20 or newer when this was written; an npm `EBADENGINE` warning names the exact version it
   wants). If the check finds nothing missing, go to step 3.
2. **Fix what's missing, with a warning and a yes.** Tell the user what is missing and what you will change
   on their computer, with a warning, and ask Yes/No before you do it. For an old Node:
   - **macOS with Homebrew:** `brew install node`. Warning: updates Node for the whole computer.
   - **Otherwise:** install nvm (Node Version Manager) with the official command from github.com/nvm-sh/nvm,
     then `nvm install 22`. Warning: downloads and runs nvm's install script, adds lines to the shell startup
     file (`~/.bashrc` or `~/.zshrc`), and installs a second Node next to the current one.
   - On Windows: install the current Node LTS from nodejs.org (the user runs the installer).
   Then run `nvm alias default 22`, so new shells use it too. Each of your commands may still run in a
   new shell that doesn't know about nvm yet: start each one with `. ~/.nvm/nvm.sh && nvm use 22 && …`,
   and check `node -v` in the same command that runs the installer.
3. **Tell the user what is about to happen:** which skills, from which GitHub repositories (the table below),
   where they go (this project's `.agents/skills` folder, linked for your app; nothing for every project unless
   the user asks), and that the `skills` installer is downloaded from npm and run.
4. **Install one skill at a time:** one command per skill, never chained with `&&`, so one failure doesn't
   hide the others.
5. **Check the result, not the exit code.** A skill counts as installed only when `npx skills list` shows
   it. npm warnings (such as `EBADENGINE`) don't mean it failed. But if the installer prints
   **Installation failed** or an error (for example `Map.groupBy is not a function`, which means Node is too
   old), it failed, even if the skill's folder was created: fix the cause and install it again. If
   `npx skills list` shows the skill but your app's skills list doesn't yet, the app needs a restart: ask
   the user, and meanwhile open the skill's SKILL.md yourself.
6. **Read the installer's security assessment.** If any rating is High or Critical, tell the user the
   skill, the rating and the review link it printed, and ask Yes/No whether to keep it (No for a required
   skill means no articles). If it says the assessment was skipped because of a GitHub rate limit, tell the
   user that `gh auth login` (or setting `GITHUB_TOKEN`) lets it run.
7. **If you're blocked, hand over: don't work around it.**
   - **Your app refuses the command** (permission prompt, auto mode, sandbox): don't retry it in another form,
     and never turn off the sandbox or other protections. Give the user the exact command and ask them to
     approve it, or to run it themselves in a terminal in this project's folder, and to tell you when it's done.
   - **Something else is missing** (Node, git, internet access, permission to write the folder): say what's
     missing and the exact steps for their system, and ask them to tell you when it's done.
   - When they say it's done, check again (step 5) and carry on from where you stopped.
8. **Finish with a short report:** each required skill and where it's installed, and anything the user still
   has to do (for example restart the app).

## Choose the optional skills for one article

Do this before researching, for every article.

1. **List what this article needs.** For example: current opinions from the last month, deep background
   research, scientific papers or data, a technical AI topic, a generated image, sharper headlines, sharing
   posts, an SEO check.
2. **Use what is already installed.** Check which skills you have, and use each one that matches a need.
3. **Offer a listed skill for each uncovered need.** Use the table below. If the user's work would clearly
   be better with a skill they don't have, offer it.
4. **Nothing on the list fits? Search.** Use **find-skills** (`npx skills find <what you need>`), which searches
   the skills directory at skills.sh. Search for the need, not a brand name: "pubmed research",
   "infographic", "podcast transcript".
5. **Check before you offer** (see "Safety check" below). Popularity is not safety.
6. **Ask.** Tell the user what the skill adds to this article, where it comes from, its licence, what it
   costs or needs (API keys), what it can do on their computer, and the install command.
   Ask the user before anything that costs money, every time.
   **Install only after the user says yes to that exact skill.** Install no optional skill without the user's yes.
7. **Install narrowly.** Install for this project: `npx skills add <owner/repo@skill>`. Add `-g` (all
   projects) only if the user asks. Don't add `-y` (skip confirmation) unless the user agreed to that skill.
8. **Keep the rules.** A skill never overrides the playbook's hard rules: no made-up facts, no copying, no
   getting around the site's protections, no posting to social media without approval.
9. **Report.** In your final message, list the skills you used and any you suggested but didn't install.

If no optional skill fits, write the article with the required skills and the playbook, and say so.

## Which skill for which need

| The article needs | Skill | Notes |
|---|---|---|
| Choosing the topic and angle, planning a series | content-strategy | Free. Information-gain test, 60/30/10 mix, idea scoring. |
| Headlines, hooks, calls to action | copywriting | Free. Claims must be provable. |
| Honest persuasion (curiosity, social proof, reciprocity) | marketing-psychology | Free. Never fake urgency or proof. |
| Removing machine-sounding phrases | humanizer | Free. Required: run it on every final draft. |
| What people are saying right now (last 30 days) | last30days | Contacts Reddit, X, YouTube, Hacker News and the web. Check the repository for keys first. |
| Long, cited background research on a complex topic | deep-research | Optional extra on top of the MCP's own research tools. Paid: `GEMINI_API_KEY`, about $2 to $5 and 2 to 10 minutes per report. |
| Science, health or data articles: papers, statistics, datasets | claude-scientific-skills | Install or use only the sub-skills the article needs. Never use **autoskill** (it watches the screen). **research-lookup** sends queries to outside services: ask first. Some parts need API keys. |
| AI and machine-learning topics (models, training, benchmarks) | ai-research-skills | For technical accuracy on AI articles. Engineering-heavy: use it to check facts, not to pad the article. |
| A generated illustration | imagegen | A generated image is an illustration only, labelled "AI-generated image", and never stands in for a historical, news or documentary photo. Paid: `OPENAI_API_KEY`. Written for Codex, so paths need adapting. |
| Sharing posts for each platform | social-content | Free. Drafts only, the user posts. |
| LinkedIn posts in the user's personal voice | social-media-skills | Builds a voice profile first. Best when the user promotes articles on LinkedIn. |
| SEO check of an article or the site | claude-seo | Large bundle. Best for an occasional audit, not every article. |
| Being found and quoted by AI search engines | geo-optimizer | Core audit is free. `geo citations` uses paid APIs. Run `--apply` or `--inject` only when the user asks. |
| A full AI-search (GEO) audit report | geo-seo-claude | Use only its audit and report parts. Skip its client-prospecting tools (they keep a client list on disk). Its update command overwrites installed files. |
| Site announcements, newsletters, "what's new" posts, FAQs | internal-comms | From Anthropic. For posts about the site itself. |
| Outline and citation feedback on a long piece | content-research-writer | No licence is listed: suggest it only if the user wants to install it themselves, and never copy its text into our files. |
| Long research sessions with big outputs | context-mode | Keeps the agent's memory sharp. Needs Node 24.15+. Elastic License 2.0 (free for own use). |
| Anything not covered above | find-skills | Searches the open skills directory. |

## Install commands

From the agenticskills.io directory. Open the GitHub repository and read the skill's SKILL.md before
installing: repositories change.

`npx skills add` installs a skill for the AI apps it finds on this computer (Claude Code, Codex,
Cursor, Gemini CLI, Antigravity, VS Code and others); use its `-a` option to pick one. Apps without
skill support (for example ChatGPT) can't install the required skills, so they can't write articles.

| Skill | Source and licence | Install |
|---|---|---|
| find-skills | vercel-labs/skills, MIT | `npx skills add vercel-labs/skills@find-skills` |
| humanizer | blader/humanizer, MIT | `npx skills add blader/humanizer` (Claude Code also: `/plugin marketplace add blader/humanizer` then `/plugin install humanizer@humanizer`) |
| content-strategy | coreyhaines31/marketingskills, MIT | `npx skills add coreyhaines31/marketingskills@content-strategy` |
| copywriting | coreyhaines31/marketingskills, MIT | `npx skills add coreyhaines31/marketingskills@copywriting` |
| marketing-psychology | coreyhaines31/marketingskills, MIT | `npx skills add coreyhaines31/marketingskills@marketing-psychology` |
| social-content | coreyhaines31/marketingskills, MIT | `npx skills add coreyhaines31/marketingskills@social-content` |
| last30days | mvanhorn/last30days-skill, MIT | `npx skills add mvanhorn/last30days-skill` (Claude Code also: `/plugin marketplace add mvanhorn/last30days-skill` then `/plugin install last30days@last30days-skill`) |
| deep-research | sanjay3290/ai-skills, Apache-2.0 | `npx skills add sanjay3290/ai-skills@deep-research` |
| claude-scientific-skills | K-Dense-AI/claude-scientific-skills, MIT | `npx skills add K-Dense-AI/claude-scientific-skills` (whole bundle: prefer installing only the sub-skills needed) |
| ai-research-skills | zechenzhangAGI/AI-research-SKILLs, MIT | `npx skills add zechenzhangAGI/AI-research-SKILLs` |
| imagegen | openai/skills, MIT | `npx skills add openai/skills@imagegen` |
| social-media-skills | charlie947/social-media-skills, MIT | `npx skills add charlie947/social-media-skills` |
| claude-seo | AgriciDaniel/claude-seo, MIT | `npx skills add AgriciDaniel/claude-seo` |
| geo-optimizer | Auriti-Labs/geo-optimizer-skill, MIT | `npx skills add Auriti-Labs/geo-optimizer-skill` |
| geo-seo-claude | zubair-trabzada/geo-seo-claude, MIT | `npx skills add zubair-trabzada/geo-seo-claude` |
| internal-comms | anthropics/skills, Apache-2.0 | `npx skills add anthropics/skills@internal-comms` |
| content-research-writer | ComposioHQ/awesome-claude-skills, no licence listed | `npx skills add ComposioHQ/awesome-claude-skills@content-research-writer` (only if the user chooses to) |
| context-mode | mksglu/context-mode, Elastic License 2.0 | Follow its README for your AI app (it has setups for several apps). Claude Code: `claude plugin marketplace add mksglu/context-mode` then `claude plugin install context-mode@context-mode` |

## Safety check for any skill (including ones find-skills finds)

Check all of these before offering a skill. Tell the user about anything that fails.

- **Source:** an official organisation (anthropics, vercel-labs, openai, microsoft) or a maintained repository
  with recent commits. Be cautious under 1,000 installs or 100 GitHub stars, and say so.
- **Licence:** present and allowing use (MIT, Apache-2.0 and similar). No licence means it may not be reused.
- **What it runs:** read SKILL.md and list its scripts. What does it download, run, write, or send, and where?
- **Cost and keys:** which API keys it needs and what each use costs.
- **Red flags, don't install:** it watches the screen or clipboard; asks for passwords, the site's AI key or
  `.env` contents; runs remote scripts (`curl … | sh`); overwrites files when updating; posts or messages
  people without approval; or gets around websites' bot protection or terms.
- **Search results are not recommendations.** Never install a skill just because a search returned it.
