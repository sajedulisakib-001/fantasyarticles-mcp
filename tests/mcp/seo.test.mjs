// The search checks: same rules for every subject and language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSeo, keywordWords, metaKeywords } from '../../src/seo.mjs';

const good = {
  title: 'How sourdough bread rises without yeast from a shop',
  content: '<p>Sourdough bread rises because wild yeast makes gas.</p><h2>What makes sourdough rise?</h2><p>Gas.</p>',
  text: 'Sourdough bread rises because wild yeast makes gas. What makes sourdough rise? Gas.',
  seo: { focus_keyword: 'sourdough bread', meta_title: 'How sourdough bread rises, step by step', slug: 'how-sourdough-bread-rises',
    meta_description: 'How sourdough bread rises: what the starter does, why time matters more than kneading, and how to fix a flat loaf at home.' },
};
const run = (over = {}, seo = {}) => checkSeo({ ...good, ...over, seo: { ...good.seo, ...seo } });
const has = (r, re) => assert.ok(r.errors.some((e) => re.test(e)), JSON.stringify(r.errors));

test('a_good_article_passes_and_returns_the_fields_to_save', () => {
  const r = run();
  assert.deepEqual([r.errors, r.warnings], [[], []]);
  assert.equal(r.fields.slug, 'how-sourdough-bread-rises');
  assert.ok(!('focus_keyword' in r.fields));
});

test('each_field_is_checked', () => {
  has(run({ title: 'A morning in the kitchen with flour' }), /title does not contain/);
  has(run({ text: `${'Other words here. '.repeat(60)} sourdough bread` }), /first 100 words/);
  has(run({}, { meta_title: 'How sourdough bread rises and everything else you ever wanted to know about it' }), /meta_title has \d+ characters/);
  has(run({}, { meta_description: 'Sourdough bread explained.' }), /meta_description has 26 characters/);
  has(run({}, { slug: 'How Sourdough Rises' }), /slug must be/);
  has(run({}, { slug: 'my-article' }), /slug does not contain/);
  has(run({ text: 'Sourdough bread is good bread. '.repeat(20) }), /repeated 20 times/);
  assert.match(run({ content: '<h2>What is gas?</h2>' }).warnings[0], /no h2/);
});

test('missing_seo_is_an_error_only_for_a_new_article', () => {
  has(checkSeo({ ...good, seo: undefined }), /pass seo/);
  assert.deepEqual(checkSeo({ ...good, seo: undefined, updating: true }).errors, []);
});

test('order_endings_and_other_languages_are_fine', () => {
  assert.deepEqual(run({}, { focus_keyword: 'why does bread rise' }).errors.filter((e) => /title does/.test(e)), []);
  assert.deepEqual(keywordWords('history of the banks'), ['history', 'banks']);
  const bn = checkSeo({ title: 'বাংলাদেশের নদী কেন বদলায়: সহজ ব্যাখ্যা', content: '<h2>নদী কেন বদলায়?</h2>', text: 'বাংলাদেশের নদী প্রতি বছর বদলায়।',
    seo: { focus_keyword: 'বাংলাদেশের নদী', meta_title: 'বাংলাদেশের নদী কেন বদলায়: সহজ ব্যাখ্যা', slug: 'rivers-of-bangladesh', meta_description: 'বাংলাদেশের নদী কেন পথ বদলায়, এতে মানুষের কী হয়, আর কীভাবে ক্ষতি কমানো যায়, তা সহজ ভাষায় উদাহরণ ও নির্ভরযোগ্য সূত্রসহ জানুন এই লেখায় আজই।' } });
  assert.deepEqual(bn.errors, []);
  has(run({}, { focus_keyword: 'বাংলাদেশের নদী' }), /title does not contain/);
});

test('meta_keywords_are_the_keyword_and_the_tags_without_repeats', () => {
  assert.equal(metaKeywords('leaves change colour', ['Autumn', 'trees', 'autumn', 'red, gold', ' ']), 'leaves change colour, Autumn, trees, red gold');
  assert.equal(metaKeywords(undefined, undefined), '');
  assert.ok(metaKeywords('k', Array.from({ length: 30 }, (_, i) => `${i}`.padEnd(50, 'x'))).length <= 500);
});
