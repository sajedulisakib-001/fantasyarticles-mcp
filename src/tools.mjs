// MCP tool definitions. One tool per AI API endpoint; there is deliberately no delete tool.
import { metaKeywords } from './seo.mjs';
import { SOURCES } from './imageSources.mjs';
import { photosCommand } from './photoKeys.mjs';
import { isPlugin } from './env.mjs';
import { z } from 'zod';
import { open, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { homedir } from 'node:os';
import { createWorkFolder } from './workFolder.mjs';
import { REQUIRED_SKILLS, installedSkills } from './skills.mjs';
import { getArticle, keep } from './session.mjs';
import { ApiError } from './client.mjs';
import { isDeliveryFailure, saveManualCsv, notPostedMessage, notSavedMessage, postCsvText } from './manual.mjs';
import { articleHtml } from './html.mjs';
import { connectionHelp } from './help.mjs';
import { searchImages, lookupImageRef, rememberCredit, ownCredit, keepImage, keptImage, imageByUrl, figureHtml, fileOrigin, imageInfo } from './images.mjs';
import { previewOf } from './imageEdit.mjs';
import { machineInfo } from './machine.mjs';
import { checkArticle, peekVerification, consumeVerification, ARTICLE_TYPES, SUBJECTS } from './verify.mjs';
import { fetchPage as guardedFetchPage } from './netguard.mjs';
import { LIMITS } from './rules.mjs';
import { VERSION, UPDATE_COMMAND, restartNotice } from './update.mjs';
import { updateMcp } from './updateNow.mjs';

/** Post fields with the content reduced to the article (never a whole web page). */
const withArticle = (a) => (typeof a.content === 'string' ? { ...a, content: articleHtml(a.content) } : a);
/** A new post never has empty meta keywords: without any, the tags are used. */
const withKeywords = (a) => (a.meta_keywords?.trim() ? a : { ...a, meta_keywords: metaKeywords('', a.tags) });

export const TOOL_NAMES = [
  'list_posts', 'get_post', 'create_post', 'update_post', 'upload_image', 'list_categories',
  'create_category', 'update_category', 'list_tags', 'create_tag', 'list_recent_comments', 'export_posts_csv',
  'get_content_insights', 'add_insight_note', 'check_connection', 'find_images', 'check_article', 'update_mcp',
];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

const id = z.number().int().positive();
const postFields = {
  title: z.string().min(1).max(255).describe('Post title'),
  content: z.string().min(1).describe('The article body only, as an HTML fragment: h2, h3, p, ul/ol, li, a, img, blockquote, table, strong, em, YouTube/Vimeo iframes. Never a whole page: no <!DOCTYPE>, <html>, <head>, <body>, <header>, <nav>, <footer>, <h1>, <style> or <script> (the title field is the h1).'),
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
 * @param {{manualDir?: string, remote?: boolean}} [options] manualDir: where to save the CSV when a post cannot be delivered.
 *   remote: the app connects over the network (HTTP mode): no tool reads or writes files on this computer;
 *   CSVs are returned as text instead.
 */
export function registerTools(server, client, { manualDir = join(homedir(), 'Downloads'), remote = false, gate, trust, workFolder = createWorkFolder(server, { saveDir: manualDir }), imagesFetch = fetch, fetchPage = guardedFetchPage, siteUrl } = {}) {
  const postKeys = Object.keys(postFields);

  /** The body to save: cleaned content plus the image credit (caption and a line under the article). */
  const withCredit = (body, v) => {
    if (v.imageId && (body.image_id === undefined || body.image_id === null)) body.image_id = Number(v.imageId);
    Object.assign(body, v.seo); // The checked search title, description and slug
    if (v.credit && body.content !== undefined) {
      body.content = `${body.content}\n${v.credit.html}`;
      body.image_description = v.credit.text.slice(0, 255);
    }
    return body;
  };

  /** The upload result, with the HTML for using the image inside the article. */
  /** Puts an uploaded image into the article's notebook, so that a section can show it with [image id]. */
  const intoNotebook = (data, a, credit, html) => {
    const article = a.article_id ? getArticle(a.article_id) : null;
    if (!article) return false;
    article.images = [...article.images.filter((i) => i.id !== String(data.id)), { id: String(data.id), alt: a.alt, caption: a.caption, html, credit, info: imageInfo(data.id) }];
    keep(a.article_id);
    return true;
  };
  const uploaded = (data, a, credit) => {
    const html = data.url_big ? figureHtml(data.url_big, a.alt, a.caption, credit) : undefined;
    if (intoNotebook(data, a, credit, html)) {
      return { id: data.id, credit: credit.text, next_step: `Kept in the notebook. The first image is the featured one (or set image_id with save_notes); show the others inside a section by writing [image ${data.id}] on its own line. Call next_step to go on.` };
    }
    return { ...data, credit: credit.text, ...(html ? { html } : {}),
      next_step: 'Featured image: pass this id as image_id. Inside the article: paste html exactly. Tell check_article what each image shows (images_checked).' };
  };

  const keptResult = (id, a, credit, url, err) => ({
    ...(intoNotebook({ id }, a, credit, url ? figureHtml(url, a.alt, a.caption, credit) : undefined) ? { kept: 'in the notebook' } : {}), id, offline: true, credit: credit.text,
    ...(url ? { html: figureHtml(url, a.alt, a.caption, credit) }
      : { inside_the_article: 'Not possible for a local or edited file while the site is offline: use it as the featured image, or upload the original by image_ref.' }),
    note: `The site did not take the image (${err.code}), so it is kept on this computer under this temporary id. `
      + 'Use it as image_id with check_article and create_post as usual: create_post uploads the image if the site is back, '
      + 'or puts its address in the CSV for Bulk Post Upload.',
  });

  const urlsOf = (d) => [d.url_big, d.url_mid, d.url_small].filter(Boolean);
  /** Kept images shown inside this content: [{ url, image }]. */
  const keptInside = (content) => [...String(content || '').matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)]
    .map((m) => m[1]).filter((u, i, all) => all.indexOf(u) === i)
    .map((src) => { const url = src.replace(/&amp;/g, '&'); return { src, url, image: keptImage(imageByUrl(url)?.id) }; }).filter((x) => x.image?.url);

  /** Uploads kept images that are inside the content and puts the site's own addresses in. */
  const hostInside = async (content) => {
    let out = content;
    for (const k of keptInside(content)) {
      const data = await uploadKept(k.image);
      if (data.url_big) out = out.replaceAll(`src="${k.src}"`, `src="${data.url_big}"`);
    }
    return out;
  };

  /** Uploads a kept image now and returns the site's answer (id and addresses). */
  const uploadKept = async (k) => {
    const data = k.url ? await client.post('/images', { url: k.url, alt: k.alt }) : await client.upload(k.path, k.alt);
    rememberCredit(data.id, k.credit, { ...k.info, urls: urlsOf(data) });
    return data;
  };
  /** Compares the saved post with what was sent: a post must not lose its images unnoticed. */
  const withImageCheck = (data, sent) => {
    const count = (html) => (String(html || '').match(/<img\b/gi) || []).length;
    const problems = [];
    if (sent.image_id && 'image_id' in data && (String(data.image_id) !== String(sent.image_id) || !data.image_url)) problems.push(`the featured image ${sent.image_id} is not shown in the post`);
    if ('content' in data && count(data.content) < count(sent.content)) problems.push(`${count(sent.content) - count(data.content)} image(s) inside the article were removed by the site`);
    if (!problems.length) return { ...data, images_in_post: { featured: Boolean(sent.image_id), inside_the_article: count(sent.content) } };
    return { ...data, IMAGE_PROBLEM: `The post is saved, but ${problems.join(', and ')}. Try update_post once with id ${data.id} and the image_id. If it stays, tell the user the post has no image and which image id to pick in Admin → Posts → Edit. Never report the images as done.` };
  };
  const gateFail = (reason) => fail(`validation_failed: ${reason} Run check_article on the final article (title, content, image_id, sources, skills) and pass the verification_id it returns.`);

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

  server.registerTool('check_article', {
    title: 'Check the article before saving',
    description: 'Required before create_post (and before update_post changes content). Opens every source page and checks that '
      + `your quote really appears there, that enough sources (at least ${LIMITS.sources} from ${LIMITS.sites} different sites) are verified, opened with read_source and linked in the article, that every number is on a source page, `
      + 'that the research receipts are enough, '
      + 'that every image came from upload_image (licence and credit known) and was looked at, that '
      + 'the humanizer was run (skills_used), the length, the rules of the article type ' + `(history and biography: real dates; news: the date; `
      + 'fact check: a verdict; health and money: not-advice line), and that the site has no post with the same title. '
      + `Gives a quality score (at least ${LIMITS.score} of 100 is needed) and returns errors to fix, or a verification_id. `
      + 'For each source give the page URL and one sentence copied EXACTLY from that page (20–300 characters) that supports your text.',
    inputSchema: {
      article_id: z.string().max(100).describe('The ARTICLE ID that start_article gave you'),
      title: z.string().min(1).max(255),
      article_type: z.enum(ARTICLE_TYPES).describe('The article type (get_playbook part "article_types"); its rules are checked'),
      subject: z.enum(SUBJECTS).describe('The subject area (get_playbook part "subjects")'),
      content: z.string().min(1).describe('The final article HTML exactly as you will save it'),
      post_id: id.optional().describe('When you change a post that already exists: its id'),
      seo: z.object({
        focus_keyword: z.string().min(2).max(80).describe('The 2 to 5 words a reader would type to find this article; its words belong in the title, the first 100 words, the slug and both fields below'),
        meta_title: z.string().min(1).max(255).describe('Title in search results: 25 to 60 characters'),
        meta_description: z.string().min(1).max(500).describe('Text under it: 120 to 160 characters, what the reader will get'),
        slug: z.string().min(1).max(255).describe('Page address: short, lowercase Latin letters, with hyphens'),
      }).optional().describe('Required for a new article; create_post saves these fields'),
      image_id: id.optional().describe('Featured image id from upload_image'),
      images_checked: z.array(z.object({ image_id: id, shows: z.string().min(15).max(400).describe('What you saw when you looked at it, and why it is right for this article (subject, place, time)') })).max(10).optional()
        .describe('One entry for the featured image and for every image inside the article, after looking at each with fetch_image'),
      sources: z.array(z.object({
        url: z.string().url().describe('The page you used'),
        quote: z.string().max(400).describe('A sentence copied exactly from that page'),
      })).min(1).max(40),
      derived_numbers: z.array(z.object({
        value: z.string().min(1).max(60).describe('The number as written in the article, e.g. "about 1.5 million"'),
        working: z.string().min(3).max(300).describe('How you got it from numbers on the sources, e.g. "1,483,211 rounded" or "1969 - 1903 = 66"'),
      })).max(30).optional().describe('Numbers you worked out (sums, rounding, conversions, ages) that are not on a source page as such'),
      skills_used: z.array(z.object({ name: z.string().min(1).max(100), purpose: z.string().max(300).optional() })).max(20).optional()
        .describe('Skills you used for this article and what for'),
      required_skills_installed: z.array(z.string().min(1).max(100)).max(20).optional()
        .describe('Not needed any more: the server looks for the skills itself'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, safe(async (a) => {
    const r = await checkArticle(a, { client, siteUrl, fetchPage, trust });
    const { errors: more, report } = r.passed && gate?.check ? await gate.check(a) : { errors: [] };
    if (!more.length) return ok(report ? { ...r, check_report: { ...report, note: 'Give the user this file and this verdict; the server wrote it.' } } : r);
    const { verification_id: _, ...rest } = r;
    return ok({ ...rest, passed: false, errors: more, next_step: 'Do what the errors say, then call check_article again.' });
  }));

  const createPostConfig = {
    title: 'Create post',
    description: 'Save a checked article as a DRAFT for the site owner to review and publish. Requires the verification_id from '
      + 'check_article for exactly this content (start_article explains the whole process). The image credit is added automatically. '
      + 'Call list_categories first to pick category_id. '
      + 'If the site cannot be reached or refuses the request, the article is saved as a CSV file instead and the result '
      + 'starts with NOT POSTED: then tell the user to upload that file in Admin → Bulk Post Upload (or paste it in by hand).',
    inputSchema: {
      ...postFields,
      summary: z.string().min(40).max(5000).describe('Required: 1–2 sentences shown in lists'),
      meta_description: z.string().min(LIMITS.metaDescriptionMin).max(LIMITS.metaDescriptionMax).describe('Required: 140 to 155 characters is best for search results'),
      tags: z.array(z.string().min(1).max(50)).min(LIMITS.tagsMin).max(LIMITS.tagsMax).describe(`Required: ${LIMITS.tagsMin} to ${LIMITS.tagsMax} tags, reuse existing ones (list_tags)`),
      verification_id: z.string().max(100).describe('From check_article'),
    },
    annotations: write,
  };
  const createPost = safe(
    async (a) => {
      const art = withKeywords(withArticle(a));
      const v = peekVerification(a.verification_id, art.content, a.image_id);
      if (!v.ok) return gateFail(v.reason);
      const body = withCredit(pick(art, postKeys), v);
      const k = keptImage(body.image_id);
      if (k) body.image_id = (await uploadKept(k)).id;
      body.content = await hostInside(body.content);
      const data = await client.post('/posts', body);
      consumeVerification(a.verification_id);
      return ok({ ...withImageCheck(data, body), next_step: 'Now do the REPORT step: tell the user the post id and title, the sources, the image and its credit, '
        + 'the skills you used, and give them the sharing pieces (playbook step 10).' });
    },
    async (err, a) => {
      const art = withKeywords(withArticle(a));
      const v = peekVerification(a.verification_id, art.content, a.image_id);
      const post = v.ok ? { ...art, ...withCredit(pick(art, postKeys), v) } : { ...art };
      const k = keptImage(post.image_id);
      if (k) {
        delete post.image_id;
        if (k.url) post.image_url = k.url;
        else post.image_file = k.path;
        if (!post.image_description) post.image_description = k.credit.text.slice(0, 255);
      }
      post.content_image_urls = keptInside(post.content).map((x) => x.url);
      if (remote) return fail(notPostedMessage(err, null, post, postCsvText(post)));
      const file = await saveManualCsv(post, manualDir).catch(() => null);
      return fail(notPostedMessage(err, file, post));
    },
  );
  server.registerTool('create_post', createPostConfig, createPost);

  server.registerTool('update_post', {
    title: 'Update post',
    description: 'Change some fields of an existing post; fields you leave out stay as they are. '
      + 'Changing content needs a verification_id from check_article for the new content (pass post_id there). '
      + 'The author, format and publish state do not change. Changing the title keeps the URL slug unless you pass slug.',
    inputSchema: {
      id,
      ...Object.fromEntries(Object.entries(postFields).map(([k, v]) => [k, v.optional()])),
      verification_id: z.string().max(100).optional().describe('From check_article; required when content changes'),
    },
    annotations: write,
  }, safe(
    async (a) => {
      const art = withArticle(a);
      let body = pick(art, postKeys);
      if (art.content !== undefined) {
        const v = peekVerification(a.verification_id, art.content, a.image_id);
        if (!v.ok) return gateFail(v.reason);
        body = withCredit(body, v);
        const k = keptImage(body.image_id);
        if (k) body.image_id = (await uploadKept(k)).id;
        body.content = await hostInside(body.content);
        const data = await client.patch(`/posts/${a.id}`, body);
        consumeVerification(a.verification_id);
        return ok(withImageCheck(data, body));
      }
      return ok(withImageCheck(await client.patch(`/posts/${a.id}`, body), body));
    },
    (err, a) => fail(notSavedMessage(err, `make these changes to post ${a.id}`)),
  ));

  server.registerTool('find_images', {
    title: 'Find licensed images',
    description: 'Search openly licensed images the site may use, on any subject (CC0, public domain, CC BY, CC BY-SA from Flickr, Wikimedia, '
      + 'NASA, iNaturalist, museums …, and Pexels and Pixabay when the user added their free keys; never non-commercial or no-derivatives). Each result has an image_ref, licence, creator, source page and credit. '
      + 'Pick one that truly shows the article\'s subject, look at it with fetch_image, then call upload_image with its image_ref and good alt text. '
      + 'Use short, concrete search words (e.g. "octopus reef", not a sentence); try 2 or 3 searches if needed.',
    inputSchema: {
      query: z.string().min(2).max(200).describe('What the image should show'),
      source: z.enum(['openverse', 'wikimedia', ...Object.keys(SOURCES)]).optional().describe('Leave out to search the sources together. nasa: space, Earth and rockets; nature: animals and plants (use the species name); art: old paintings and objects; pexels and pixabay: stock photos of everyday subjects'),
      page: z.number().int().min(1).max(10).optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (a) => {
    try {
      const images = await searchImages(a.query, { fetchImpl: imagesFetch, page: a.page, source: a.source });
      const missing = Object.values(SOURCES).filter((s) => s.key && !process.env[s.key]).map((s) => s.name);
      return ok({
        images,
        next_step: images.length
          ? 'Choose the image that best shows the subject (check the title and source page), look at it with fetch_image, then call upload_image with its image_ref (or edit it first with edit_image). The credit is added to the post automatically.'
          : a.source ? `${a.source} alone has no usable image for this. Search again without source, so that all the free sources are searched, with 1 to 3 words for a thing a camera can see ("atomic clock", not "relativity").`
            : 'No usable image found: search again with 1 to 3 words for a thing a camera can see ("atomic clock", not "relativity").',
        ...(missing.length ? { more_photos: `${missing.join(' and ')} can be added with a free key. Only if the user wants more photos: ${remote ? 'the owner of this server can add it' : `show them this command for a terminal (never ask for a key in the chat): ${photosCommand(isPlugin())}`}` } : {}),
      });
    } catch (err) {
      if (err.code === 'image_key_missing') return fail(`${err.message}. Use another source.${remote ? '' : ` If the user wants it, they can run this in a terminal: ${photosCommand(isPlugin())}`}`);
      return fail(`The image search could not be reached (${err.message}). Try again in a minute, or ask the user for an image of their own`
        + (remote ? '.' : ' (a local file: upload_image with file_path and credit).'));
    }
  });

  server.registerTool('upload_image', {
    title: 'Upload image',
    description: (remote
      ? 'Upload an image chosen with find_images (pass its image_ref), for the top of the post or inside the article. '
      : 'Upload an image for the top of the post or inside the article: an image chosen with find_images (pass image_ref), a file from fetch_image or edit_image (file_path), or a local file the user gave you or '
        + 'that you generated (file_path plus credit, e.g. "Photo by the author" or "AI-generated image"). ')
      + 'A free image from another website needs use_web_image first; other web images are not allowed (copyright). JPG, PNG or WEBP, max 5 MB. Returns the image id and the html for using it inside the article; '
      + ' the credit is added to the post automatically. If the site can\'t be reached, the image '
      + 'is kept on this computer under a temporary id (offline: true): use it the same way, and create_post uploads it later or '
      + 'puts it in the CSV.',
    inputSchema: {
      image_ref: z.string().max(100).optional().describe('image_ref from find_images'),
      ...(remote ? {} : {
        file_path: z.string().optional().describe('Path of an image file in your working folder (the user\'s own or generated); files elsewhere are refused'),
        credit: z.string().min(3).max(200).optional().describe('Who made the user\'s own or a generated image, e.g. "Photo by the author" or "AI-generated image". Not needed for files from fetch_image or edit_image'),
        derived_from: z.string().max(100).optional().describe('image_ref of the licensed original, when you edited it in another tool (Canva, GIMP …): keeps its credit and licence'),
        generated: z.boolean().optional().describe('true when an AI made this image'),
      }),
      article_id: z.string().max(100).optional().describe('The ARTICLE ID: the image is then kept in the article\'s notebook'),
      alt: z.string().min(5).max(255).describe('Alt text: what the image shows, for readers who can\'t see it'),
      caption: z.string().max(250).optional().describe('For an image inside the article: one sentence on what it shows and why it matters'),
    },
    annotations: write,
  }, safe(async (a) => {
    if (!!a.image_ref === !!a.file_path) {
      return fail(remote
        ? 'validation_failed: Give the image_ref of an image from find_images.'
        : 'validation_failed: Give exactly one of image_ref (from find_images) or file_path (a local file, with credit).');
    }
    if (a.image_ref) {
      const img = lookupImageRef(a.image_ref);
      if (!img) return fail('validation_failed: Unknown or expired image_ref. Call find_images again and use one of its image_refs.');
      const info = { viewed: img.viewed, width: img.width };
      try {
        const data = await client.post('/images', { url: img.url, alt: a.alt });
        rememberCredit(data.id, img.credit, { ...info, urls: urlsOf(data) });
        return ok(uploaded(data, a, img.credit));
      } catch (err) {
        // The site couldn't download it (a busy or strict image host): send the copy that fetch_image saved.
        if (img.file && err instanceof ApiError && err.status === 422) {
          const data = await client.upload(img.file, a.alt);
          rememberCredit(data.id, img.credit, { ...info, urls: urlsOf(data) });
          return ok(uploaded(data, a, img.credit));
        }
        if (!(err instanceof ApiError && isDeliveryFailure(err))) throw err;
        return ok(keptResult(keepImage({ url: img.url, alt: a.alt, credit: img.credit, info }), a, img.credit, img.url, err));
      }
    }
    let path;
    try { path = await workFolder.allow(a.file_path); } catch (err) { return fail(err.message); }
    await checkLocalImage(path);
    const bytes = await readFile(path);
    const origin = fileOrigin(bytes);
    const from = a.derived_from ? lookupImageRef(a.derived_from) : null;
    if (a.derived_from && !from) return fail('validation_failed: Unknown or expired derived_from. Use the image_ref of the original from find_images.');
    if (!a.credit && !origin && !from) return fail('validation_failed: A local image needs a credit: who made it (e.g. "Photo by the author" or "AI-generated image").');
    // A licensed original keeps its own credit and licence, whatever credit was given.
    const credit = origin ? origin.credit : from ? from.editedCredit : ownCredit(a.generated && !/\bAI\b/.test(a.credit) ? `AI-generated image (${a.credit})` : a.credit);
    const info = { viewed: true, generated: !origin && !from && (a.generated === true || /\bAI\b|generated/i.test(a.credit)), width: (await previewOf(bytes).catch(() => null))?.width ?? null };
    try {
      const data = await client.upload(path, a.alt);
      rememberCredit(data.id, credit, { ...info, urls: urlsOf(data) });
      return ok(uploaded(data, a, credit));
    } catch (err) {
      if (!(err instanceof ApiError && isDeliveryFailure(err))) throw err;
      return ok(keptResult(keepImage({ path, alt: a.alt, credit, info }), a, credit, null, err));
    }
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
    description: remote
      ? 'Make a CSV of chosen posts for the live site and return it as text: the user saves it as a .csv file and uploads it in Admin → Bulk Post Upload.'
      : 'Save chosen posts as a CSV file for the live site: the owner uploads it in Admin → Bulk Post Upload. '
        + 'Writes a new .csv file (never overwrites). Default location: ~/Downloads/fantasyarticles-export-<time>.csv.',
    inputSchema: {
      post_ids: z.array(id).min(1).max(100),
      ...(remote ? {} : { output_path: z.string().optional().describe('Path in your working folder, ending in .csv') }),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, safe(async (a) => {
    if (remote) {
      const data = await client.post('/posts/export', { post_ids: a.post_ids });
      return ok({
        csv: data.csv,
        rows: data.rows,
        warnings: data.warnings,
        next_step: 'Give the user this CSV to save as a .csv file, then upload it on the live site in Admin → Bulk Post Upload (draft or publish).',
      });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const out = a.output_path
      ? await workFolder.allow(a.output_path).catch((err) => err)
      : join(manualDir, `fantasyarticles-export-${stamp}.csv`);
    if (out instanceof Error) return fail(out.message);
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
      + 'recommendations and the owner\'s editor notes. A light hint for ties, repeats, titles and formats, not the source of the topic (playbook step 2; see start_article or get_playbook).'
      + (remote ? '' : ' If the site cannot be reached, pass file_path: the JSON the user downloads from Admin → AI insights → Download for your AI and puts in your working folder.'),
    inputSchema: {
      lang_id: id.optional().describe('Language id; defaults to the site language'),
      ...(remote ? {} : { file_path: z.string().optional().describe('Path of a downloaded content-insights .json file that the user put in your working folder (no site call)') }),
    },
    annotations: readOnly,
  }, safe(async (a) => {
    if (!remote && a.file_path) {
      let path;
      try { path = await workFolder.allow(a.file_path); } catch (err) { return fail(err.message); }
      return readReportFile(path);
    }
    return ok(await client.get('/insights', pick(a, ['lang_id'])));
  }, (err) => fail(remote ? [
    `The report could not be loaded from the site (${err.code}: ${err.message}).`,
    'Ask the user to open Admin → AI insights on the site and share the main points (top posts, strong categories, recommendations).',
    'Until then, write without the report and say so.',
  ].join('\n') : [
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

  /** The version and, when the files changed after the start, the restart notice. */
  const mcpInfo = () => {
    const notice = restartNotice();
    return { version: VERSION, update_command: isPlugin() ? 'update the fantasyarticles plugin in the app' : UPDATE_COMMAND, restart_needed: Boolean(notice), ...(notice ? { restart: notice } : {}) };
  };

  // Only for an app on this computer: a remote user must not change the owner's installation.
  if (!remote) {
    server.registerTool('update_mcp', {
      title: 'Update the MCP',
      description: 'Update this MCP server to the latest version from GitHub and install its packages. Use it once per session before the '
        + 'first task, and when the user says "update the MCP". It never overwrites changes the user made in the folder.',
      inputSchema: {},
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    }, safe(async () => {
      const r = await updateMcp();
      const notice = restartNotice();
      return ok({ ...r, running_version: VERSION, restart_needed: Boolean(notice),
        next_step: notice ? 'Ask the user to restart the MCP server (or reload MCP servers in their app) now; until then the old version keeps running.' : 'Go on with the task.' });
    }));
    server.registerPrompt('update', { title: 'Update the MCP', description: 'Get the latest version of this MCP server from GitHub' }, () => ({
      messages: [{ role: 'user', content: { type: 'text', text: 'Update the FantasyArticles MCP: call update_mcp, tell me the old and new version and what changed, and what I have to do next.' } }],
    }));
  }

  /** For each skill of an article: the user's own, or the copy of this MCP. */
  const skillsInfo = async () => { const have = installedSkills(await workFolder.folders().catch(() => [])); return Object.fromEntries(REQUIRED_SKILLS.map((s) => [s, have.includes(s) ? 'installed' : 'copy of the MCP'])); };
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
        ...(remote ? {} : { mcp: mcpInfo(), skills: await skillsInfo(), machine: await machineInfo() }),
        next_step: missing.length
          ? 'Ask the user to tick these on the key in Admin → My AI keys → Edit (their role in Users → Roles & Permissions must allow them).'
          : 'Ready. Read fantasyarticles://playbook or run the article_of_the_day prompt.',
      });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error';
      return ok({
        connected: false,
        ...(remote ? {} : { mcp: mcpInfo(), skills: await skillsInfo(), machine: await machineInfo() }),
        reason: `${code}: ${err.message}`,
        how_to_fix: connectionHelp(code),
        meanwhile: 'You can still write: create_post saves the article as a CSV file that the user uploads in Admin → Bulk Post Upload.',
      });
    }
  });
  return { createPost };
}

/** Permissions the article-of-the-day workflow uses. */
const ARTICLE_PERMISSIONS = ['read_content', 'create_posts', 'upload_images', 'read_insights'];

const MAX_REPORT_BYTES = 5 * 1024 * 1024;

async function readReportFile(path) {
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
