import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNumbers } from '../../src/numbers.mjs';

const now = new Date('2026-12-23');
const unknown = (text, page, extra = {}) => checkNumbers(text, { pages: [page], now, ...extra }).unknown;

test('the_same_number_written_differently_matches', () => {
  assert.deepEqual(unknown('It cost 1.5 million dollars.', 'It cost $1,500,000.'), []);
  assert.deepEqual(unknown('It cost 1,500,000 dollars.', 'It cost 1.5 million.'), []);
  assert.deepEqual(unknown('It flew 12 seconds on the 19th.', 'It flew twelve seconds on the nineteenth.'), []);
  assert.deepEqual(unknown('A crew of 27.', 'A crew of twenty-seven.'), []);
  assert.deepEqual(unknown('১৯৭১ সালে', 'The war of 1971.'), []);
  assert.deepEqual(unknown('In the 1990s, 45 % agreed.', 'During the 1990s 45% agreed'), []);
});

test('missing_numbers_are_listed_once_and_small_counts_are_free', () => {
  assert.deepEqual(unknown('3 ways. In 1743 and 1743, 7% did.', 'Nothing here.'), ['1743', '7%']);
  assert.deepEqual(unknown('As of December 2026.', 'Nothing.'), []);
});
