// The parts of the review: statements, proof lines, traps, length for beginners, and the owner's report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculated, missingNumbers, claimsOf, isHard, newReview, nextPage, proofLines, reviewState, takeAnswers, trapFrom } from '../../src/review.mjs';
import { soundWorkings } from '../../src/numbers.mjs';
import { depthNeeds, readerSentences, repeats, unexplained } from '../../src/depth.mjs';
import { reportHtml, reportName, verdictOf } from '../../src/report.mjs';

const page = { url: 'https://uni.example/a', text: `${'The history of this subject is long and has many quiet chapters in it. '.repeat(30)}The bridge opened in 1937 after four years of work. It is 2737 metres long, engineers say. Weather in spring brings heavy rain to northern villages every single year.` };
const html = '<h2>Is it old?</h2><p>The bridge opened in 1937. [source 1] It is 2737 metres long [source 1]. Is that long? Think of it as a walk of half an hour.</p><h2>Sources</h2><ul><li>x y z a b</li></ul>';

test('statements_questions_and_sources', () => {
  assert.deepEqual(claimsOf(html).map((c) => [c.text, c.cites]), [['The bridge opened in 1937.', [1]], ['It is 2737 metres long.', [1]], ['Think of it as a walk of half an hour.', []]]);
  assert.equal(isHard('It opened in 1937.'), true);
  assert.equal(isHard('He worked with Joseph on it.'), true);
  assert.equal(isHard('Think of it as a long walk.'), false);
});

test('proof_lines_and_traps', () => {
  assert.match(proofLines('It is 2737 metres long.', [{ ...page }])[0].text, /2737 metres/);
  for (let i = 0; i < 50; i++) assert.notEqual(trapFrom('It opened in 1937.'), 'It opened in 1937.');
  assert.equal(trapFrom('No numbers here.'), null);
});

test('the_server_checks_the_answers_itself', () => {
  for (let i = 0; i < 40; i++) {
    const r = newReview();
    const batch = nextPage(html, r, [{ ...page }]);
    const line = (b) => 'abc'[b.lines.findIndex((l) => (b.text.match(/\d+/) ? l.text.includes(b.text.match(/\d+/)[0]) : true))];
    const wrongLine = takeAnswers(structuredClone(r), batch.map((b, n) => ({ n: n + 1, answer: b.trap ? 'no' : 'proved', line: '' })));
    assert.equal(wrongLine.ok, true);
    const all = structuredClone(r);
    assert.equal(takeAnswers(all, batch.slice(1).map((b, n) => ({ n: n + 2, answer: 'no' }))).ok, false, 'every statement needs an answer');
    if (batch.some((b) => b.trap)) {
      const lazy = structuredClone(r);
      assert.equal(takeAnswers(lazy, batch.map((b, n) => ({ n: n + 1, answer: 'proved', line: 'a' }))).trapped, true);
      assert.deepEqual(lazy.verdicts, {});
    }
    takeAnswers(r, batch.map((b, n) => ({ n: n + 1, answer: b.trap ? 'no' : isHard(b.text) ? 'proved' : 'explains', line: isHard(b.text) ? line(b) : '' })));
    const { open, unproven } = reviewState(html, r);
    assert.deepEqual([open.length, unproven.length], [0, 0]);
  }
});

test('explains_is_not_a_way_around_proof', () => {
  const r = newReview();
  r.pending = [{ id: 'x', text: 'It opened in 1937.', lines: [{ url: page.url, text: 'It opened in 1937.' }] }];
  takeAnswers(r, [{ n: 1, answer: 'explains' }]);
  assert.equal(r.verdicts.x.answer, 'no');
});

test('changing_a_sentence_means_checking_it_again', () => {
  const r = newReview();
  for (const c of claimsOf(html)) r.verdicts[c.id] = { answer: 'proved', lines: [] };
  assert.equal(reviewState(html, r).open.length, 0);
  assert.equal(reviewState(html.replace('1937', '1939'), r).open.length, 1);
});

test('long_and_clear_enough_for_a_beginner', () => {
  assert.ok(depthNeeds('<p>Short.</p>', { type: 'explainer' }).some((n) => /1500/.test(n)));
  assert.deepEqual(unexplained('<p>A hash is a short code made from any file.</p>', [{ term: 'hash', meaning: 'a short code made from a file' }]), []);
  assert.deepEqual(unexplained('<p>Computers use a hash here. That is all we say about it.</p>', [{ term: 'hash', meaning: 'a short code made from a file' }]), ['hash']);
  assert.equal(repeats('<p>The number of pairs grows much faster than people expect. Other words. The number of pairs grows much faster than most people expect.</p>').length, 1);
});

