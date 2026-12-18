// Source pages are opened only on public internet addresses, never on this computer or its network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, fetchPage, pageText } from '../../src/netguard.mjs';

test('private_and_reserved_addresses_are_not_public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::6810:84e5', '::ffff:8.8.8.8']) assert.equal(isPublicAddress(ip), true, ip);
});

const resolver = (map) => async (host) => (map[host] || ['203.0.113.10']).map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
const respond = (routes) => async (url) => {
  const r = routes[url];
  if (!r) throw new Error(`unexpected fetch ${url}`);
  return new Response(r.body ?? '', { status: r.status ?? 200, headers: r.headers ?? { 'content-type': 'text/html' } });
};

test('refuses_private_hosts_and_ip_literals', async () => {
  const lookup = resolver({ 'intranet.example': ['10.0.0.5'] });
  const fetchImpl = async () => { throw new Error('must not fetch'); };
  for (const url of ['http://127.0.0.1/x', 'http://[::1]/', 'http://intranet.example/a', 'file:///etc/passwd', 'ftp://x.example/']) {
    const r = await fetchPage(url, { lookup, fetchImpl });
    assert.equal(r.ok, false, url);
  }
});

test('refuses_redirect_to_private_host', async () => {
  const lookup = resolver({ 'evil.example': ['192.168.0.10'] });
  const fetchImpl = respond({
    'https://news.example/a': { status: 302, headers: { location: 'http://evil.example/admin' } },
  });
  const r = await fetchPage('https://news.example/a', { lookup, fetchImpl });
  assert.equal(r.ok, false);
  assert.match(r.reason, /private|not public/i);
});

test('follows_public_redirect_and_returns_text', async () => {
  const fetchImpl = respond({
    'https://news.example/a': { status: 301, headers: { location: '/b' } },
    'https://news.example/b': { body: '<html><head><title>T</title><script>var x="hidden";</script><style>p{}</style></head><body><p>Octopuses have <b>three</b>&nbsp;hearts.</p></body></html>' },
  });
  const r = await fetchPage('https://news.example/a', { lookup: resolver({}), fetchImpl });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.finalUrl, 'https://news.example/b');
  assert.match(r.text, /Octopuses have three hearts\./);
  assert.doesNotMatch(r.text, /hidden/);
});

test('too_many_redirects_and_errors', async () => {
  const fetchImpl = respond({
    'https://loop.example/': { status: 302, headers: { location: 'https://loop.example/' } },
    'https://gone.example/': { status: 404 },
  });
  assert.equal((await fetchPage('https://loop.example/', { lookup: resolver({}), fetchImpl })).ok, false);
  const gone = await fetchPage('https://gone.example/', { lookup: resolver({}), fetchImpl });
  assert.equal(gone.ok, false);
  assert.equal(gone.status, 404);
});

test('page_text_decodes_entities_and_spaces', () => {
  assert.equal(pageText('<p>Caf&eacute; &amp; “quotes” —&#8212; a&nbsp;b</p>\n<div>c</div>'), 'Café & “quotes” —— a b c');
});

test('page_text_handles_attributes_with_angle_brackets_and_inline_tags', () => {
  const html = `<p><b>An octopus</b> (<span data-mw='{"a":"x>y"}'><abbr>pl.</abbr></span>: octopuses<sup class="reference"><a href="#n">[a]</a></sup>) is a <a href="/x">soft-bodied</a>, eight-limbed mollusc</p><p>Next</p>`;
  assert.equal(pageText(html), 'An octopus (pl.: octopuses[a]) is a soft-bodied, eight-limbed mollusc Next');
});

// ---- Addresses are read as numbers, so IPv4 hidden inside IPv6 can't sneak through ----
test('ipv6_forms_that_hide_private_ipv4_are_refused', () => {
  for (const ip of ['::ffff:7f00:1', '::FFFF:7F00:0001', '0:0:0:0:0:ffff:a00:1', '::7f00:1', '::127.0.0.1', '64:ff9b::7f00:1',
    '64:ff9b::a9fe:a9fe', '2002:7f00:1::', '2002:a00:1::1', '2001:0:4136:e378::1', '2001:db8::1', 'fec0::1', '100::1', '::1:2']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ['64:ff9b::808:808', '2002:808:808::1', '2a00:1450:4001:80b::200e']) assert.equal(isPublicAddress(ip), true, ip);
});

test('url_forms_of_loopback_are_refused_before_any_fetch', async () => {
  const fetched = [];
  const fetchImpl = async (u) => { fetched.push(u); return new Response('x', { headers: { 'content-type': 'text/html' } }); };
  for (const url of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[0:0:0:0:0:ffff:7f00:1]/', 'http://0x7f.1/',
    'http://2130706433/', 'http://127.1/', 'http://[64:ff9b::7f00:1]/']) {
    const r = await fetchPage(url, { lookup: async () => [{ address: '203.0.113.9', family: 4 }], fetchImpl });
    assert.equal(r.ok, false, url);
  }
  assert.deepEqual(fetched, []);
});

test('connection_lookup_is_pinned_to_checked_public_addresses', async () => {
  const { pinnedLookup } = await import('../../src/netguard.mjs');
  const call = (resolve, host = 'x.example') => new Promise((done) => pinnedLookup(resolve)(host, { all: false }, (err, address, family) => done({ err, address, family })));
  const ok = await call(async () => [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(ok.err, null);
  assert.equal(ok.address, '93.184.216.34');
  const bad = await call(async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.1', family: 4 }]);
  assert.ok(bad.err, 'mixed public/private answer must fail');
  const rebind = await call(async () => [{ address: '127.0.0.1', family: 4 }]);
  assert.ok(rebind.err);
});
