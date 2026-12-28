// The MCP's tools open and save files only in the working folder that the AI app names. The rest of the device is private.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, existsSync, realpathSync, symlinkSync, writeFileSync, copyFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createMcpServer } from '../../src/mcpServer.mjs';
import { createWorkFolder, tooWide } from '../../src/workFolder.mjs';
import { withProtection } from '../../src/protect.mjs';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'fa-roots-')));
const work = join(base, 'work');
const secret = join(base, 'private');
const saveDir = join(base, 'save');
for (const d of [work, secret, saveDir, join(base, 'work-other')]) mkdirSync(d);
const sample = fileURLToPath(new URL('../fixtures/sample.jpg', import.meta.url));
const report = JSON.stringify({ top_posts: [], recommendations: [], data: {} });
for (const d of [work, secret, join(base, 'work-other')]) { copyFileSync(sample, join(d, 'me.jpg')); writeFileSync(join(d, 'r.json'), report); }
symlinkSync(secret, join(work, 'link'));

async function app(roots, name = 'some-app') {
  const server = createMcpServer({ siteUrl: 'http://127.0.0.1:1', token: 'test-token-0123456789', manualDir: saveDir });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await server.connect(s);
  const client = new Client({ name, version: '0' }, { capabilities: roots ? { roots: {} } : {} });
  if (roots) client.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: roots.map((r) => ({ uri: pathToFileURL(r).href })) }));
  await client.connect(c);
  const call = async (tool, args) => (await client.callTool({ name: tool, arguments: args })).content[0].text;
  return { call, close: () => client.close() };
}
const REFUSED = /^outside_working_folder: /;

test('files_outside_the_working_folder_are_refused_by_every_tool', async () => {
  const { call, close } = await app([work]);
  const id = (await call('start_article', { mode: 'my_article', topic: 'Octopuses' })).match(/art_[\w-]+/)[0];
  const outside = [join(secret, 'me.jpg'), join(work, '..', 'private', 'me.jpg'), join(work, 'link', 'me.jpg'), join(base, 'work-other', 'me.jpg'), join(secret, 'not-there.jpg'), join(homedir(), 'x.jpg'), '../private/me.jpg'];
  for (const file_path of outside) {
    assert.match(await call('upload_image', { file_path, alt: 'A test picture', credit: 'Photo by me' }), REFUSED, file_path);
    assert.match(await call('edit_image', { article_id: id, file_path: isAbsolute(file_path) ? file_path : join(work, file_path) }), REFUSED, file_path);
    assert.match(await call('design_featured_image', { article_id: id, plan: { message: 'Octopuses can solve puzzles', photos_show: 'An octopus opening a jar' },
      photos: [{ file_path: isAbsolute(file_path) ? file_path : join(work, file_path), subject: [20, 10, 80, 90] }], title: 'Clever octopus' }), REFUSED, file_path);
    assert.match(await call('get_content_insights', { file_path: file_path.replace('me.jpg', 'r.json') }), REFUSED, file_path);
    assert.match(await call('export_posts_csv', { post_ids: [1], output_path: file_path.replace(/\.jpg$/, '.csv') }), REFUSED, file_path);
  }
  assert.match(await call('edit_image', { article_id: id, file_path: join(work, 'me.jpg'), folder: secret }), /outside_working_folder/);
  assert.match(await call('design_featured_image', { article_id: id, plan: { message: 'Octopuses can solve puzzles', photos_show: 'An octopus opening a jar' },
    photos: [{ file_path: join(work, 'me.jpg'), subject: [20, 10, 80, 90] }], folder: secret }), /outside_working_folder/);
  assert.equal(existsSync(join(secret, 'fantasyarticles-images')), false);
  assert.match(await call('get_content_insights', { file_path: join(work, 'r.json') }), /top_posts/);
  assert.ok(JSON.parse(await call('edit_image', { article_id: id, file_path: join(work, 'me.jpg') })).file_path.startsWith(join(work, 'fantasyarticles-images', id)));
  await close();
});

test('a_whole_home_folder_is_never_a_working_folder', async () => {
  for (const f of [homedir(), dirname(homedir()), '/']) assert.equal(tooWide(f), true, f);
  assert.equal(tooWide(join(homedir(), 'project')), false);
  const { call, close } = await app([homedir()]);
  assert.match(await call('get_content_insights', { file_path: join(homedir(), 'r.json') }), REFUSED);
  assert.match(await call('get_content_insights', { file_path: join(saveDir, 'r.json') }), REFUSED);
  mkdirSync(join(saveDir, 'fantasyarticles-images'), { recursive: true });
  writeFileSync(join(saveDir, 'fantasyarticles-images', 'r.json'), report);
  assert.match(await call('get_content_insights', { file_path: join(saveDir, 'fantasyarticles-images', 'r.json') }), /top_posts/);
  await close();
});

test('without_roots_the_start_folder_counts', async () => {
  const w = createWorkFolder(null);
  assert.deepEqual(await w.folders(), [realpathSync(process.cwd())]);
});

test('research_never_opens_a_local_file', async () => {
  const { call, close } = await app([work]);
  const id = (await call('start_article', { mode: 'my_article', topic: 'Octopuses' })).match(/art_[\w-]+/)[0];
  for (const url of [pathToFileURL(join(work, 'r.json')).href, 'http://127.0.0.1:1/x', 'http://localhost/x']) assert.match(await call('read_source', { article_id: id, url }), /^Could not read/, url);
  await close();
});

test('every_agent_gets_the_rule_and_claude_code_users_the_command', async () => {
  const other = await app([work]);
  const t = await other.call('start_article', { mode: 'article_of_the_day' });
  assert.match(t, /Stay in the working folder: never open/);
  assert.doesNotMatch(t, /PRIVACY BLOCK IS OFF/);
  await other.close();
  const off = await app([work], 'claude-code');
  assert.ok((await off.call('start_article', { mode: 'article_of_the_day' })).includes(`protect.mjs" "${work}"`));
  mkdirSync(join(work, '.claude'));
  writeFileSync(join(work, '.claude', 'settings.json'), JSON.stringify(withProtection({})));
  assert.doesNotMatch(await off.call('start_article', { mode: 'article_of_the_day' }), /PRIVACY BLOCK IS OFF/);
  await off.close();
});

test('protect_keeps_the_settings_the_user_has', () => {
  const mine = { model: 'x', permissions: { deny: ['Read(./.env)'] }, sandbox: { network: { allowedDomains: ['a.example'] } } };
  assert.deepEqual(withProtection(mine, 'linux'), { model: 'x', permissions: { deny: ['Read(./.env)'], blockReadsOutsideWorkingDirectories: true },
    sandbox: { network: { allowedDomains: ['a.example'] }, enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false } });
  assert.deepEqual(withProtection({}, 'win32'), { permissions: { blockReadsOutsideWorkingDirectories: true } });
});
