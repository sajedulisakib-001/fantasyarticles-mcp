// The server reads mcp/.env itself, so every agent's config is just "node /path/to/src/server.mjs".
// Values the agent's config sets still win.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadLocalEnv } from '../../src/env.mjs';

const file = (text) => {
  const f = join(mkdtempSync(join(tmpdir(), 'fa-env-')), '.env');
  writeFileSync(f, text);
  return f;
};

test('fills_missing_values', () => {
  const env = {};
  assert.equal(loadLocalEnv(file('AI_API_TOKEN=abc\n# note\nMANUAL_POST_DIR="/tmp/x"\n'), env), true);
  assert.equal(env.AI_API_TOKEN, 'abc');
  assert.equal(env.MANUAL_POST_DIR, '/tmp/x');
});

test('agent_config_wins', () => {
  const env = { AI_API_TOKEN: 'from-agent' };
  loadLocalEnv(file('AI_API_TOKEN=from-file\n'), env);
  assert.equal(env.AI_API_TOKEN, 'from-agent');
});

test('missing_file_is_fine', () => {
  const env = {};
  assert.equal(loadLocalEnv(join(tmpdir(), 'no-such-fa.env'), env), false);
  assert.deepEqual(env, {});
});

test('quotes_comments_and_crlf', () => {
  const env = {};
  loadLocalEnv(file("A='one two'\r\nB = three # trailing\r\nexport C=4\r\n"), env);
  assert.deepEqual(env, { A: 'one two', B: 'three', C: '4' });
});
