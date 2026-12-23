// The rule and command that start the MCP when an agent finds it isn't running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WAKE_RULE, installSkill, skillFolders } from '../../src/wake.mjs';
import { APPS } from '../../src/setup.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'wake-'));

function wake(env) {
  return new Promise((resolve) => {
    const base = { ...process.env, MCP_ENV_FILE: join(dir, 'none.env') };
    delete base.SITE_URL; delete base.AI_API_TOKEN;
    const p = spawn(process.execPath, [join(ROOT, 'src/wake.mjs')], { env: { ...base, ...env } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });
}

test('every_agent_file_carries_the_rule', () => {
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursor/rules/setup.mdc',
    '.windsurfrules', '.clinerules', '.roo/rules/setup.md', '.continue/rules/setup.md', 'llms.txt', 'README.md']) {
    assert.ok(readFileSync(ROOT + f, 'utf8').replace(/\s+/g, ' ').includes(WAKE_RULE), f);
  }
});

test('wake_starts_the_server_and_says_how_to_reload', async () => {
  const site = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, data: { user: { username: 'sam' }, permissions: ['create_posts'] } }));
  });
  await new Promise((r) => { site.listen(0, '127.0.0.1', r); });
  const token = `fa_${'a1b2c3d4'.repeat(5)}`;
  const { code, out } = await wake({ SITE_URL: `http://127.0.0.1:${site.address().port}`, AI_API_TOKEN: token });
  site.close();
  assert.equal(code, 0, out);
  assert.match(out, /^RUNNING: .* tools\./m);
  assert.match(out, /accepts the key/);
  assert.match(out, /Reconnect/);
  assert.ok(!out.includes(token), 'the key is never printed');
});

test('wake_reports_a_site_that_is_down_but_a_server_that_runs', async () => {
  const { code, out } = await wake({ SITE_URL: 'http://127.0.0.1:9', AI_API_TOKEN: `fa_${'a1b2c3d4'.repeat(5)}` });
  assert.equal(code, 0, out);
  assert.match(out, /RUNNING/);
  assert.match(out, /can't be used right now/);
});

test('wake_says_what_is_missing_and_never_asks_for_the_key_in_the_chat', async () => {
  const { code, out } = await wake({ SITE_URL: 'http://127.0.0.1:9' });
  assert.equal(code, 1);
  assert.match(out, /NOT RUNNING/);
  assert.match(out, /AI_API_TOKEN/);
  assert.match(out, /npm run setup/);
  assert.match(out, /never ask for the key in the chat/);
});

test('the_skill_is_installed_for_each_app_and_other_skills_are_kept', () => {
  for (const app of APPS) {
    installSkill(app, { home: dir, folder: '/x/mcp' });
    for (const f of skillFolders(app, dir)) {
      const t = readFileSync(join(f, 'fantasyarticles', 'SKILL.md'), 'utf8');
      assert.match(t, /^---\nname: fantasyarticles\ndescription: .+\n---\n/);
      assert.ok(t.includes(WAKE_RULE) && t.includes('npm run --prefix "/x/mcp" wake'), app);
    }
  }
  const home = join(dir, 'other');
  const own = join(home, '.claude/skills/fantasyarticles');
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, 'SKILL.md'), 'mine');
  assert.match(installSkill('claude-code', { home })[0], /not ours/);
  assert.equal(readFileSync(join(own, 'SKILL.md'), 'utf8'), 'mine');
  assert.ok(!existsSync(join(home, '.agents')));
});