test('the_owner_gets_an_honest_verdict', () => {
  const base = { proved: 30, explains: 10, unproven: 0, open: 0, review: { fails: 0, traps: 8, caught: 8 }, subject: 'science' };
  assert.equal(verdictOf(base).colour, 'green');
  assert.equal(verdictOf({ ...base, subject: 'health' }).colour, 'yellow');
  assert.equal(verdictOf({ ...base, unproven: 1 }).colour, 'red');
  assert.equal(verdictOf({ ...base, locked: true }).colour, 'red');
  const evil = '<img src=x onerror=alert(1)>';
  const out = reportHtml({ title: evil, claims: [{ id: 'a', text: evil }], verdicts: { a: { answer: 'proved', lines: [{ url: 'javascript:alert(1)', text: evil }] } }, verdict: verdictOf(base), review: base.review, images: [], words: 1, sources: 1, date: '2026-12-26' });
  assert.ok(!out.includes('<img src=x') && !out.includes('href="javascript'));
});

test('an_invented_calculation_proves_nothing', () => {
  const pages = ['In 1969 and 1903 there were 364 of 365 days.'];
  const d = [{ value: '66', working: '1969 - 1903 = 66' }, { value: '0.9973', working: '364/365 = 0.9973' }, { value: '4411', working: '365 times 12.085' }, { value: '99.5', working: 'my estimate' }];
  assert.deepEqual(soundWorkings(d, { pages }).map((x) => x.value), ['66', '0.9973']);
});

test('simple_sums_are_calculated_by_the_server', () => {
  for (const t of ['That is 364/365, about 0.9973.', 'So 23 × 22 ÷ 2 = 253 pairs.', 'The chance is 1 − 0.4927, which is about 50.7%.', 'From 1969 - 1903 = 66 years.']) assert.equal(calculated(t).length, 1, t);
  for (const t of ['That is 364/365, about 0.9873.', 'So 23 × 22 ÷ 2 = 353 pairs.', 'In 1937, about 40 people came.']) assert.equal(calculated(t).length, 0, t);
});

test('rounding_is_fine_and_wrong_numbers_are_not', () => {
  assert.deepEqual(missingNumbers('It is about 0.4927, or 50.7%.', ['23 .4927028', 'the value 0.5073']), []);
  assert.deepEqual(missingNumbers('It is about 0.4928.', ['23 .4927028']), ['0.4928']);
  assert.deepEqual(missingNumbers('It opened in 1938 with 2737 metres.', ['It opened in 1937.', '2,737 metres']), ['1938']);
});

test('the_report_name_never_leaves_its_folder', () => {
  assert.equal(reportName('why-the-sky-is-blue'), 'why-the-sky-is-blue-check-report.html');
  for (const slug of ['../../../.ssh/config', '/etc/x', '..\\..\\x', 'a/b', '.', '', undefined, 'x\0y', 'আকাশ']) assert.match(reportName(slug), /^[a-z0-9]+(-[a-z0-9]+)*-check-report\.html$/, String(slug));
});

test('a_link_to_our_own_post_needs_no_source', () => {
  for (const [html, site] of [['<p>If you want more, see [post 7: how Oscar voting works in Hollywood].</p>', ''], ['<p>If you want more, see <a href="https://my.example/oscar">how Oscar voting works in Hollywood</a>.</p>', 'my.example']]) {
    const [c] = claimsOf(html, site);
    assert.equal(c.own, true);
    assert.equal(c.text, 'If you want more, see how Oscar voting works in Hollywood.');
    const r = newReview();
    r.pending = [{ ...c, lines: [] }];
    takeAnswers(r, [{ n: 1, answer: 'explains' }]);
    assert.equal(r.verdicts[c.id].answer, 'explains');
  }
  const [c] = claimsOf('<p>In 1937 the bridge opened, see [post 7: our bridge story].</p>');
  const r = newReview();
  r.pending = [{ ...c, lines: [] }];
  takeAnswers(r, [{ n: 1, answer: 'explains' }]);
  assert.equal(r.verdicts[c.id].answer, 'no', 'a number still needs proof');
});

test('links_to_our_own_posts_stay_readable_for_the_beginner', () => {
  assert.deepEqual(readerSentences('<p>For more on these topics, see [post 31] and [post 7: Safe passwords].</p>'), ['For more on these topics, see our other article and Safe passwords.']);
});
