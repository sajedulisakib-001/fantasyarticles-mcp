// One rule set: every shared rule is worded once (src/rules.mjs), appears where it should, and nothing contradicts it.
import { minWords } from '../../src/depth.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer, instructionsFor } from '../../src/mcpServer.mjs';
import { articleOfTheDayText, myArticleText } from '../../src/playbook.mjs';
import { RULES, CONTRADICTIONS, LIMITS, EFFORT, SETUP_FILES } from '../../src/rules.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// Line breaks, Markdown marks and code marks don't change a rule's wording.
const flat = (s) => s.replace(/^\s*>\s?/gm, '').replace(/[`*]/g, '').replace(/\s+/g, ' ');
const file = (f) => readFileSync(ROOT + f, 'utf8');
const checklistOf = (t) => t.slice(0, t.indexOf('\n---\n'));

const texts = new Map();
let mcp;
let tools;

before(async () => {
  const server = createMcpServer({ siteUrl: 'http://127.0.0.1:9', token: 'x'.repeat(40) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  mcp = new Client({ name: 'test', version: '0' });
  await mcp.connect(a);
  tools = (await mcp.listTools()).tools;
  texts.set('instructions', instructionsFor());
  texts.set('instructions (remote)', instructionsFor({ remote: true }));
  texts.set('checklist', checklistOf(articleOfTheDayText()));
  texts.set('checklist (my article)', checklistOf(myArticleText({ topic: 'x' })));
  texts.set('tools', JSON.stringify(tools));
  texts.set('prompts', JSON.stringify((await mcp.listPrompts()).prompts));
  for (const f of readdirSync(`${ROOT}playbook`).filter((x) => x.endsWith('.md'))) texts.set(`playbook/${f}`, file(`playbook/${f}`));
  for (const f of [...SETUP_FILES, 'README.md', 'src/setup.mjs', 'src/server.mjs']) texts.set(f, file(f));
});
after(() => mcp.close());

test('every_rule_appears_word_for_word_where_it_should', () => {
  for (const [id, rule] of Object.entries(RULES)) {
    for (const place of rule.in) assert.ok(flat(texts.get(place)).includes(flat(rule.text)), `${id} is missing from ${place}`);
    if (rule.in.includes('checklist') && id !== 'topicOrder') assert.ok(flat(texts.get('checklist (my article)')).includes(flat(rule.text)), `${id}: my article`);
  }
});

test('a_topic_the_user_chose_is_never_chosen_again', () => {
  for (const t of [texts.get('checklist (my article)'), checklistOf(articleOfTheDayText({ topic: 'octopus' }))]) {
    assert.ok(!flat(t).includes(flat(RULES.topicOrder.text)));
  }
});

test('no_text_contradicts_a_rule', () => {
  for (const [name, t] of texts) {
    for (const c of CONTRADICTIONS) assert.doesNotMatch(flat(t), c.pattern, `${name} contradicts ${c.rule}`);
  }
});

test('the_playbook_states_the_limits_the_server_checks', () => {
  const t = flat(texts.get('playbook/article-of-the-day.md'));
  for (const s of [
    `at least ${LIMITS.sources} sources from ${LIMITS.sites} different sites`,
    `at least ${LIMITS.sections} h2 sections`,
    `at least ${LIMITS.internalLinks} links to our own posts`,
    `real dates from at least ${LIMITS.historyYears} years`,
    `at least ${EFFORT.balanced.lookups} lookups of ${EFFORT.balanced.kinds} kinds`,
    `the quality score is at least ${LIMITS.score} of 100`,
    `Maximum means ${EFFORT.maximum.sources} sources from ${EFFORT.maximum.sites} sites and ${EFFORT.maximum.lookups} lookups of ${EFFORT.maximum.kinds} kinds`,
    `at least ${minWords('explainer').toLocaleString('en-US')} words`,
    `meta description (${LIMITS.metaDescriptionMin}–${LIMITS.metaDescriptionMax} characters)`,
    `${LIMITS.tagsMin} to ${LIMITS.tagsMax} tags`,
  ]) assert.ok(t.includes(s), s);
  assert.ok(flat(texts.get('playbook/article-types.md')).includes(`at least ${LIMITS.historyYears} different years`));
});

test('create_post_enforces_the_same_limits', () => {
  const p = tools.find((x) => x.name === 'create_post').inputSchema.properties;
  assert.equal(p.tags.minItems, LIMITS.tagsMin);
  assert.equal(p.tags.maxItems, LIMITS.tagsMax);
  assert.equal(p.meta_description.minLength, LIMITS.metaDescriptionMin);
  assert.equal(p.meta_description.maxLength, LIMITS.metaDescriptionMax);
  assert.match(p.meta_description.description, /140 to 155/);
  assert.match(texts.get('playbook/article-of-the-day.md'), /`meta_description`: 140 to 155/);
});
