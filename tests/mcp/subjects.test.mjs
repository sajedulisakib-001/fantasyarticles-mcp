// Rules of the subject: what is refused, what is only a warning, and what must not be flagged by mistake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subjectChecks, isConflict } from '../../src/subjects.mjs';

const run = (text, over = {}) => subjectChecks({ title: 'A title', content: `<p>${text}</p>`, text, subject: 'science', type: 'explainer', pages: [], ...over });
const has = (list, re) => assert.ok(list.some((x) => re.test(x)), JSON.stringify(list));

test('religion_warns_and_never_refuses', () => {
  const topic = run('Text.', { title: 'What Islam teaches' });
  has(topic.warnings, /don't publish religious topics/);
  assert.deepEqual(topic.errors, []);
  has(run('In 1571 the Catholic powers fought at sea.').warnings, /neutral/);
  assert.deepEqual(run('The Higgs boson was found in 2012 at Christmas.').warnings, []);
});

test('real_wars_only', () => {
  for (const t of ['How the Korean War began', 'The battle of Hastings', 'A ceasefire explained']) assert.equal(isConflict(t), true, t);
  for (const t of ['How Star Wars was made', 'The console wars', 'The cola war', 'War of the currents', 'Why software warns you']) assert.equal(isConflict(t), false, t);
});

test('victim_numbers_need_a_named_source', () => {
  const war = { title: 'The war explained' };
  has(run('About 4,000 people were killed.', war).errors, /who gives each number/);
  assert.deepEqual(run('The UN estimates that 4,000 people were killed. Many died in 1950.', war).errors, []);
  has(run('The evil army left.', war).warnings, /take a side/);
  has(run('Text.', { ...war, imagesChecked: [{ shows: 'Bodies lying in a street' }] }).errors, /graphic/);
  assert.deepEqual(run('About 4,000 fish died.').errors, []);
});

test('money_figures_need_a_date_and_no_promises', () => {
  const money = { subject: 'money' };
  has(run('Inflation is 8.8%.', money).errors, /as of/);
  for (const t of ['Inflation was 8.8% in 2025.', 'As of 12 March 2026 the price was $40.', 'On March 3, 2026, inflation hit 4%.']) assert.deepEqual(run(t, money).errors, [], t);
  assert.deepEqual(run('Put $100 in a jar and add 5% each year.', money).errors, []);
  has(run('It gives guaranteed returns.', money).errors, /promises/);
});

test('news_needs_recent_pages', () => {
  const news = (pages, now) => run('Text.', { type: 'news', pages, now: new Date(now) }).errors;
  assert.deepEqual(news(['May 2026', '2026'], '2026-06-01'), []);
  has(news(['May 2024', '2026'], '2026-06-01'), /only 1/);
  assert.deepEqual(news(['December 2025', '2026'], '2026-01-15'), []);
});

test('rumours_warn_in_entertainment', () => {
  has(run('Rumours say they split.', { subject: 'music' }).warnings, /Rumour/);
});
