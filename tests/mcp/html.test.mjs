// Post content must be the article only, never a whole web page (doctype, html, head, body, page header/menu/footer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleHtml } from '../../src/html.mjs';

const page = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Page title</title>'
  + '<style>body{color:red}</style></head>\n<body class="post"><header><h1>Big Title</h1><nav>Home | About</nav></header>'
  + '<main><article><h2>Intro</h2><p>Hello <strong>world</strong>.</p></article></main><footer>© 2026</footer></body></html>';

test('full_page_becomes_article_only', () => {
  const out = articleHtml(page);
  assert.equal(out, '<main><article><h2>Intro</h2><p>Hello <strong>world</strong>.</p></article></main>');
  assert.doesNotMatch(out, /<(!doctype|html|head|body|title|meta|header|nav|footer)\b/i);
});

test('body_without_closing_tag', () => {
  assert.equal(articleHtml('<html><body><p>a</p>'), '<p>a</p>');
});

test('h1_becomes_h2', () => {
  assert.equal(articleHtml('<h1 id="x">Section</h1><p>t</p>'), '<h2 id="x">Section</h2><p>t</p>');
});

test('normal_article_unchanged', () => {
  const html = '<p>Look after your body and head.</p><h2>Why</h2><ul><li>a</li></ul>';
  assert.equal(articleHtml(html), html);
});
