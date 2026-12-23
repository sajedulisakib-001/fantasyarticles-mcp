// A stand-in for the website: answers the AI API from memory, so a benchmark never touches a real site.
import http from 'node:http';

const CATEGORIES = ['Technology', 'Science', 'History', 'Business', 'People', 'Entertainment', 'News', 'Money', 'Culture'].map((name, i) => ({ id: i + 1, name, parent_id: 0, post_count: 3 }));

/** @returns {Promise<{url: string, posts: object[], close: () => Promise<void>}>} */
export async function startMockSite() {
  const posts = [];
  let next = 5000;
  const routes = {
    'GET /ping': () => ({ user: { username: 'benchmark' }, key: { name: 'benchmark' }, site_lang: 1, allow_publish: false,
      permissions: ['posts:read', 'posts:write', 'images:write', 'categories:read', 'categories:write', 'tags:read', 'tags:write', 'insights:read', 'insights:write'] }),
    'GET /categories': () => ({ items: CATEGORIES }),
    'GET /tags': () => ({ items: [], page: 1, has_more: false }),
    'GET /posts': () => ({ items: [], page: 1, has_more: false }),
    'GET /comments': () => ({ items: [], page: 1, has_more: false }),
    'GET /insights': () => ({ top_posts: [], editor_notes: [], note: 'New site: no reader data yet.' }),
    'POST /images': () => { const id = next++; return { id, ...Object.fromEntries(['big', 'mid', 'small'].map((s) => [`url_${s}`, `https://bench.invalid/uploads/${id}-${s}.jpg`])) }; },
    'POST /posts': (body) => { const id = next++; posts.push({ id, ...body }); return { id, status: 'draft' }; },
    'POST /categories': (body) => ({ id: next++, ...body }),
    'POST /tags': (body) => ({ id: next++, ...body }),
    'POST /insights/notes': () => ({ id: next++ }),
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* a file upload or no body */ }
      const route = routes[`${req.method} ${req.url.split('?')[0].replace(/^\/api\/ai\/v1/, '')}`];
      res.statusCode = route ? 200 : 404;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(route ? { ok: true, data: route(body) } : { ok: false, error: { code: 'not_found', message: 'Not in the benchmark site' } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, posts, close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }) };
}
