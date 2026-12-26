// Text copied from a source is refused; quotes, short phrases, names, numbers and formulas are not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copiedSentences, copiedMessage } from '../../src/copied.mjs';

const url = 'https://www.uni.example/birthday';
const text = 'Intro. Most people, asked cold, guess somewhere between 100 and 180. The attack uses this model to reduce the complexity of finding a collision for a hash function, and more. '
  + 'The product is (365/365) × (364/365) × (363/365) × (362/365) × (361/365). বাংলা ভাষার এই বাক্যটি অনেক বড় এবং এটি হুবহু নকল করা হয়েছে আজ।';
const copied = (html) => copiedSentences(html, [{ url, text }]).map((c) => c.words);

test('copied_sentences_are_found', () => {
  assert.deepEqual(copied('<p>It is odd. Most people, asked cold, guess somewhere between 100 and 180.</p>'), [10]);
  assert.deepEqual(copied('<p>Experts say it uses this model to reduce the complexity of finding a collision for a hash function <em>today</em> too.</p>'), [15]);
  assert.equal(copied('<ul><li>বাংলা ভাষার এই বাক্যটি অনেক বড় এবং এটি হুবহু নকল করা হয়েছে আজ।</li></ul>').length, 1);
  assert.match(copiedMessage(copiedSentences('<p>Most people, asked cold, guess somewhere between 100 and 180.</p>', [{ url, text }])), /uni\.example.*own words.*quotation marks/);
});

test('quotes_and_own_words_are_fine', () => {
  for (const html of ['<p>The course notes say “Most people, asked cold, guess somewhere between 100 and 180.”</p>',
    '<blockquote>Most people, asked cold, guess somewhere between 100 and 180.</blockquote>',
    '<h2>Sources</h2><ul><li><a href="#">x</a> Most people, asked cold, guess somewhere between 100 and 180.</li></ul>',
    '<p>Ask around and you will often hear a guess between 100 and 180.</p>',
    '<p>Finding a collision for a hash function is the goal here.</p>',
    '<p>Multiply (365/365) × (364/365) × (363/365) × (362/365) × (361/365).</p>']) assert.deepEqual(copied(html), [], html);
});

test('text_after_the_sources_list_is_checked_too', () => {
  assert.equal(copied('<h2>Sources</h2><ol><li>x</li></ol><h2>Quick facts</h2><p>Most people, asked cold, guess somewhere between 100 and 180.</p>').length, 1);
});
