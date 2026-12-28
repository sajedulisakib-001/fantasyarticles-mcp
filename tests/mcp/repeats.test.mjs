import { test } from 'node:test';
import assert from 'node:assert/strict';
import { likelyRepeats } from '../../src/verify.mjs';

const POSTS = [
  { id: 7, title: 'Why octopuses have three hearts', status: 'published' },
  { id: 8, title: 'How octopus camouflage works', status: 'draft' },
  { id: 9, title: 'The heart of a blue whale', status: 'published' },
];
// The site's search: posts whose title has the asked word.
const site = { get: async (_path, { q }) => ({ items: POSTS.filter((p) => q.toLowerCase().split(/\s+/).some((w) => p.title.toLowerCase().includes(w))) }) };

test('the_same_topic_in_other_words_is_found_drafts_too', async () => {
  assert.deepEqual((await likelyRepeats(site, "How the octopus's three hearts work")).map((p) => p.id), [7]);
  assert.deepEqual((await likelyRepeats(site, 'Octopus camouflage explained')).map((p) => p.id), [8]);
  assert.equal((await likelyRepeats(site, 'Octopus camouflage explained'))[0].status, 'draft');
});

test('a_different_topic_and_the_post_itself_are_not_repeats', async () => {
  assert.deepEqual(await likelyRepeats(site, 'How whales sing to each other'), []);
  assert.deepEqual(await likelyRepeats(site, 'Why octopuses have three hearts', { except: 7 }), []);
  assert.deepEqual(await likelyRepeats({ get: async () => { throw new Error('offline'); } }, 'Octopus hearts and blood'), []);
});

import { repeatCheck, textOverlap } from '../../src/verify.mjs';

const HEARTS = '<p>Octopuses have three hearts. Two small gill hearts push blood through the gills, and a larger systemic heart sends it round the body. '
  + 'Blood leaves the gills at low pressure, so a second push is needed before it can reach the arms and the brain. '
  + 'The blood is blue because hemocyanin uses copper to carry oxygen. When an octopus swims fast, the main heart stops for a moment, '
  + 'which is one reason it prefers to crawl along the bottom instead of jetting through the water.</p>';
const REWORDED = HEARTS.replace('Octopuses have three hearts.', 'An octopus has three hearts.').replace('prefers to crawl', 'would rather crawl');
const BLOOD = '<p>Octopus blood is blue. Hemocyanin, a protein built around copper, binds oxygen in cold water better than iron-based hemoglobin. '
  + 'Antarctic species rely on it at freezing temperatures, while warm-water species release oxygen more easily to their tissues. '
  + 'Researchers measure this binding in laboratories, using small blood samples taken from animals kept in tanks of chilled seawater.</p>';
const WHALES = '<p>Humpback whales sing long songs that change every season. Males repeat phrases for hours, and whole populations pick up new themes.</p>';
const sites = (posts) => ({ get: async (path, { q } = {}) => {
  const one = path.match(/^\/posts\/(\d+)$/);
  if (one) return posts.find((p) => String(p.id) === one[1]);
  return { items: posts.filter((p) => q.toLowerCase().split(/\s+/).some((w) => w.length > 3 && p.title.toLowerCase().includes(w.replace(/s$/, '')))) };
} });

test('reworded_text_is_a_repeat_another_article_on_the_subject_is_not', () => {
  assert.ok(textOverlap(REWORDED, HEARTS).wording > 0.5);
  const other = textOverlap(BLOOD, HEARTS);
  assert.ok(other.wording < 0.05 && other.topic < 0.6, JSON.stringify(other));
  assert.ok(textOverlap(WHALES, HEARTS).topic < 0.2);
});

test('the_end_check_compares_the_finished_text_not_only_the_title', async () => {
  const site = sites([{ id: 7, title: 'Why octopuses have three hearts', status: 'published', content: HEARTS }]);
  // The same article in other words is refused.
  assert.match((await repeatCheck(site, { title: "How the octopus's three hearts work", content: REWORDED })).errors.join(), /Repeats existing post #7/);
  // A look-alike title with a different article passes.
  assert.deepEqual((await repeatCheck(site, { title: 'Why octopuses have three hearts and blue blood', content: BLOOD })).errors, []);
  // A different text under nearly the same title must get its own title.
  assert.match((await repeatCheck(site, { title: 'Why octopuses have three hearts', content: BLOOD })).errors.join(), /its own title/);
  // The post itself, when it is edited, is not its own repeat.
  assert.deepEqual((await repeatCheck(site, { title: 'Why octopuses have three hearts', content: HEARTS, post_id: 7 })).errors, []);
});
