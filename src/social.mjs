// Pictures for Facebook and Instagram. The site draws them in its own fixed template and publishes them; the agent only
// chooses the words, the caption and the article. Nothing is published without the user's yes to the picture they saw.
import { z } from 'zod';
import { ApiError } from './client.mjs';
import { previewOf } from './imageEdit.mjs';
import { RULES } from './rules.mjs';

export const SOCIAL_TOOL_NAMES = ['create_social_image', 'list_social_images', 'publish_social_image'];
const MAX_PICTURE_BYTES = 8 * 1024 * 1024;

const PERMISSION_HELP = ' The user ticks "Make pictures for Facebook and Instagram" (and "Publish pictures…" for publishing) on the key in '
  + 'Admin → My AI keys → Edit. If it isn\'t offered, their role does not allow it.';

const id = z.number().int().positive();
const text = (data) => ({ type: 'text', text: JSON.stringify(data, null, 2) });
const fail = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });

const safe = (handler) => async (args) => {
  try {
    return await handler(args ?? {});
  } catch (err) {
    if (!(err instanceof ApiError)) return fail(`error: ${err.message}`);
    if (err.code === 'forbidden') return fail(`forbidden: ${err.message}${PERMISSION_HELP}`);
    if (err.code === 'not_found' && !/^(post|picture) not found/i.test(err.message)) {
      return fail(`not_found: ${err.message} The website is older than version 3.3.0, which added pictures for Facebook and Instagram. Ask the site owner to update it.`);
    }
    return fail(`${err.code}: ${err.message}`);
  }
};

/**
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 * @param {ReturnType<import('./client.mjs').createClient>} client
 * @param {{siteUrl: string, fetchImpl?: typeof fetch}} options
 */
export function registerSocial(server, client, { siteUrl, fetchImpl = fetch }) {
  /** Pictures shown in this session: only these can be published. */
  const shown = new Set();

  /** The picture itself, so the agent can look at it. Only ever loaded from the user's own site. */
  const look = async (picture) => {
    try {
      const url = new URL(new URL(picture.picture_url).pathname, siteUrl);
      const res = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      const data = Buffer.from(await res.arrayBuffer());
      if (!res.ok || data[0] !== 0xff || data[1] !== 0xd8 || data.length > MAX_PICTURE_BYTES) return null;
      const small = await previewOf(data).catch(() => null);
      return { type: 'image', data: (small?.data ?? data).toString('base64'), mimeType: 'image/jpeg' };
    } catch {
      return null;
    }
  };

  const show = async (picture, next) => {
    const image = await look(picture);
    shown.add(picture.id);
    return { content: [text({ ...picture, next_step: image ? next
      : `The picture could not be loaded here: ask the user to open picture_url and look at it. ${next}` }), ...(image ? [image] : [])] };
  };

  server.registerTool('create_social_image', {
    title: 'Make a picture for Facebook and Instagram',
    description: 'Make the square picture (1080 × 1080) for Facebook and Instagram from an article on the site. The site draws it in its own fixed '
      + 'template: logo, the article\'s main image, your text with yellow key phrases, and "Visit:" with the site address. '
      + `${RULES.socialTemplate.text} Nothing is published. The answer shows the picture.`,
    inputSchema: {
      post_id: id.describe('The article, from create_post or list_posts'),
      text: z.string().min(1).max(500).describe('The words on the picture: the most surprising fact of the article in 2 to 5 short sentences, 50 to 420 characters, '
        + 'with **two stars** around the key phrases (about a third of the text) to make them yellow. Complete on its own, true, '
        + 'with only numbers that are in the article. No link, hashtag or emoji.'),
      caption: z.string().max(2000).optional().describe('The text under the picture: 1 to 3 sentences and 3 to 5 fitting hashtags on the last line. The article\'s link and the photo credit are added by the site.'),
      image_id: id.optional().describe('Another image of the site as the photo (from upload_image). Default: the article\'s main image. Choose a clear photo without text or logos in it.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, safe(async (a) => {
    const body = { post_id: a.post_id, text: a.text, caption: a.caption, image_id: a.image_id };
    return show(await client.post('/social', body),
      'Look at the picture: is the photo clear, without other text in it, and is the main subject visible above the words? If not, make another with a better image_id. '
      + `Then show the user picture_url and the caption and ask if you should publish it. ${RULES.socialApproval.text}`);
  }));

  server.registerTool('list_social_images', {
    title: 'List pictures for Facebook and Instagram',
    description: 'The pictures already made, where each was published, and whether Facebook and Instagram are connected. With id: shows that picture.',
    inputSchema: { id: id.optional().describe('One picture, to look at it'), post_id: id.optional().describe('Only pictures of this article') },
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, safe(async (a) => {
    if (a.id) return show(await client.get(`/social/${a.id}`), RULES.socialApproval.text);
    return { content: [text(await client.get('/social', { post_id: a.post_id }))] };
  }));

  server.registerTool('publish_social_image', {
    title: 'Publish a picture on Facebook and Instagram',
    description: 'Publish one finished picture on the site\'s own Facebook page and Instagram account. It is public at once and can\'t be undone from here. '
      + RULES.socialApproval.text,
    inputSchema: {
      id: id.describe('The picture\'s id from create_social_image'),
      platforms: z.array(z.enum(['facebook', 'instagram'])).min(1).max(2).describe('Where the user wants it'),
      user_approval: z.string().min(2).max(300).describe('The user\'s own words that approved publishing this picture, for example "yes, post it on both". Never write this yourself.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  }, safe(async (a) => {
    if (!shown.has(a.id)) {
      return fail(`validation_failed: This picture was not shown in this session. Call list_social_images with id ${a.id}, show it to the user and ask first.`);
    }
    let data;
    try {
      data = await client.post(`/social/${a.id}/publish`, { platforms: a.platforms });
    } catch (err) {
      // The site may have gone on after the connection broke: say so instead of "failed"
      if (err instanceof ApiError && ['network_error', 'bad_response'].includes(err.code)) {
        return fail(`${err.code}: ${err.message} It is not clear whether the picture was published. Call list_social_images with id ${a.id} to see; don't publish again before that.`);
      }
      throw err;
    }
    const states = Object.values(data.results || {}).map((r) => r.status);
    const next = [];
    if (states.includes('published')) next.push('Give the user the links in url.');
    if (states.includes('processing')) next.push('Instagram is still preparing the picture: call this tool once more in a minute, with the same id.');
    if (states.includes('failed')) next.push('Tell the user the error word for word. Try again only after its cause is fixed.');
    if (states.includes('unknown')) next.push('It is not clear whether it was published. Do not try again: ask the user to look at the page, and to use "Try again" in Admin → Social media if it is not there.');
    return { content: [text({ ...data, next_step: next.join(' ') })] };
  }));
}
