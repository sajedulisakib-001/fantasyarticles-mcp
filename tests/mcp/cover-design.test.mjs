// The featured-image designer: fonts, contrast, the subject kept clear, colour grading rules, safe inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSharp } from '../../src/imageEdit.mjs';
import { designCover, accentOf, topicOf, optionsSheet } from '../../src/coverDesign.mjs';

const sharp = await loadSharp();

/** A calm photo (soft sky) with a busy, detailed subject on the left third. */
async function scene({ grey = false } = {}) {
  const stripes = Array.from({ length: 40 }, (_, i) => `<rect x="${60 + i * 9}" y="120" width="4" height="560" fill="${i % 2 ? '#f4d03f' : '#1b2631'}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="#6fa8dc"/><stop offset="1" stop-color="#cfe2f3"/></linearGradient></defs><rect width="1600" height="900" fill="url(#s)"/>${stripes}</svg>`;
  const img = sharp(Buffer.from(svg));
  return (grey ? img.greyscale() : img).jpeg({ quality: 92 }).toBuffer();
}
const SUBJECT = [3, 12, 30, 78];

test('fonts_are_the_bundled_ones_not_a_fallback', async () => {
  // The same title in the bundled DM Sans and in a font name that doesn't exist must render differently.
  const render = (font, fontfile) => sharp({ text: { text: 'Hamburgefonstiv 0123', font, fontfile, dpi: 72 } }).png().toBuffer();
  const { fileURLToPath } = await import('node:url');
  const file = fileURLToPath(new URL('../../fonts/DMSans-Bold.ttf', import.meta.url));
  assert.notDeepEqual(await render('DM Sans 9pt Bold 40', file), await render('No Such Font 40'));
});

test('options_differ_keep_the_subject_clear_and_are_readable', async () => {
  const out = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks blue', label: 'Science', highlight: ['blue'], options: 4 });
  assert.equal(out.length, 4);
  assert.equal(new Set(out.map((o) => o.layout)).size, 4);
  for (const o of out) {
    const meta = await sharp(o.data).metadata();
    assert.deepEqual([meta.width, meta.height], [1200, 675]);
    if (o.contrast !== null) assert.ok(o.contrast >= 4.5, `${o.layout} ${o.text}: ${o.contrast}:1`);
  }
  const overlay = out.find((o) => o.layout === 'overlay');
  assert.ok(overlay, 'a calm sky leaves room for the headline on the photo');
  assert.equal(overlay.covers_subject, 0, overlay.text);
  assert.match(overlay.text, /right|top|bottom/, 'the headline goes away from the subject on the left');
  assert.equal(out[0].grade, 'cool', 'science gets the cool grade');
});

test('a_big_free_area_gets_a_big_headline', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Blue skies', layout: 'overlay', options: 1 });
  assert.match(o.text, /(1[01]\d|9\d)px/, o.text);
});

test('black_and_white_stays_black_and_white', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene({ grey: true }), subject: SUBJECT }], layout: 'photo', grade: 'warm', options: 1 });
  const { data } = await sharp(o.data).raw().toBuffer({ resolveWithObject: true });
  let worst = 0;
  for (let i = 0; i < data.length; i += 3 * 97) worst = Math.max(worst, Math.abs(data[i] - data[i + 1]), Math.abs(data[i + 1] - data[i + 2]));
  assert.ok(worst <= 2, `colour crept into a black-and-white photo: ${worst}`);
  assert.match(o.notes.join(' '), /black and white/);
});

test('grade_none_changes_no_colour', async () => {
  const input = await scene();
  const [o] = await designCover(sharp, { photos: [{ input, subject: SUBJECT }], layout: 'photo', grade: 'none', options: 1 });
  // The sky on the right is smooth, so the same area of both pictures must match (the stripes would only test resizing).
  const a = await sharp(o.data).extract({ left: 700, top: 0, width: 500, height: 675 }).resize(20, 27).raw().toBuffer();
  const b = await sharp(input).extract({ left: 933, top: 0, width: 667, height: 900 }).resize(20, 27).raw().toBuffer();
  let diff = 0; for (let i = 0; i < a.length; i++) diff = Math.max(diff, Math.abs(a[i] - b[i]));
  assert.ok(diff <= 6, `pixels changed by ${diff}`);
});

test('news_photos_only_get_a_correction', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Election day news', options: 1 });
  assert.equal(o.grade, 'natural');
});

