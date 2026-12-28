// fetch_image, edit_image and design_featured_image: look at a licensed image, keep it in the agent's working folder, edit or design it there.
import { z } from 'zod';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { IMAGES_FOLDER, createWorkFolder } from './workFolder.mjs';
import { fetchImageFile } from './netguard.mjs';
import { addWebImage, lookupImageRef, fileOrigin, rememberFile } from './images.mjs';
import { readWebImage } from './webImage.mjs';
import { editImage, previewOf, loadSharp } from './imageEdit.mjs';
import { designCover, optionsSheet, LAYOUTS, GRADES, TEXT_SIZES } from './coverDesign.mjs';
import { getArticle } from './session.mjs';

export { IMAGES_FOLDER };
const fail = (m) => ({ isError: true, content: [{ type: 'text', text: m }] });
const reply = (d, preview) => ({ content: [{ type: 'text', text: JSON.stringify(d, null, 1) },
  ...(preview ? [{ type: 'image', data: preview.data.toString('base64'), mimeType: 'image/jpeg' }] : [])] });
const NO_ARTICLE = 'validation_failed: unknown article_id. Call start_article first and pass the ARTICLE ID.';
/** One credit for a picture made from several photos: every photo and its licence. */
const joinCredits = (cs) => (cs.length === 1 ? cs[0] : { text: cs.map((c) => c.text).join('; '), line: cs.map((c) => c.line).join('; '),
  html: `<p>Featured image: ${cs.map((c) => c.line).join('; ')}.</p>` });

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

