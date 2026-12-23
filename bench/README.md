# Benchmark

Six fixed topics (history, science, technology, finance, entertainment, a current conflict), written by an AI agent through
this MCP server. Articles go to a stand-in site in memory: your real site and key are never used.

**It costs money** (your Claude plan or credits), so nothing starts without `--yes` and a budget per article.

```
npm run bench                                               # shows the plan, starts nothing
npm run bench -- --topics science --yes --budget 5          # one article
npm run bench -- --yes --budget 5                           # all six, one after another
npm run bench -- --yes --budget 5 --baseline <results.json> # compare with an older run
```

Needs Claude Code (`claude`, or its path in `CLAUDE_BIN`), signed in, with the four required skills installed.

To measure an older version, check it out in another folder, run `npm install` there, and pass `--server <that folder>`.

Each run gets a folder in `bench/results/` (not in git):

| File | What it is |
|---|---|
| `report.md` | the table, and the comparison with the older run |
| `spot-check.md` | three quotes per article for a person to check, and "would you publish it?" |
| `results.json` | everything, for the next comparison |
| `<topic>/transcript.jsonl` | every step of the agent |

- **Server score:** from `check_article`. The agent is told these rules, so expect it to be high.
- **Judge:** a different model opens up to 4 sources and marks the article, without knowing which version wrote it
  (up to $1 more per article).
- **Counts:** taken from the saved article itself.
- One run per topic is noisy. Repeat before you believe a small difference.

Other options: `--model` (writer, default sonnet), `--judge` (default opus), `--no-judge`, `--minutes` (limit per article, default 40).
