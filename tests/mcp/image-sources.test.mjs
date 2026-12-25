// The free picture sources next to Openverse, and free pictures from other websites.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { searchImages, lookupImageRef } from '../../src/images.mjs';
import { pageLicence, readWebImage } from '../../src/webImage.mjs';
import { photosCommand } from '../../src/photoKeys.mjs';

const json = (d, status = 200) => new Response(JSON.stringify(d), { status });
const nasaItem = (id, extra = {}) => ({ data: [{ nasa_id: id, title: `Star ${id}`, description: 'A star', secondary_creator: 'NASA/JPL', ...extra }], links: [{ href: `https://images-assets.nasa.gov/image/${id}/a~orig.tif`, width: 5000 }, { href: `http://images-assets.nasa.gov/image/${id}/a b~large.jpg`, width: 1920, height: 1080 }] });
const answers = {
  'api.openverse.org': () => json({ detail: 'throttled' }, 401),
  'commons.wikimedia.org': () => json({ query: { pages: [] } }),
  'images-api.nasa.gov': () => json({ collection: { items: [nasaItem('A1'), nasaItem('A2', { description: 'Copyright: J. Smith' }), nasaItem('A3', { secondary_creator: 'ESA/Hubble' })] } }),
  'api.inaturalist.org': () => json({ results: [['Common Octopus', 'cc-by'], ['Sea Star', 'cc-by'], ['Red Octopus', 'cc-by-nc']].map(([n, l], i) => ({ uri: `https://www.inaturalist.org/observations/${i}`, user: { login: 'ann' }, taxon: { name: 'X y', preferred_common_name: n }, photos: [{ license_code: l, url: `https://i.example/${i}/square.jpg`, original_dimensions: { width: 2000, height: 1000 } }] })) }),
  'api.pexels.com': (u, o) => (o.headers.Authorization === 'pk' ? json({ photos: [{ width: 4000, height: 2000, url: 'https://www.pexels.com/photo/1/', photographer: 'Bo', alt: 'A diver', src: { large2x: 'https://images.pexels.com/1.jpeg?w=940' } }] }) : json({}, 401)),
  'pixabay.com': (u) => (new URL(u).searchParams.get('key') === 'xk' ? json({ hits: [{ imageWidth: 3000, imageHeight: 1500, tags: 'octopus, sea', user: 'Cy', pageURL: 'https://pixabay.com/photos/1/', largeImageURL: 'https://pixabay.com/get/1_1280.jpg' }] }) : json('bad', 400)),
};
const asked = [];
const fetchImpl = async (u, o) => { const h = new URL(u).hostname; asked.push(h); return answers[h](u, o); };

test('sources_are_mixed_and_only_usable_pictures_stay', async () => {
  const r = await searchImages('octopus', { fetchImpl, env: { PEXELS_API_KEY: 'pk', PIXABAY_API_KEY: 'xk' } });
  assert.deepEqual(r.map((x) => x.source).sort(), ['NASA', 'Pexels', 'Pixabay', 'iNaturalist']);
  const by = Object.fromEntries(r.map((x) => [x.source, x]));
  assert.match(by.NASA.credit, /"Star A1" by NASA\/JPL, NASA image, public domain/);
  assert.equal(by.NASA.image_url, 'https://images-assets.nasa.gov/image/A1/a%20b~large.jpg');
  assert.match(by.iNaturalist.credit, /Common Octopus.*by ann, CC BY 4\.0/);
  assert.equal(by.iNaturalist.image_url, 'https://i.example/0/original.jpg');
  assert.equal(by.Pexels.credit, '"A diver" by Bo, Pexels License');
  assert.match(lookupImageRef(by.Pexels.image_ref).credit.html, /href="https:\/\/www\.pexels\.com\/photo\/1\/"/);
  assert.match(by.Pixabay.credit, /by Cy, Pixabay Content License/);
});

test('without_keys_the_key_sites_are_not_asked', async () => {
  asked.length = 0;
  const r = await searchImages('octopus', { fetchImpl, env: {} });
  assert.ok(r.length === 2 && !asked.includes('api.pexels.com') && !asked.includes('pixabay.com'));
  await assert.rejects(searchImages('octopus', { fetchImpl, env: {}, source: 'pexels' }), (e) => e.code === 'image_key_missing');
});

test('a_refused_key_is_never_in_the_message', async () => {
  await assert.rejects(searchImages('squid', { fetchImpl, env: { PIXABAY_API_KEY: 'secretkey' }, source: 'pixabay' }), (e) => /Pixabay: HTTP 400/.test(e.message) && !e.message.includes('secretkey'));
});

const page = (body) => ({ fetchPageHtml: async () => ({ ok: true, finalUrl: 'https://photos.example/p/7', html: `<html><body>${body}</body></html>` }) });
const PIC = '<img src="/f/7.jpg?a=1&amp;b=2"> by Dana Lee ';
const ask = { page_url: 'https://photos.example/p/7', image_url: 'https://photos.example/f/7.jpg?a=1&b=2', title: 'Old mill', creator: 'Dana Lee' };

test('web_image_with_an_open_licence_is_accepted', async () => {
  const { image } = await readWebImage(ask, page(`${PIC}<a rel="license" href="https://creativecommons.org/licenses/by-sa/2.0/">licence</a>`));
  assert.deepEqual([image.license, image.license_version, image.license_url, image.url], ['by-sa', '2.0', 'https://creativecommons.org/licenses/by-sa/2.0/', ask.image_url]);
  assert.equal(pageLicence('<a href="https://creativecommons.org/publicdomain/zero/1.0/">x</a>').license, 'cc0');
  assert.equal(pageLicence('<script>{"license":"https:\\/\\/creativecommons.org\\/licenses\\/by\\/4.0\\/"}</script>').license, 'by');
});

test('web_images_without_a_clear_licence_are_refused', async () => {
  const cc = (l) => `<a href="https://creativecommons.org/licenses/${l}/4.0/">l</a>`;
  for (const [body, why, change] of [
    [`${PIC}Free to use, royalty-free!`, /no open licence/],
    [PIC + cc('by-nc'), /BY-NC/],
    [PIC + cc('by-nd'), /BY-ND/],
    [PIC + cc('by') + cc('by-sa'), /several licences/],
    [`${PIC}${cc('by')} Photo: Getty Images`, /agency/],
    [`<img src="/other.jpg"> Dana Lee ${cc('by')}`, /not on that page/],
    [PIC + cc('by'), /doesn't name/, { creator: 'Someone Else' }],
  ]) assert.match((await readWebImage({ ...ask, ...change }, page(body))).problem, why);
  const blocked = await readWebImage(ask, { fetchPageHtml: async () => ({ ok: false, status: 403, reason: 'the page answered HTTP 403' }) });
  assert.equal(blocked.blocked, true);
});

test('photo_keys_are_only_asked_in_a_terminal', () => {
  const r = spawnSync(process.execPath, [new URL('../../src/photoKeys.mjs', import.meta.url).pathname], { encoding: 'utf8', input: '' });
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes(photosCommand()));
});
