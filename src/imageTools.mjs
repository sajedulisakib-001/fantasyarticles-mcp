// fetch_image and edit_image: look at a licensed image, keep it in the agent's working folder, and edit it there.
import { z } from 'zod';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { isPlugin } from './env.mjs';
import { MCP_FOLDER } from './update.mjs';
import { homedir } from 'node:os';
import { fetchImageFile } from './netguard.mjs';
import { addWebImage, lookupImageRef, fileOrigin, rememberFile } from './images.mjs';
import { readWebImage } from './webImage.mjs';
import { editImage, previewOf } from './imageEdit.mjs';
import { getArticle } from './session.mjs';

export const IMAGES_FOLDER = 'fantasyarticles-images';
const fail = (m) => ({ isError: true, content: [{ type: 'text', text: m }] });
const reply = (d, preview) => ({ content: [{ type: 'text', text: JSON.stringify(d, null, 1) },
  ...(preview ? [{ type: 'image', data: preview.data.toString('base64'), mimeType: 'image/jpeg' }] : [])] });
const NO_ARTICLE = 'validation_failed: unknown article_id. Call start_article first and pass the ARTICLE ID.';

/** Writes a new file (name-2.jpg when the name is taken) and returns its path. */
async function saveNew(folder, name, ext, data) {
  await mkdir(folder, { recursive: true });
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'image';
  for (let i = 1; i < 200; i++) {
    const path = join(folder, `${base}${i > 1 ? `-${i}` : ''}.${ext}`);
    try {
      await writeFile(path, data, { flag: 'wx' });
      return path;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new Error('Could not pick a new file name.');
}

export function registerImageTools(server, { remote = false, fetchFile = fetchImageFile, fetchPageHtml, defaultDir }) {
  const articleId = z.string().max(100).describe('The ARTICLE ID from start_article');
  const folder = z.string().max(500).optional().describe('Absolute path of your working folder; the image goes into its fantasyarticles-images folder');
  /** The article's image folder: in the agent's working folder, else where the server was started, else Downloads. */
  const dirFor = (id, given) => {
    if (given && !isAbsolute(given)) throw new Error('folder must be an absolute path.');
    const cwd = process.cwd();
    const base = given || (['/', homedir()].includes(cwd) || (isPlugin() && resolve(cwd) === resolve(MCP_FOLDER)) || /^[A-Z]:\\(Windows.*)?$/i.test(cwd) ? defaultDir || join(homedir(), 'Downloads') : cwd);
    return join(base, IMAGES_FOLDER, id);
  };

  server.registerTool('use_web_image', {
    title: 'Use a free image from another website',
    description: 'For a picture you found on another website that is free to use. The MCP opens the page, checks that it links an open licence (CC0, public domain, CC BY or CC BY-SA), '
      + 'names the maker and shows this picture, and returns an image_ref for fetch_image and upload_image, with its credit. Try find_images first. '
      + 'Never for pictures whose page gives no such licence, and never say a licence that is not there.',
    inputSchema: {
      article_id: articleId,
      page_url: z.string().url().max(2000).describe('The web page that shows the picture, its maker and its licence'),
      image_url: z.string().url().max(2000).describe('The address of the picture, as that page shows or links it (JPG, PNG or WEBP)'),
      title: z.string().min(3).max(200).describe('The title of the picture on that page, or what it shows'),
      creator: z.string().min(2).max(120).describe('The maker, exactly as the page writes the name'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (a) => {
    if (!getArticle(a.article_id)) return fail(NO_ARTICLE);
    const byHand = remote ? ' Choose another picture with find_images.'
      : ' Choose another picture with find_images, or ask the user: they can open the page in their browser, check the licence, save the picture, and give you the file. Then use upload_image with file_path and a credit that names the maker, the website and the licence.';
    try {
      const { image, problem, blocked } = await readWebImage(a, { fetchPageHtml });
      if (blocked) return fail(`This website doesn't let programs open its pages (${problem}). Don't try to get around that.${byHand}`);
      if (problem) return fail(`Not usable: ${problem}.${byHand}`);
      return reply({ ...addWebImage(image), next_step: 'Check on the page that the licence is for this picture and not only for the text. Then look at it with fetch_image.' });
    } catch (err) {
      return fail(`error: ${err.message}`);
    }
  });

  server.registerTool('fetch_image', {
    title: 'Look at an image',
    description: 'Open an image from find_images so you can see it. Open one at a time and wait for the answer: image hosts refuse many at once'
      + (remote ? '. ' : ', and save it in your working folder (fantasyarticles-images/<article id>) ready for edit_image or upload_image. ')
      + 'Required for every web image before upload_image: check that it shows the right subject, place and time, and has no watermark or offensive content. The licence and credit stay attached.',
    inputSchema: { article_id: articleId, image_ref: z.string().max(100), ...(remote ? {} : { folder }) },
    annotations: { readOnlyHint: remote, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (a) => {
    if (!getArticle(a.article_id)) return fail(NO_ARTICLE);
    const img = lookupImageRef(a.image_ref);
    if (!img) return fail('validation_failed: Unknown or expired image_ref. Call find_images again.');
    const got = await fetchFile(img.url);
    if (got.queued) return fail('Not opened yet: too many images were requested at once. Open this same image_ref again now, and open images one by one.');
    if (got.busy) {
      const s = Math.max(got.retryIn || 60, 30);
      return fail(`The image host is busy and asks to wait ${s < 90 ? `${s} seconds` : `about ${Math.ceil(s / 60)} minutes`}. Go on with another step (text, sources, SEO), then open this same image_ref again. `
        + (s > 600 ? 'That is long: an image from another website in find_images is fine too. ' : '') + 'Don\'t download it another way.');
    }
    if (!got.ok) return fail(`Could not open this image: ${got.reason}. Choose another one from find_images; don't download it another way.`);
    try {
      const preview = await previewOf(got.data).catch(() => { throw new Error('The file is not a readable image. Choose another one.'); });
      // Without the editor there is no small preview: show the original when it isn't too big.
      const shown = preview || (got.data.length < 1024 * 1024 ? { data: got.data } : null);
      if (!shown) return fail('This image can\'t be shown on this computer (the image editor is missing and the file is large). Run npm install in the MCP folder, or choose a smaller image.');
      img.viewed = true;
      if (preview) { img.width = preview.width; img.height = preview.height; }
      let path;
      if (!remote) {
        path = await saveNew(dirFor(a.article_id, a.folder), img.credit.text.replace(/^"|".*$/g, ''), { 'image/png': 'png', 'image/webp': 'webp' }[got.type] || 'jpg', got.data);
        img.file = path;
        rememberFile(got.data, { credit: img.credit, editedCredit: img.editedCredit, edited: false });
      }
      return reply({ image_ref: a.image_ref, ...(path ? { file_path: path } : {}), width: img.width, height: img.height, credit: img.credit.text,
        next_step: 'Look at the picture. Right subject, place and time? Then upload_image with image_ref'
          + (remote ? '.' : ', or improve it first with edit_image and upload that file.') + ' If not, choose another.' },
      preview || { ...shown });
    } catch (err) {
      return fail(`error: ${err.message}`);
    }
  });

  if (remote) return;

  server.registerTool('edit_image', {
    title: 'Edit an image',
    description: 'Built-in editor for thumbnails and article images; works on any computer. Crop to a ratio (16:9 for the featured image), resize (default 1200 wide), '
      + 'adjust brightness, contrast and colour, sharpen, and add a short title. Takes a file from fetch_image or the user\'s own file, and saves a new file; the original is never changed. '
      + 'The licence stays and the credit says "edited". Edit to make the picture clearer, never to change what it shows.',
    inputSchema: {
      article_id: articleId,
      file_path: z.string().describe('Absolute path of the image file'),
      ratio: z.enum(['16:9', '4:3', '3:2', '1:1']).optional(),
      width: z.number().int().min(300).max(2400).optional().describe('Default 1200; never enlarges a smaller image'),
      focus: z.enum(['auto', 'centre', 'top', 'bottom']).optional().describe('Which part to keep when cropping (default auto: the most eye-catching part)'),
      brightness: z.number().min(0.5).max(1.6).optional().describe('1 = unchanged'),
      contrast: z.number().min(0.6).max(1.6).optional().describe('1 = unchanged'),
      saturation: z.number().min(0).max(1.8).optional().describe('1 = unchanged; use 1 for historical photos'),
      sharpen: z.boolean().optional(),
      title: z.string().min(2).max(80).optional().describe('Short text on the picture (2 to 7 words)'),
      title_position: z.enum(['bottom', 'top']).optional(),
      format: z.enum(['jpg', 'webp']).optional(),
      folder,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (a) => {
    if (!getArticle(a.article_id)) return fail(NO_ARTICLE);
    if (!isAbsolute(a.file_path)) return fail('validation_failed: file_path must be an absolute path.');
    if (!/\.(jpe?g|png|webp)$/i.test(a.file_path)) return fail('validation_failed: only .jpg, .jpeg, .png and .webp files can be edited.');
    const input = await readFile(a.file_path).catch(() => null);
    if (!input) return fail(`validation_failed: File not found: ${a.file_path}`);
    try {
      const out = await editImage(input, a);
      const origin = fileOrigin(input);
      const path = await saveNew(dirFor(a.article_id, a.folder), `${a.file_path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '')} edited`, a.format || 'jpg', out.data);
      if (origin) rememberFile(out.data, { ...origin, credit: origin.editedCredit, edited: true });
      return reply({ file_path: path, width: out.width, height: out.height, changes: out.changes, ...(origin ? { credit: origin.editedCredit.text } : { credit: 'The user\'s own file: give upload_image a credit.' }),
        next_step: 'Look at the result: nothing important cut off, the title readable. Then upload_image with this file_path.' }, await previewOf(out.data));
    } catch (err) {
      return fail(`error: ${err.message}`);
    }
  });
}
