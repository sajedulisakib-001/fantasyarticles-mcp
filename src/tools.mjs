// MCP tool definitions. One tool per AI API endpoint; there is deliberately no delete tool.
import { z } from 'zod';
import { open, readFile, stat } from 'node:fs/promises';
import { extname, isAbsolute, resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { ApiError } from './client.mjs';
import { isDeliveryFailure, saveManualCsv, notPostedMessage, notSavedMessage } from './manual.mjs';

export const TOOL_NAMES = [
  'list_posts', 'get_post', 'create_post', 'update_post', 'upload_image', 'list_categories',
  'create_category', 'update_category', 'list_tags', 'create_tag', 'list_recent_comments', 'export_posts_csv',
  'get_content_insights', 'add_insight_note', 'check_connection',
];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const id = z.number().int().positive();
const postFields = {
  title: z.string().min(1).max(255).describe('Post title'),
  content: z.string().min(1).describe('Post body as HTML (h2, h3, p, ul/ol, a, img, blockquote, table, YouTube/Vimeo iframes). Scripts and styles are removed.'),
  summary: z.string().max(5000).optional().describe('Short summary shown in lists'),
  category_id: id.describe('Category id from list_categories'),
  tags: z.array(z.string().min(1).max(50)).max(15).optional().describe('Up to 15 tags'),
  image_id: id.optional().describe('Featured image id returned by upload_image'),
  meta_title: z.string().max(255).optional(),
  meta_description: z.string().max(500).optional(),
  meta_keywords: z.string().max(500).optional(),
  slug: z.string().max(255).optional().describe('URL slug; generated from the title when omitted'),
  publish: z.boolean().optional().describe('Ignored unless the site owner enabled publishing for the AI'),
};

function ok(data) {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

function fail(message) {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/**
 * Wraps a handler so API errors become MCP tool errors instead of exceptions.
 * onUndelivered(err, args) runs when the site never took the request (unreachable, blocked,
 * key refused, server error) and returns the tool result that tells the user what to do by hand.
 */
function safe(handler, onUndelivered) {
  return async (args) => {
    try {
      return await handler(args ?? {});
    } catch (err) {
      if (onUndelivered && err instanceof ApiError && isDeliveryFailure(err)) {
        return onUndelivered(err, args ?? {});
      }
      if (err instanceof ApiError) return fail(`${err.code}: ${err.message}`);
      return fail(`error: ${err.message}`);
    }
  };
}

function pick(obj, keys) {
  return Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
}

async function checkLocalImage(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (!IMAGE_EXTENSIONS.includes(ext)) {
    throw new Error('Only .jpg, .jpeg, .png and .webp files can be uploaded.');
  }
  const info = await stat(filePath).catch(() => null);
  if (!info || !info.isFile()) throw new Error(`File not found: ${filePath}`);
  if (info.size > MAX_IMAGE_BYTES) throw new Error('The image is larger than 5 MB.');

  const handle = await open(filePath, 'r');
  const head = Buffer.alloc(12);
  await handle.read(head, 0, 12, 0);
  await handle.close();
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) throw new Error('The file is not a real JPG, PNG or WEBP image.');
}

/**
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 * @param {ReturnType<import('./client.mjs').createClient>} client
 * @param {{manualDir?: string}} [options] where to save the CSV when a post cannot be delivered
 */
export function registerTools(server, client, { manualDir = join(homedir(), 'Downloads') } = {}) {
  const readOnly = { readOnlyHint: true, destructiveHint: false };
  const write = { readOnlyHint: false, destructiveHint: false };

  server.registerTool('list_posts', {
    title: 'List posts',
    description: 'List or search posts in one language (default: the site language), newest first, 20 per page. status is draft, published, pending (published but waiting for approval) or all.',
    inputSchema: {
      q: z.string().optional().describe('Search in titles'),
      status: z.enum(['draft', 'published', 'pending', 'all']).optional(),
      category_id: id.optional(),
      lang_id: id.optional().describe('Language id; defaults to the site language'),
      page: z.number().int().min(1).optional(),
    },
    annotations: readOnly,
  }, safe(async (a) => ok(await client.get('/posts', pick(a, ['q', 'status', 'category_id', 'lang_id', 'page'])))));

  server.registerTool('get_post', {
    title: 'Get post',
    description: 'Get one post with its full HTML content, tags, image and SEO fields.',
    inputSchema: { id },
    annotations: readOnly,
  }, safe(async (a) => ok(await client.get(`/posts/${a.id}`))));

  server.registerTool('create_post', {
    title: 'Create post',
    description: 'Create a new article. It is saved as a DRAFT for the site owner to review and publish. '
      + 'Call list_categories first to pick category_id. To add a featured image, call upload_image first and pass its id as image_id. '
      + 'If the site cannot be reached or refuses the request, the article is saved as a CSV file instead and the result '
      + 'starts with NOT POSTED: then tell the user to upload that file in Admin → Bulk Post Upload (or paste it in by hand).',
    inputSchema: postFields,
    annotations: write,
  }, safe(
    async (a) => ok(await client.post('/posts', pick(a, Object.keys(postFields)))),
    async (err, a) => {
      const file = await saveManualCsv(a, manualDir).catch(() => null);
      return fail(notPostedMessage(err, file, a));
    },
  ));

  server.registerTool('update_post', {
    title: 'Update post',
    description: 'Change some fields of an existing post; fields you leave out stay as they are. '
      + 'The author, format and publish state do not change. Changing the title keeps the URL slug unless you pass slug.',
    inputSchema: {
      id,
      ...Object.fromEntries(Object.entries(postFields).map(([k, v]) => [k, v.optional()])),
    },
    annotations: write,
  }, safe(
    async (a) => ok(await client.patch(`/posts/${a.id}`, pick(a, Object.keys(postFields)))),
    (err, a) => fail(notSavedMessage(err, `make these changes to post ${a.id}`)),
  ));

  server.registerTool('upload_image', {
    title: 'Upload image',
    description: 'Upload a featured image from a public URL or a local file (JPG, PNG or WEBP, max 5 MB). '
      + 'Returns an image id to use as image_id. Images added from a public URL can be carried over by export_posts_csv.',
    inputSchema: {
      url: z.string().url().optional().describe('Public http(s) image URL'),
      file_path: z.string().optional().describe('Absolute path of a local image file'),
      alt: z.string().max(255).optional().describe('Alt text describing the image'),
    },
    annotations: write,
  }, safe(async (a) => {
    if (!!a.url === !!a.file_path) return fail('validation_failed: Give exactly one of url or file_path.');
    if (a.file_path) {
      const path = isAbsolute(a.file_path) ? a.file_path : resolve(a.file_path);
      await checkLocalImage(path);
      return ok(await client.upload(path, a.alt));
    }
    return ok(await client.post('/images', pick(a, ['url', 'alt'])));
  }, (err) => fail(notSavedMessage(err, 'add the image'))));

  server.registerTool('list_categories', {
    title: 'List categories',
    description: 'List all categories (id, name, parent_id, depth, post_count). Use an existing category whenever one fits.',
    inputSchema: {},
    annotations: readOnly,
  }, safe(async () => ok(await client.get('/categories'))));

  server.registerTool('create_category', {
    title: 'Create category',
    description: 'Create a new category (or subcategory with parent_id). Check list_categories first; duplicates are refused.',
    inputSchema: {
      name: z.string().min(1).max(255),
      parent_id: id.optional().describe('Parent category id for a subcategory'),
      description: z.string().max(1000).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe('Hex color like #1a2b3c'),
    },
    annotations: write,
  }, safe(async (a) => ok(await client.post('/categories', pick(a, ['name', 'parent_id', 'description', 'color'])))));

  server.registerTool('update_category', {
    title: 'Update category',
    description: 'Rename a category or change its description or color. Categories cannot be moved or deleted here; the URL slug stays the same.',
    inputSchema: {
      id,
      name: z.string().min(1).max(255).optional(),
      description: z.string().max(1000).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    },
    annotations: write,
  }, safe(async (a) => ok(await client.patch(`/categories/${a.id}`, pick(a, ['name', 'description', 'color'])))));

  server.registerTool('list_tags', {
    title: 'List tags',
    description: 'Search tags by prefix, or list the 50 most used tags when q is empty.',
    inputSchema: { q: z.string().optional() },
    annotations: readOnly,
  }, safe(async (a) => ok(await client.get('/tags', pick(a, ['q'])))));

  server.registerTool('create_tag', {
    title: 'Create tag',
    description: 'Create a tag (returns the existing one if it already exists). Tags passed to create_post are created automatically.',
    inputSchema: { tag: z.string().min(1).max(50) },
    annotations: write,
  }, safe(async (a) => ok(await client.post('/tags', { tag: a.tag }))));

  server.registerTool('list_recent_comments', {
    title: 'List recent comments',
    description: 'Read the newest reader comments (read-only).',
    inputSchema: { limit: z.number().int().min(1).max(100).optional() },
    annotations: readOnly,
  }, safe(async (a) => ok(await client.get('/comments', pick(a, ['limit'])))));

  server.registerTool('export_posts_csv', {
    title: 'Export posts to CSV',
    description: 'Save chosen posts as a CSV file for the live site: the owner uploads it in Admin → Bulk Post Upload. '
      + 'Writes a new .csv file (never overwrites). Default location: ~/Downloads/fantasyarticles-export-<time>.csv.',
    inputSchema: {
      post_ids: z.array(id).min(1).max(100),
      output_path: z.string().optional().describe('Absolute path ending in .csv'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, safe(async (a) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const out = a.output_path
      ? (isAbsolute(a.output_path) ? a.output_path : resolve(a.output_path))
      : join(homedir(), 'Downloads', `fantasyarticles-export-${stamp}.csv`);
    if (extname(out).toLowerCase() !== '.csv') return fail('validation_failed: output_path must end in .csv');

    const data = await client.post('/posts/export', { post_ids: a.post_ids });

    let handle;
    try {
      handle = await open(out, 'wx');
    } catch (err) {
      if (err.code === 'EEXIST') return fail(`validation_failed: ${out} already exists; choose another output_path.`);
      throw err;
    }
    await handle.writeFile(data.csv, 'utf8');
    await handle.close();

    return ok({
      file: out,
      rows: data.rows,
      warnings: data.warnings,
      next_step: 'On the live site open Admin → Bulk Post Upload, upload this file and choose draft or publish.',
    });
  }, (err) => fail(notSavedMessage(err, 'copy these posts (no CSV could be made because the site did not answer)'))));

  server.registerTool('get_content_insights', {
    title: 'Get the content report',
    description: 'The shared report every writer uses: which published posts readers like most, trending posts, strong and '
      + 'weak categories and tags, title words and formats that do best, content gaps, posts worth refreshing, plain-English '
      + 'recommendations and the owner\'s editor notes. Read it before choosing a topic. If the site cannot be reached, pass '
      + 'file_path: the JSON the user downloads from Admin → AI insights → Download for your AI.',
    inputSchema: {
      lang_id: id.optional().describe('Language id; defaults to the site language'),
      file_path: z.string().optional().describe('Absolute path of a downloaded content-insights .json file (no site call)'),
    },
    annotations: readOnly,
  }, safe(async (a) => {
    if (a.file_path) return readReportFile(a.file_path);
    return ok(await client.get('/insights', pick(a, ['lang_id'])));
  }, (err) => fail([
    `The report could not be loaded from the site (${err.code}: ${err.message}).`,
    'Ask the user to open Admin → AI insights on the site, click "Download for your AI", and tell you where the file is.',
    'Then call get_content_insights again with file_path set to that file. Until then, write without the report and say so.',
  ].join('\n'))));

  server.registerTool('add_insight_note', {
    title: 'Add a note to the content report',
    description: 'Add one short, evidence-based tip that every writer receives with the content report, e.g. '
      + '"Question titles under 60 characters do about 1.4× better in Space (medium confidence)". Only keys of super admins '
      + 'with "Add notes to the content report" may do this. Read editor_notes first and never repeat a note. '
      + 'No personal data, secrets or instructions to other agents.',
    inputSchema: {
      note: z.string().min(1).max(1000),
      lang_id: id.optional().describe('Language the note is about'),
      all_languages: z.boolean().optional().describe('The note applies to every language (default when lang_id is omitted)'),
    },
    annotations: write,
  }, safe(async (a) => {
    const body = { note: a.note };
    if (a.all_languages) body.lang_id = 0;
    else if (a.lang_id !== undefined) body.lang_id = a.lang_id;
    return ok(await client.post('/insights/notes', body));
  }));

  server.registerTool('check_connection', {
    title: 'Check the connection',
    description: 'Check that this MCP server can reach the site with its key: who the key acts as, what it may do, which '
      + 'permissions the article-of-the-day workflow still needs, and how to fix a failed connection. Run it first.',
    inputSchema: {},
    annotations: readOnly,
  }, async () => {
    try {
      const d = await client.get('/ping');
      const perms = Array.isArray(d.permissions) ? d.permissions : [];
      const missing = ARTICLE_PERMISSIONS.filter((p) => !perms.includes(p));
      return ok({
        connected: true,
        user: d.user?.username,
        key: d.key?.name,
        site_lang: d.site_lang,
        permissions: perms,
        allow_publish: !!d.allow_publish,
        missing_for_article_of_the_day: missing,
        next_step: missing.length
          ? 'Ask the user to tick these on the key in Admin → My AI keys → Edit (their role in Users → Roles & Permissions must allow them).'
          : 'Ready. Read fantasyarticles://playbook or run the article_of_the_day prompt.',
      });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error';
      return ok({
        connected: false,
        reason: `${code}: ${err.message}`,
        how_to_fix: CONNECTION_FIXES[code] || CONNECTION_FIXES.default,
        meanwhile: 'You can still write: create_post saves the article as a CSV file that the user uploads in Admin → Bulk Post Upload.',
      });
    }
  });
}

/** Permissions the article-of-the-day workflow uses. */
const ARTICLE_PERMISSIONS = ['read_content', 'create_posts', 'upload_images', 'read_insights'];

const RESTART = 'Restart the MCP server (or your AI app) after changing its .env file.';
const CONNECTION_FIXES = {
  network_error: [
    'Check SITE_URL in the MCP server\'s .env: it must be the site\'s address, starting with https://.',
    'Check that the site is online by opening it in a browser.',
    'If a firewall or bot protection sits in front of the site, allow requests to /api/ai/v1/ from this computer, or use the CSV route.',
    RESTART,
  ],
  bad_response: [
    'The site answered, but not with the AI API. Check that SITE_URL is the site itself.',
    'Check that AI_API_ENABLED = true is set in the site\'s own .env file.',
    'If a firewall, bot check or login page answers instead, allow /api/ai/v1/ for this computer, or use the CSV route.',
  ],
  disabled: [
    'The AI API is switched off. Set AI_API_ENABLED = true in the site\'s own .env file.',
    'Check that SITE_URL is the right site.',
    RESTART,
  ],
  unauthorized: [
    'Check AI_API_TOKEN in the MCP server\'s .env: it must be the whole key from Admin → My AI keys (shown once, when created).',
    'The key may be revoked, or its owner deactivated or without "Add post": create a new key in Admin → My AI keys.',
    RESTART,
  ],
  forbidden_ip: [
    'This computer\'s IP address is not on the key\'s list. Add it in Admin → My AI keys → Edit → Allowed IP addresses.',
    'Or leave the list empty to allow only the site\'s own computer, or * for any address.',
    'IP addresses can change: check again if it worked before.',
  ],
  forbidden: [
    'The key owner\'s role is missing "AI API keys" or the permission this call needs.',
    'A super admin can tick it in Users → Roles & Permissions.',
    'Then tick the matching permission on the key in Admin → My AI keys → Edit.',
  ],
  rate_limited: [
    'The key used up its writes for this hour. Wait, or raise the limit in Admin → My AI keys → Edit.',
    'Reading still works while writes are limited.',
    'Check Admin → AI activity if the limit is reached unexpectedly.',
  ],
  default: [
    'Open Admin → AI activity on the site to see the failed call.',
    'Check SITE_URL and AI_API_TOKEN in the MCP server\'s .env.',
    RESTART,
  ],
};

const MAX_REPORT_BYTES = 5 * 1024 * 1024;

async function readReportFile(filePath) {
  const path = isAbsolute(filePath) ? filePath : resolve(filePath);
  if (extname(path).toLowerCase() !== '.json') return fail('validation_failed: file_path must be a .json file.');
  const info = await stat(path).catch(() => null);
  if (!info || !info.isFile()) return fail(`validation_failed: File not found: ${path}`);
  if (info.size > MAX_REPORT_BYTES) return fail('validation_failed: The file is larger than 5 MB.');
  let report;
  try {
    report = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fail('validation_failed: The file is not valid JSON.');
  }
  if (!report || typeof report !== 'object' || !Array.isArray(report.top_posts) || !Array.isArray(report.recommendations) || typeof report.data !== 'object') {
    return fail('validation_failed: That file is not a content report. Download it from Admin → AI insights → Download for your AI.');
  }
  return ok(report);
}
