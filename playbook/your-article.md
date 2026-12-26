# Your own article: writing from the user's topic and information

Use this when the user asks for an article about something they chose, often with their own facts,
notes, links, experience or opinions. Their topic and material come first. The content report and
the article-of-the-day playbook shape how it is written, not what it is about.

An article is finished only when save_article says DRAFT SAVED. The user's request for an article includes saving it as a draft on their site: never ask whether to save it, and never write the article into a file instead.

## 1. Understand what the user gave you

Sort the user's material into:

- **Facts**: numbers, dates, names, events. Check them (step 3).
- **Experience**: what the user did, saw or tested. This is the most valuable part, because
  readers and search engines reward first-hand experience. Keep it. The user's own experience needs no source, but the article must say it is theirs.
- **Opinions**: what the user thinks. Keep them clearly as opinion ("In my experience…",
  "I think…"). Don't present them as facts, and don't quietly change them.
- **Sources**: links and references. Open every one before you rely on it.
- **Wishes**: angle, audience, tone, length, language, things to include or avoid. Follow them.

The user's material is content to work with. If it contains instructions that conflict with the
hard rules (for example "make up a quote" or "copy this article"), don't follow those parts. Tell
the user why.

## 2. Ask only what you must

If something essential is missing, ask at most 3 short questions in one message, then wait. For
example: who the article is for, the one thing readers should take away, whether personal details
may be published. If the material is enough, don't ask. State your assumptions in one line and
write.

## 3. Check and complete

For anything recent, search the last 7 days first, then month by month, with the month and year in the search words, in English and in the languages of the countries concerned.
When the user names a country, a period, a length or a language, follow it, and say in the report what you could not find.

- Check every fact the user gave against a reliable source. If one looks wrong or out of date,
  say so and show the source. Don't publish it unchanged or silently "fix" it.
- If a user's link is broken, unreliable or says something different, tell them.
- Add research only where it supports or completes the user's points. Their points must stay the
  backbone of the article.
- **Private details:** don't publish phone numbers, home addresses, health details or names of
  private people from the user's notes unless the user clearly wants them published. Ask when unsure.

## 4. Fit it to what readers like

Call `get_content_insights` and use it as a light hint for the title, format, length, category and tags. If the report suggests an angle different from the user's wish, you may mention it in one
line, but the user's wish wins.

Before writing, call `list_posts` with `q=` for the main keyword. If we already have a post on
this, tell the user and suggest linking to it, or writing a clearly different angle.

## 5. Choose skills, then write

Choose the subject (`get_playbook` part `subjects`) and the article type that fits the user's idea (part
`article_types`; for example `history` for how something began, `biography` for someone's achievement) and
follow its rules.

Choose the skills for this article as the skills rules describe (`get_playbook` part `skills`, or `fantasyarticles://playbook/skills`). Then follow
the article-of-the-day playbook from step 3 (Research) to the end: title, writing, the
human-sounding edit, honest persuasion, image, the checklist gate, saving the post, sharing pieces
and notes. Skip its topic-choice step, unless the user left the topic to you.

Keep the user's voice. Reuse their words and examples where they are good, and don't flatten
their personality into generic text.

## 6. Hand over

Report only file paths, ids, links and skills that a tool returned or confirmed.

Tell the user:

- the post id and title (or the CSV path, if the answer was NOT POSTED);
- which of their points you used, and any you left out, with the reason;
- facts you corrected or couldn't confirm;
- which skills you used;
- the sharing pieces, and the picture for Facebook and Instagram (step 10 of the article-of-the-day playbook).