test('several_photos_and_their_layouts', async () => {
  const photos = [{ input: await scene(), subject: SUBJECT }, { input: await scene({ grey: true }), subject: [10, 10, 90, 90] }, { input: await scene(), subject: [0, 0, 100, 100] }];
  const three = await designCover(sharp, { photos, title: 'Three ways to see the sky', options: 4 });
  assert.equal(three[0].layout, 'trio', 'three photos chosen together come first');
  assert.ok(three.some((o) => o.layout === 'duo'));
  await assert.rejects(designCover(sharp, { photos: photos.slice(0, 1), title: 'Sky', layout: 'duo' }), /needs 2 photos/);
  const bare = await designCover(sharp, { photos: photos.slice(0, 2), layout: 'duo', options: 1 });
  assert.equal(bare[0].text, '2 photos, no text');
});

test('titles_and_labels_are_text_never_markup', async () => {
  const out = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: '<span foreground="red">Bold & "odd"</span>', label: '<b>x</b>', options: 2 });
  assert.equal(out.length, 2);
});

test('colours_are_checked_before_they_reach_the_picture', () => {
  assert.equal(accentOf('#ABC'), '#aabbcc');
  assert.equal(accentOf('Science'), '#3d7bff');
  for (const bad of ['red', '#12345', '#1234567', '"/><script>', 'url(#x)', '#ggg000']) assert.equal(accentOf(bad), null, bad);
  assert.equal(topicOf('Tech', 'Why hackers keep hitting banks'), 'tech');
  assert.equal(topicOf('', 'How the brain sleeps'), 'health');
  assert.equal(topicOf('Misc'), null);
});

test('the_options_sheet_numbers_each_design', async () => {
  const out = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Sky', options: 3 });
  const sheet = await sharp(await optionsSheet(sharp, out.map((o) => o.data))).metadata();
  assert.equal(sheet.format, 'jpeg');
  assert.ok(sheet.width > 1000 && sheet.height > 600);
});

test('the_fade_keeps_the_subject_on_its_own_side', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks so blue today', label: 'Science', layout: 'fade', options: 1 });
  assert.equal(o.layout, 'fade');
  assert.match(o.text, /right fade/, 'the subject is on the left, so the text goes right');
  assert.ok(o.contrast >= 4.5, `${o.text}: ${o.contrast}:1`);
  // The subject's stripes are still there, sharp and uncovered: strong changes from pixel to pixel on the left.
  const { data, info } = await sharp(o.data).extract({ left: 40, top: 200, width: 360, height: 200 }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let jumps = 0; for (let i = 1; i < data.length; i++) if (i % info.width && Math.abs(data[i] - data[i - 1]) > 60) jumps++;
  assert.ok(jumps > 500, `subject faded away: ${jumps}`);
});

test('covers_for_different_articles_do_not_all_look_alike', async () => {
  const input = await scene();
  const titles = ['Why the sky is blue', 'The quiet rise of tiny robots', 'How old maps lied', 'What sleep does to memory', 'The bank that never closes', 'Inside the coldest town', 'A new kind of battery', 'Why bees dance'];
  const firsts = new Set();
  for (const title of titles) firsts.add((await designCover(sharp, { photos: [{ input, subject: [40, 20, 60, 90] }], title, options: 1 }))[0].layout);
  assert.ok(firsts.size >= 2, `always ${[...firsts]}`);
});

