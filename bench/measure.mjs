// Reads what the agent did (its stream-json transcript) and measures the saved article itself, apart from the server's score.
import { pageText } from '../src/netguard.mjs';
import { isStrong } from '../src/quality.mjs';

/** Every tool call with its answer, plus the run's cost, from Claude Code's stream-json output. */
export function readTranscript(raw) {
  const calls = new Map();
  let end = {};
  for (const line of raw.split('\n')) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    if (m.type === 'result') end = m;
    for (const c of Array.isArray(m.message?.content) ? m.message.content : []) {
      if (c.type === 'tool_use') calls.set(c.id, { name: c.name.replace(/^mcp__[^_]+__/, ''), input: c.input || {}, answer: '', error: false });
      if (c.type === 'tool_result' && calls.has(c.tool_use_id)) {
        const call = calls.get(c.tool_use_id);
        call.answer = Array.isArray(c.content) ? c.content.map((x) => x.text || '').join('\n') : String(c.content ?? '');
        call.error = Boolean(c.is_error);
      }
    }
  }
  return { calls: [...calls.values()], cost_usd: end.total_cost_usd ?? null, turns: end.num_turns ?? null, seconds: end.duration_ms ? Math.round(end.duration_ms / 1000) : null };
}

/** Counts taken from the article's HTML only. */
export function measureArticle(content, siteUrl) {
  const own = new URL(siteUrl).host;
  const links = [...content.matchAll(/<a\b[^>]*\bhref="(https?:[^"]+)"/gi)].map((m) => m[1]);
  const outside = [...new Set(links)].filter((l) => { try { return new URL(l).host !== own; } catch { return false; } });
  const text = pageText(content);
  return {
    words: text ? text.split(/\s+/).length : 0,
    sections: (content.match(/<h2\b/gi) || []).length,
    images: (content.match(/<img\b/gi) || []).length,
    outside_links: outside.length,
    outside_sites: new Set(outside.map((l) => new URL(l).host.replace(/^www\./, ''))).size,
  };
}

/** One topic's result. */
export function summarise({ topic, transcript, post, siteUrl }) {
  const t = readTranscript(transcript);
  const checks = t.calls.filter((c) => c.name === 'check_article').map((c) => { try { return { input: c.input, ...JSON.parse(c.answer) }; } catch { return { input: c.input, passed: false, errors: [c.answer.slice(0, 200)] }; } });
  const passed = checks.filter((c) => c.passed).at(-1);
  const count = (names) => t.calls.filter((c) => names.includes(c.name)).length;
  return {
    id: topic.id, topic: topic.topic, saved: Boolean(post), title: post?.title ?? null, content: post?.content ?? null,
    server_score: passed?.quality?.total ?? null, check_tries: checks.length,
    first_errors: checks[0]?.errors ?? [], sources: passed?.input?.sources ?? [],
    strong_sources: passed ? (passed.sources || []).filter((s) => isStrong(s.class)).length : null,
    research_calls: count(['find_trends', 'research', 'market_data', 'read_source', 'WebSearch', 'WebFetch']),
    images_seen: count(['fetch_image']),
    measured: post ? measureArticle(post.content || '', siteUrl) : null,
    cost_usd: t.cost_usd, turns: t.turns, seconds: t.seconds,
  };
}

const show = (v) => (v === null || v === undefined ? '–' : String(v));
const mean = (rows, pick) => { const v = rows.map(pick).filter((x) => typeof x === 'number'); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
const COLUMNS = [['Server score', (r) => r.server_score], ['Judge (of 60)', (r) => r.judge?.total], ['Check tries', (r) => r.check_tries], ['Research calls', (r) => r.research_calls],
  ['Strong sources', (r) => r.strong_sources], ['Words', (r) => r.measured?.words], ['Outside sites', (r) => r.measured?.outside_sites], ['Images in text', (r) => r.measured?.images], ['Cost $', (r) => r.cost_usd]];

/** The table of a run, with an older run beside it when given. */
export function report(run, baseline) {
  const lines = [`# Benchmark: MCP ${run.mcp_version}, writer ${run.model}, judge ${run.judge_model || 'none'}`, '',
    `| Topic | Saved | ${COLUMNS.map((c) => c[0]).join(' | ')} |`, `|---|---|${COLUMNS.map(() => '---').join('|')}|`,
    ...run.results.map((r) => `| ${r.id} | ${r.saved ? 'yes' : 'NO'} | ${COLUMNS.map((c) => show(c[1](r))).join(' | ')} |`),
    `| **Average** | ${run.results.filter((r) => r.saved).length} of ${run.results.length} | ${COLUMNS.map((c) => show(mean(run.results, c[1]))).join(' | ')} |`];
  if (baseline) {
    // Only topics in both runs: otherwise the averages would compare different things.
    const ids = new Set(baseline.results.map((r) => r.id));
    const now = run.results.filter((r) => ids.has(r.id));
    const before = baseline.results.filter((r) => now.some((n) => n.id === r.id));
    lines.push('', `## Against MCP ${baseline.mcp_version} (${now.length} shared topic(s))`, '', '| Average | Before | Now |', '|---|---|---|',
      `| Saved | ${before.filter((r) => r.saved).length} | ${now.filter((r) => r.saved).length} |`,
      ...COLUMNS.map((c) => `| ${c[0]} | ${show(mean(before, c[1]))} | ${show(mean(now, c[1]))} |`));
    if (baseline.model !== run.model || baseline.judge_model !== run.judge_model) lines.push('', '**Careful:** the two runs used different models, so the difference is not only the MCP.');
  }
  lines.push('', 'The server score comes from the same rules the agent is told to follow, so it is expected to be high. Trust the judge, the counts and your own spot check more. One run per topic is noisy: a small difference means nothing.');
  return lines.join('\n');
}

/** A sheet for a person: three quotes per article to open and compare. */
export function spotCheck(run) {
  const lines = ['# Spot check (for a person)', '', 'Open each link, find the quote, and read the sentence in the article that uses it.', ''];
  for (const r of run.results.filter((x) => x.saved)) {
    const step = Math.max(1, Math.floor(r.sources.length / 3));
    lines.push(`## ${r.title}`, '', ...r.sources.filter((_, i) => i % step === 0).slice(0, 3).flatMap((s) => [`- [ ] ${s.url}`, `  > ${s.quote}`, '  - Quote is there: yes / no. Article says the same: yes / no']),
      '- [ ] Every image shows the right subject, place and time', '- [ ] Would you publish it? yes / no. Why:', '');
  }
  return lines.join('\n');
}