export function registerImageTools(server, { remote = false, fetchFile = fetchImageFile, fetchPageHtml, workFolder = createWorkFolder(server) }) {
  const articleId = z.string().max(100).describe('The ARTICLE ID from start_article');
  const folder = z.string().max(500).optional().describe('Absolute path of a folder inside your working folder; the image goes into its fantasyarticles-images folder. Leave out for the working folder itself');
  /** The article's image folder, always inside the working folder. */
  const dirFor = async (id, given) => {
    if (given && !isAbsolute(given)) throw new Error('folder must be an absolute path.');
    const base = given ? (basename(given) === IMAGES_FOLDER ? given : join(given, IMAGES_FOLDER)) : await workFolder.imagesFolder();
    return workFolder.allow(join(base, id));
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
      + (remote ? '. ' : ', and save it in your working folder (fantasyarticles-images/<article id>) ready for design_featured_image, edit_image or upload_image. ')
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
        path = await saveNew(await dirFor(a.article_id, a.folder), img.credit.text.replace(/^"|".*$/g, ''), { 'image/png': 'png', 'image/webp': 'webp' }[got.type] || 'jpg', got.data);
        img.file = path;
        rememberFile(got.data, { credit: img.credit, editedCredit: img.editedCredit, edited: false });
      }
      return reply({ image_ref: a.image_ref, ...(path ? { file_path: path } : {}), width: img.width, height: img.height, credit: img.credit.text,
        next_step: 'Look at the picture. Right subject, place and time? Then upload_image with image_ref'
          + (remote ? '.' : ', or design it first (design_featured_image for the featured image, edit_image for the others) and upload that file.') + ' If not, choose another.' },
      preview || { ...shown });
    } catch (err) {
      return fail(`error: ${err.message}`);
    }
  });

  if (remote) return;

  server.registerTool('edit_image', {
    title: 'Edit an image',
    description: 'Built-in editor for pictures inside the article; works on any computer. Crop to a ratio, resize (default 1200 wide), '
      + 'adjust brightness, contrast and colour, apply a colour grade, sharpen. Takes a file from fetch_image or the user\'s own file, and saves a new file; the original is never changed. '
      + 'The licence stays and the credit says "edited". Edit to make the picture clearer, never to change what it shows. For the featured image use design_featured_image.',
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
      grade: z.enum(GRADES).optional().describe('Colour grade after a gentle correction: natural, clean, cinematic, warm, cool, moody, mono, or none. Use the one the featured image got, so the article looks like one set'),
      title: z.string().min(2).max(60).optional().describe('Short text on the picture (2 to 7 words). Better: design_featured_image'),
      label: z.string().min(2).max(24).optional().describe('Small topic label shown with the title'),
      format: z.enum(['jpg', 'webp']).optional(),
      folder,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (a) => {
    if (!getArticle(a.article_id)) return fail(NO_ARTICLE);
    if (!isAbsolute(a.file_path)) return fail('validation_failed: file_path must be an absolute path.');
    if (!/\.(jpe?g|png|webp)$/i.test(a.file_path)) return fail('validation_failed: only .jpg, .jpeg, .png and .webp files can be edited.');
    let source;
    try { source = await workFolder.allow(a.file_path); } catch (err) { return fail(err.message); }
    const input = await readFile(source).catch(() => null);
    if (!input) return fail(`validation_failed: File not found: ${a.file_path}`);
    try {
      const out = await editImage(input, a);
      const origin = fileOrigin(input);
      const path = await saveNew(await dirFor(a.article_id, a.folder), `${a.file_path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '')} edited`, a.format || 'jpg', out.data);
      if (origin) rememberFile(out.data, { ...origin, credit: origin.editedCredit, edited: true });
      return reply({ file_path: path, width: out.width, height: out.height, changes: out.changes, ...(origin ? { credit: origin.editedCredit.text } : { credit: 'The user\'s own file: give upload_image a credit.' }),
        next_step: 'Look at the result: nothing important cut off, colours natural, any title readable. Then upload_image with this file_path.' }, await previewOf(out.data));
    } catch (err) {
      return fail(`error: ${err.message}`);
    }
  });

  server.registerTool('design_featured_image', {
    title: 'Design the featured image',
    description: 'Designs the featured image the way a magazine art director would, with the punch of a video thumbnail. Takes 1 to 3 photos '
      + '(from fetch_image or the user\'s own), corrects and colour-grades them as one set, and adds an optional short headline whose size and place come from the photo, '
      + 'so the subject stays visible: on the photo where there is room, else on a panel or band beside it. Two or three photos can be combined. '
      + 'Returns up to 4 finished options on one numbered sheet: compare them and upload the best one. Plan first: the article\'s main idea, what each photo shows and where its subject is.',
    inputSchema: {
      article_id: articleId,
      plan: z.object({
        message: z.string().min(10).max(200).describe('The article\'s main idea, which the picture must show at a glance'),
        photos_show: z.string().min(10).max(300).describe('What the photos show, and why they fit that idea'),
      }),
      photos: z.array(z.object({
        file_path: z.string().describe('Absolute path of a photo from fetch_image, or the user\'s own'),
        subject: z.array(z.number().min(0).max(100)).length(4)
          .describe('Where the main subject is, in % of the photo: [left, top, right, bottom], e.g. [30, 10, 70, 95] for a person in the middle. Crops and text keep it visible'),
        detail: z.array(z.number().min(0).max(100)).length(2).optional()
          .describe('The main photo: the one point worth a close-up, in % [x, y] (an eye, a face, a label). Enables the lens layout and aims the callout ring'),
      })).min(1).max(3).describe('The main photo first'),
      title: z.string().min(2).max(60).optional().describe('Headline on the picture: 2 to 7 strong words, not the full article title. Leave out for a picture without text'),
      label: z.string().min(2).max(24).optional().describe('Small topic label with a coloured dot, e.g. the category name'),
      highlight: z.array(z.string().max(30)).max(2).optional().describe('One or two words of the title to show in the topic colour'),
      layout: z.enum(['auto', ...LAYOUTS]).optional()
        .describe('auto (default): the best options for these photos. overlay: text on a calm part of the photo; fade: photo to one side, text on a deep colour fade; panel: text beside it; band: text under or over it; duo, trio: 2 or 3 photos together; inset: photo 2 framed on photo 1; photo: no text'),
      options: z.number().int().min(1).max(4).optional().describe('How many options to make (default 3)'),
      text_size: z.enum(['auto', ...TEXT_SIZES]).optional().describe('auto (default): as big as the photo allows'),
      grade: z.enum(['auto', ...GRADES]).optional().describe('Colour grade after a gentle correction. auto picks by topic; news and history photos only get a correction'),
      accent: z.string().max(20).optional().describe('Topic colour as #rrggbb or a topic name: science, tech, health, history, business, earth, life, news'),
      format: z.enum(['jpg', 'webp']).optional(),
      folder,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (a) => {
    if (!getArticle(a.article_id)) return fail(NO_ARTICLE);
    for (const ph of a.photos) {
      if (!isAbsolute(ph.file_path)) return fail('validation_failed: every file_path must be an absolute path.');
      if (!/\.(jpe?g|png|webp)$/i.test(ph.file_path)) return fail('validation_failed: only .jpg, .jpeg, .png and .webp files can be used.');
      const [x0, y0, x1, y1] = ph.subject;
      if (x1 - x0 < 3 || y1 - y0 < 3) return fail('validation_failed: subject is [left, top, right, bottom] in % of the photo, with right > left and bottom > top, e.g. [30, 10, 70, 95].');
    }
    const need = { duo: 2, trio: 3, inset: 2 }[a.layout];
    if (need && a.photos.length < need) return fail(`validation_failed: layout ${a.layout} needs ${need} photos.`);
    if (['overlay', 'panel', 'band', 'lens', 'spotlight', 'number', 'duotone', 'print', 'callout'].includes(a.layout) && !a.title) return fail(`validation_failed: layout ${a.layout} needs a title.`);
    const sharp = await loadSharp();
    if (!sharp) return fail('error: The built-in image editor is not available on this computer (run npm install in the MCP folder).');
    const inputs = [];
    for (const ph of a.photos) {
      let source;
      try { source = await workFolder.allow(ph.file_path); } catch (err) { return fail(err.message); }
      const info = await stat(source).catch(() => null);
      if (!info || !info.isFile()) return fail(`validation_failed: File not found: ${ph.file_path}`);
      if (info.size > 30 * 1024 * 1024) return fail(`validation_failed: ${ph.file_path} is larger than 30 MB: use a smaller copy.`);
      const input = await readFile(source).catch(() => null);
      if (!input) return fail(`validation_failed: File not found: ${ph.file_path}`);
      inputs.push(input);
    }
    try {
      const dir = await dirFor(a.article_id, a.folder); // refused before any work when it is outside the working folder
      const made = await designCover(sharp, { photos: inputs.map((input, i) => ({ input, subject: a.photos[i].subject, detail: a.photos[i].detail })), width: 1200, height: 675,
        title: a.title, label: a.label, highlight: a.highlight, layout: a.layout, options: a.options ?? 3, text_size: a.text_size, grade: a.grade, accent: a.accent });
      const origins = inputs.map(fileOrigin); const known = origins.filter(Boolean);
      const credit = known.length === origins.length ? joinCredits(known.map((o) => o.editedCredit)) : null;
      const options = [];
      for (const [k, opt] of made.entries()) {
        const img = sharp(opt.data);
        const data = await (a.format === 'webp' ? img.webp({ quality: 86 }) : img.jpeg({ quality: 88, mozjpeg: true })).toBuffer();
        const path = await saveNew(dir, `featured ${a.title || 'photo'} ${k + 1}`, a.format || 'jpg', data);
        if (credit) rememberFile(data, { ...known[0], credit, editedCredit: credit, edited: true });
        options.push({ n: k + 1, file_path: path, layout: opt.layout, text: opt.text, covers_subject: `${opt.covers_subject}%`, ...(opt.contrast ? { contrast: `${opt.contrast}:1` } : {}) });
      }
      const notes = made[0].notes;
      return reply({ idea: a.plan.message, grade: made[0].grade, options, ...(notes.length ? { notes } : {}),
        credit: credit ? credit.text : `Not every photo came from fetch_image: give upload_image a credit that names every photo${known.length ? ` (known: ${known.map((o) => o.editedCredit.text).join('; ')})` : ''}.`,
        next_step: 'Judge the numbered sheet like an art director, then upload_image with the best file_path. Check: 1) the idea reads in one second, also small on a phone; '
          + '2) the subject is fully visible, nothing important covered or cut; 3) the headline is short and easy to read; 4) the colours look natural for the topic. '
          + 'If none is right, call again with a better photo, a tighter subject box, another layout or text_size, or no title.' },
      { data: await optionsSheet(sharp, made.map((o) => o.data)) });
    } catch (err) {
      return fail(`error: ${err.message}`);
    }
  });
}
