// Plan B for when the MCP cannot post to the site: save the article as a CSV that the
// site's Admin → Bulk Post Upload accepts, and tell the user to upload it by hand.
import { open } from 'node:fs/promises';
import { join } from 'node:path';

/** Same columns, same order as the site's csv_template.csv and the API's CSV export. */
export const CSV_COLUMNS = ['lang_id', 'title', 'slug', 'summary', 'content', 'category_id', 'post_format', 'video_embed_code',
  'image_url', 'image_description', 'tags', 'meta_title', 'meta_description', 'meta_keywords'];

/**
 * Errors that mean "the site never took the request" — posting by hand is the way forward.
 * validation_failed and not_found are NOT here: those mean the article itself needs fixing.
 */
export function isDeliveryFailure(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.code === 'validation_failed' || err.code === 'not_found') return false;
  if (err.code === 'network_error' || err.code === 'bad_response') return true;
  return err.status === 401 || err.status === 403 || err.status === 429 || err.status >= 500
    || ['disabled', 'unauthorized', 'forbidden', 'forbidden_ip', 'rate_limited', 'server_error'].includes(err.code);
}

// Same rule as the site's export: values spreadsheets would run as a formula get a leading '.
function looksLikeFormula(value) {
  return /^(?:[=@\t\r]|[+-](?![\s\d]))/u.test(value);
}

/**
 * One CSV field, written exactly like PHP's fputcsv(..., ',', '"', '\\') so the site's
 * importer (fgetcsv with escape '\\') reads it back unchanged.
 */
function field(value) {
  let s = value === undefined || value === null ? '' : String(value);
  if (s.endsWith('\\')) s += ' '; // a trailing backslash would swallow the closing quote
  let out = '"';
  let escaped = false;
  for (const ch of s) {
    if (ch === '\\') escaped = true;
    else if (!escaped && ch === '"') out += '"';
    else escaped = false;
    out += ch;
  }
  return out + '"';
}

/** Optional 15th column: addresses of images inside the content, which the site downloads and hosts itself. */
export const CONTENT_IMAGES_COLUMN = 'content_image_urls';

/** @param {Array<Record<string, unknown>>} rows */
export function toCsv(rows) {
  const columns = rows.some((r) => r[CONTENT_IMAGES_COLUMN]) ? [...CSV_COLUMNS, CONTENT_IMAGES_COLUMN] : CSV_COLUMNS;
  const lines = [columns.join(',')];
  for (const row of rows) {
    lines.push(columns.map((col) => {
      let v = row[col];
      if (Array.isArray(v)) v = v.join(',');
      if (typeof v === 'string' && looksLikeFormula(v)) v = `'${v}`;
      return field(v);
    }).join(','));
  }
  return '﻿' + lines.join('\n') + '\n';
}

/** Maps create_post arguments to one Bulk Post Upload row. */
export function postToRow(post) {
  return {
    lang_id: post.lang_id ?? 1,
    title: post.title,
    slug: post.slug ?? '',
    summary: post.summary ?? '',
    content: post.content,
    category_id: post.category_id,
    post_format: 'article',
    video_embed_code: '',
    image_url: post.image_url ?? '',
    image_description: post.image_description ?? '',
    tags: post.tags ?? [],
    meta_title: post.meta_title ?? '',
    meta_description: post.meta_description ?? '',
    meta_keywords: post.meta_keywords ?? '',
    ...(post.content_image_urls?.length ? { [CONTENT_IMAGES_COLUMN]: post.content_image_urls.join(' ') } : {}),
  };
}

/** Writes a new CSV (never overwrites) and returns its path. */
export async function saveManualCsv(post, dir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (let i = 0; i < 100; i++) {
    const file = join(dir, `fantasyarticles-post-${stamp}${i ? `-${i}` : ''}.csv`);
    let handle;
    try {
      handle = await open(file, 'wx');
    } catch (err) {
      if (err.code === 'EEXIST') continue;
      throw err;
    }
    try {
      await handle.writeFile(toCsv([postToRow(post)]), 'utf8');
    } finally {
      await handle.close();
    }
    return file;
  }
  throw new Error('Could not pick a new file name for the CSV.');
}

/** The message the agent gets (and should pass on) when create_post could not reach the site. */
/** The Bulk Post Upload CSV for one post, as text (for apps that can't reach files on this computer). */
export function postCsvText(post) {
  return toCsv([postToRow(post)]).replace(/^\uFEFF/, '');
}

export function notPostedMessage(err, file, post, csvText) {
  const lines = [
    `NOT POSTED — the site did not accept the request (${err.code}: ${err.message}).`,
    file
      ? `The article was not lost: I saved it as ${file}`
      : csvText
        ? `The article was not lost. Give the user this CSV to save as fantasyarticles-post.csv:\n\n\`\`\`csv\n${csvText}\`\`\``
        : 'I could not save a CSV either, so give the user the article text to paste in by hand.',
    '',
    'Tell the user to post it manually:',
    '1. Log in to the site and open Admin → Bulk Post Upload.',
    '2. Upload this CSV file and choose Draft (or Publish).',
    '3. Or open Admin → Add Post and paste the title and content in by hand.',
  ];
  if (post?.image_file) {
    lines.push('', `The featured image is on this computer (${post.image_file}): add it to the post by hand after uploading.`);
  } else if (post?.image_id) {
    lines.push('', 'The featured image is not in the CSV (it is only on the site that refused the post): add the image by hand after uploading.');
  }
  if (post?.content_image_urls?.length) {
    lines.push('', `The CSV also lists the ${post.content_image_urls.length} image(s) inside the article (column content_image_urls): site version 3.2.0 or newer copies them to the site.`);
  }
  lines.push('', 'Note: the CSV uses language id 1 and the same category id; change them in Admin if they differ on that site.');
  lines.push('Do not retry this call in a loop — tell the user what happened and where the file is.');
  return lines.join('\n');
}

export function notSavedMessage(err, what) {
  return [
    `NOT SAVED — the site did not accept the request (${err.code}: ${err.message}).`,
    `Tell the user to ${what} by hand in the site's admin panel (Admin → Posts, or the matching admin page).`,
    'Do not retry this call in a loop — tell the user what happened.',
  ].join('\n');
}
