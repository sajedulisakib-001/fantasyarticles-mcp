// Claude Code runs this when the agent wants to end its turn or write a file. While an article is in work in this folder, the
// agent may not stop before the draft is on the site, and may not write the article into a file of its own instead.
// It only reads the MCP's own notebooks. It needs no packages, and any problem in here means: do nothing.
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, isAbsolute, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RECENT = 45 * 60 * 1000; // an article nobody touched for longer is not what the agent is doing now
const TIMES = 3; // how often the agent is sent back while nothing changes: then it may stop and tell the user
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
const inside = (folder, path) => { const r = relative(folder, path); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };

/** The article that is being written in this folder, or null. */
export function articleInWork(cwd, dir, now = Date.now()) {
  const files = readdirSync(dir).filter((f) => /^art_[\w-]{16}\.json$/.test(f)).map((f) => ({ id: f.slice(0, -5), at: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at);
  for (const { id, at } of files) {
    if (now - at > RECENT) return null;
    const a = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));
    if (!a.folder || !inside(real(a.folder), real(cwd))) continue;
    return a.post_id || a.review?.locked ? null : { id, at, a };
  }
  return null;
}

/** What has really been done: asking again is no progress. */
const progress = (a) => JSON.stringify([a.notes, a.facts?.length, Object.values(a.sections || {}).map((s) => s.html?.length), a.images?.length, a.opened?.length, Object.keys(a.review?.verdicts || {}).length, Object.keys(a.review?.read || {}).length]).slice(0, 20000);

/** @returns {object|null} what Claude Code should do, or null for nothing */
export function decide(input, dir, now = Date.now()) {
  const found = articleInWork(input.cwd || process.cwd(), dir, now);
  if (!found) return null;
  const { id, a } = found;
  const topic = String(a.notes?.topic || a.start?.topic || 'the article').slice(0, 120);
  if (input.hook_event_name === 'PreToolUse') {
    const { file_path: path = '', content = '', new_string: added = '' } = input.tool_input || {};
    const text = `${content}${added}`;
    if (!['.md', '.markdown', '.html', '.htm', '.txt', '.doc', '.docx'].includes(extname(path).toLowerCase()) || text.length < 1200) return null;
    const words = [...new Set(topic.toLowerCase().match(/[\p{L}]{4,}/gu) || [])];
    const start = text.slice(0, 1500).toLowerCase();
    if (words.filter((w) => start.includes(w)).length < Math.min(2, words.length)) return null; // another file, not this article
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Don't write the article "${topic}" into a file: a file is never checked and never reaches the site. `
      + `Save it in the notebook, one section at a time: save_section with article_id "${id}". Call next_step with this id for the step to do now.` } };
  }
  if (input.hook_event_name !== 'Stop') return null;
  const memory = join(dir, 'sent-back.json');
  let seen = {};
  try { seen = JSON.parse(readFileSync(memory, 'utf8')); } catch { /* first time */ }
  const times = seen.id === id && seen.done === progress(a) ? seen.times + 1 : 1;
  if (times > TIMES) return null;
  writeFileSync(memory, JSON.stringify({ id, done: progress(a), times }), { mode: 0o600 });
  return { decision: 'block', reason: `The article "${topic}" is not on the site yet (${a.now ? `step ${a.now.step} of ${a.now.last}; still needed: ${String(a.now.need || 'nothing').slice(0, 300)}` : 'not finished'}). `
    + `The user asked for the article, and that includes saving it as a draft: don't ask whether to save or publish it. ${a.now?.file ? `The text you wrote into ${a.now.file} is not lost: call import_article with article_id "${id}" and this file_path now. ` : `Call next_step with article_id "${id}" now `}${a.now?.file ? 'Then go on' : 'and go on'} until save_article says DRAFT SAVED. `
    + 'If only the user can solve something (a question you must ask, a missing permission), tell them in one sentence and stop again.' };
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  try {
    const answer = decide(JSON.parse(readFileSync(0, 'utf8')), process.env.MCP_NOTEBOOK_DIR || join(homedir(), '.fantasyarticles', 'articles'));
    if (answer) process.stdout.write(JSON.stringify(answer));
  } catch { /* never in the way of the user's work */ }
}
