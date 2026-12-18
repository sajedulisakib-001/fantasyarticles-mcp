// Every AI agent finds the same setup rule, in the file it reads first, and acts on it even when the user only
// pastes the repo URL or says "setup".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (f) => readFileSync(ROOT + f, 'utf8');

const RULE_FILES = [
  'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md', '.cursor/rules/setup.mdc',
  '.windsurfrules', '.clinerules', '.roo/rules/setup.md', '.continue/rules/setup.md', 'llms.txt',
];

test('every_agent_has_a_rule_file_with_the_setup_command', () => {
  for (const f of RULE_FILES) {
    assert.ok(existsSync(ROOT + f), `${f} is missing`);
    const t = read(f);
    assert.match(t, /npm run setup -- --site/, `${f}: setup command`);
    assert.match(t, /"setup"/, `${f}: reacts to a bare "setup"`);
    assert.match(t, /repo(sitory)?('s)? (URL|link)/i, `${f}: reacts to a bare repo URL`);
    assert.match(t, /yourself/, `${f}: sets up its own app`);
    assert.match(t, /never invent/i, `${f}: asks for the address and key`);
  }
});

test('cursor_rule_always_applies', () => {
  assert.match(read('.cursor/rules/setup.mdc'), /^---\n[\s\S]*alwaysApply: true[\s\S]*?\n---/);
});

test('readme_and_server_start_with_the_agent_rule', () => {
  const readme = read('README.md').split('\n').slice(0, 15).join('\n');
  assert.match(readme, /AI agent/i);
  assert.match(readme, /AGENTS\.md/);
  const server = read('src/server.mjs').split('\n').slice(0, 12).join('\n');
  assert.match(server, /AGENTS\.md/);
  assert.match(server, /npm run setup/);
});

test('agents_md_maps_each_app_to_its_setup_flag', () => {
  const t = read('AGENTS.md');
  for (const app of ['cline', 'claude-code', 'claude-desktop', 'cursor', 'windsurf', 'vscode', 'gemini', 'codex', 'antigravity']) {
    assert.ok(t.includes(`\`${app}\``), app);
  }
  assert.match(t, /git clone https:\/\/github\.com\/[^/]+\/fantasyarticles-mcp/);
});
