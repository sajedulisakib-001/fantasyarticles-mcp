// The benchmark: never starts by itself, uses only the stand-in site, and measures apart from the server's score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, readMarks } from '../../bench/run.mjs';
import { report, spotCheck, summarise } from '../../bench/measure.mjs';

const AGENT = fileURLToPath(new URL('../fixtures/fake-agent.mjs', import.meta.url));
const go = async (...args) => { const lines = []; const code = await main(args, (l) => lines.push(l)); return { code, text: lines.join('\n') }; };

test('starts_nothing_without_yes_and_a_budget', async () => {
  for (const args of [[], ['--yes'], ['--budget', '5'], ['--yes', '--budget', '0']]) {
    const r = await go('--agent', '/does/not/exist', ...args);
    assert.equal(r.code, 1);
    assert.match(r.text, /Nothing was started/);
  }
  assert.match((await go('--budget', '5')).text, /\$36\.00/);
  assert.equal((await go('--judge', 'sonnet')).code, 2);
  assert.equal((await go('--topics', 'cooking')).code, 2);
});

test('full_run_with_a_stand_in_agent', { skip: process.platform === 'win32' }, async () => {
  const out = mkdtempSync(join(tmpdir(), 'fa-bench-'));
  process.env.FAKE_AGENT_SAVES = '1';
  const r = await go('--agent', AGENT, '--topics', 'science', '--yes', '--budget', '1', '--out', out).finally(() => { delete process.env.FAKE_AGENT_SAVES; });
  assert.equal(r.code, 0, r.text);
  const dir = join(out, readdirSync(out)[0]);
  const [row] = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')).results;
  assert.equal(row.saved, true);
  assert.equal(row.check_tries, 1);
  assert.equal(row.server_score, null, 'the check did not pass, so there is no score');
  assert.ok(row.first_errors.length > 3);
  assert.deepEqual([row.measured.outside_links, row.measured.outside_sites, row.measured.images], [2, 1, 1]);
  assert.equal(row.judge.total, 43);
  assert.equal(row.cost_usd, 0.5);
  assert.match(readFileSync(join(dir, 'science', 'transcript.jsonl'), 'utf8'), /\\"connected\\": ?true/);
});

test('an_agent_that_saves_nothing_is_reported', { skip: process.platform === 'win32' }, async () => {
  const out = mkdtempSync(join(tmpdir(), 'fa-bench-'));
  assert.match((await go('--agent', AGENT, '--topics', 'history', '--yes', '--budget', '1', '--out', out)).text, /history: NOT SAVED/);
  assert.match((await go('--agent', '/does/not/exist', '--topics', 'history', '--yes', '--budget', '1', '--out', out)).text, /NOT SAVED \(.*ENOENT/);
});

test('comparison_uses_shared_topics_and_warns_about_models', () => {
  const row = (id, server_score) => ({ id, saved: true, server_score, check_tries: 2, title: id, sources: [{ url: 'https://a.example', quote: 'q' }] });
  const now = { mcp_version: '2', model: 'a', judge_model: 'b', results: [row('x', 90), row('y', 10)] };
  const text = report(now, { mcp_version: '1', model: 'z', judge_model: 'b', results: [row('x', 80)] });
  assert.match(text, /\| Server score \| 80 \| 90 \|/);
  assert.match(text, /different models/);
  assert.match(spotCheck(now), /https:\/\/a\.example/);
});

test('bad_judge_answers_and_transcripts_are_ignored', () => {
  assert.equal(readMarks('no json'), null);
  assert.equal(readMarks('{"accuracy": 99}'), null);
  assert.equal(summarise({ topic: { id: 'x', topic: 'x' }, transcript: 'garbage\n{"type":"x"}', post: undefined, siteUrl: 'http://127.0.0.1:1' }).check_tries, 0);
});