test('the_agents_subject_box_decides_what_is_kept', async () => {
  // A tall tower with a red top (the subject) on a plain sky, and a busy object low on the left that is not the subject.
  const busy = Array.from({ length: 90 }, (_, i) => `<rect x="${20 + i * 8}" y="${1180 + (i % 5) * 20}" width="5" height="380" fill="${i % 2 ? '#222' : '#eee'}"/>`).join('');
  const svgPhoto = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="1200" height="1600" fill="#7fb2e5"/>`
    + `<rect x="820" y="190" width="300" height="140" fill="#e01010"/><rect x="860" y="330" width="220" height="1080" fill="#9aa1ab"/>${busy}</svg>`;
  const input = await sharp(Buffer.from(svgPhoto)).jpeg({ quality: 92 }).toBuffer();
  const [o] = await designCover(sharp, { photos: [{ input, subject: [66, 11, 95, 88] }], title: 'Catching a whole rocket', layout: 'overlay', options: 1 });
  const { data } = await sharp(o.data).raw().toBuffer({ resolveWithObject: true });
  let red = 0; for (let i = 0; i < data.length; i += 3) if (data[i] > 170 && data[i + 1] < 80 && data[i + 2] < 80) red++;
  assert.ok(red > 2000, `the top of the subject was cut off (${red} red pixels)`);
});

test('a_strip_photo_is_refused_before_it_fills_the_memory', async () => {
  const strip = await sharp({ create: { width: 9000, height: 300, channels: 3, background: '#456' } }).jpeg().toBuffer();
  await assert.rejects(designCover(sharp, { photos: [{ input: strip, subject: [10, 10, 90, 90] }], title: 'A long strip', options: 1 }), /too long or too tall/);
});

test('the_lens_shows_a_round_close_up_of_the_chosen_detail_beside_the_title', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT, detail: [50, 45] }], title: 'Why the sky looks blue', label: 'Science', layout: 'lens', options: 1 });
  assert.equal(o.layout, 'lens');
  assert.match(o.text, /close-up lens on the (left|right)/);
  assert.ok(o.contrast >= 4.5, `headline contrast ${o.contrast}`);
  const meta = await sharp(o.data).metadata();
  assert.deepEqual([meta.width, meta.height], [1200, 675]);
  // A lens needs a title, and without a chosen detail it is not preferred.
  await assert.rejects(designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT, detail: [50, 45] }], layout: 'lens', options: 1 }), /needs a title/);
  const all = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks blue', options: 4 });
  assert.ok(!all.slice(0, 2).some((x) => x.layout === 'lens'), all.map((x) => x.layout).join());
});

test('the_spotlight_keeps_the_subject_bright_and_the_title_readable_in_the_dark', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks blue', label: 'Science', layout: 'spotlight', options: 1 });
  assert.equal(o.layout, 'spotlight');
  assert.ok(o.contrast >= 4.5, `headline contrast ${o.contrast}`);
});

test('a_number_in_the_title_becomes_the_big_number_and_no_number_means_no_such_cover', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Three reasons the sky looks blue', layout: 'number', options: 1 });
  assert.match(o.text, /big "3"/);
  assert.equal(o.covers_subject, 0);
  const [y] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'What changed in 1962', layout: 'number', options: 1 });
  assert.match(y.text, /big "1962"/);
  await assert.rejects(designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks blue', layout: 'number', options: 1 }), /a title with a number/);
});

test('the_duotone_poster_uses_two_inks_and_the_serif_headline', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks blue', label: 'History', layout: 'duotone', options: 1 });
  assert.equal(o.layout, 'duotone');
  assert.match(o.text, /serif on a duotone photo/);
  assert.ok(o.contrast >= 4.5, `headline contrast ${o.contrast}`);
});

test('the_bundled_fonts_really_load_instead_of_a_system_fallback', async () => {
  await import('../../src/coverDesign.mjs');
  const width = async (font, file) => (await sharp({ text: { text: 'Hearg Wimp', font: `${font} 80`, fontfile: file, dpi: 72 } }).png().toBuffer({ resolveWithObject: true })).info.width;
  const dir = new URL('../../fonts/', import.meta.url).pathname;
  const serif = await width('Libre Baskerville Bold', `${dir}LibreBaskerville-Bold.ttf`);
  const sans = await width('DM Sans 9pt Bold', `${dir}DMSans-Bold.ttf`);
  assert.notEqual(serif, sans, 'the serif and DM Sans drew the same width: both fell back to one system font');
});

test('the_print_on_paper_keeps_the_whole_photo_and_sets_a_serif_headline_beside_it', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], title: 'Why the sky looks blue', label: 'Science', layout: 'print', options: 1 });
  assert.equal(o.layout, 'print');
  assert.match(o.text, /serif beside a taped print on paper/);
  assert.equal(o.covers_subject, 0);
  assert.ok(o.contrast >= 4.5, `headline contrast ${o.contrast}`);
  await assert.rejects(designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT }], layout: 'print', options: 1 }), /needs a title/);
});

test('the_callout_rings_the_chosen_detail_and_keeps_its_card_off_the_subject', async () => {
  const [o] = await designCover(sharp, { photos: [{ input: await scene(), subject: SUBJECT, detail: [16, 40] }], title: 'Why the sky looks blue', label: 'Science', layout: 'callout', options: 1 });
  assert.equal(o.layout, 'callout');
  assert.match(o.text, /ring on the chosen detail/);
  assert.ok(o.covers_subject <= 5, `card covers ${o.covers_subject}% of the subject`);
  assert.ok(o.contrast >= 4.5, `headline contrast ${o.contrast}`);
});
