// HTTP mode for ChatGPT and other remote MCP clients.
//
// The server listens on this computer only (127.0.0.1). A tunnel (for example Cloudflare Tunnel) gives it a
// public https address, which goes in MCP_PUBLIC_URL. ChatGPT signs in with OAuth: it registers itself, the
// person opens our sign-in page and enters their own site AI key once, and ChatGPT gets a token that acts with
// that key. Keys and tokens live in memory only and are never logged or shown again.
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomBytes, randomUUID } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { InvalidClientMetadataError, InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { createClient } from './client.mjs';
import { createMcpServer } from './mcpServer.mjs';

const CODE_TTL = 10 * 60 * 1000;
const LOGIN_TTL = 10 * 60 * 1000;
const ACCESS_TTL = 60 * 60 * 1000;
const REFRESH_TTL = 30 * 24 * 60 * 60 * 1000;
const MAX_KEY_LENGTH = 200;
const MAX_CLIENTS = 500;

const secret = () => randomBytes(32).toString('base64url');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Redirect addresses a client may register: https, or http on this computer (for testing tools). */
function isAllowedRedirect(uri) {
  try {
    const u = new URL(uri);
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

function loginPage({ request, clientName, error }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to FantasyArticles</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;color:#18181b}
input{width:100%;padding:.6rem;font-size:1rem;box-sizing:border-box}button{margin-top:1rem;padding:.6rem 1.2rem;font-size:1rem}
.err{background:#fef2f2;color:#991b1b;padding:.6rem;border-radius:.4rem}small{color:#52525b}</style></head><body>
<h1>Connect ${esc(clientName || 'your AI app')} to FantasyArticles</h1>
<p>Paste your AI key from <strong>Admin → My AI keys</strong>. The app can then do only what that key allows.</p>
${error ? `<p class="err">${esc(error)}</p>` : ''}
<form method="post" action="login" autocomplete="off">
<input type="hidden" name="request" value="${esc(request)}">
<label for="key">AI key</label>
<input id="key" name="key" type="password" required maxlength="${MAX_KEY_LENGTH}" autofocus>
<button type="submit">Connect</button>
</form>
<p><small>The key stays on this computer and is never shown to the AI app.</small></p>
</body></html>`;
}

/** In-memory OAuth provider: clients, sign-in requests, codes and tokens, each tied to one site AI key. */
class KeyProvider {
  constructor() {
    this.clients = new Map();
    this.pending = new Map();
    this.codes = new Map();
    this.access = new Map();
    this.refresh = new Map();
  }

  get clientsStore() {
    return {
      getClient: (id) => this.clients.get(id),
      registerClient: (client) => {
        const uris = client.redirect_uris || [];
        if (!uris.length || !uris.every(isAllowedRedirect)) {
          throw new InvalidClientMetadataError('redirect_uris must be https addresses');
        }
        const full = { ...client, client_id: randomUUID(), client_id_issued_at: Math.floor(Date.now() / 1000) };
        this.clients.set(full.client_id, full);
        // Registration is open (that's how ChatGPT signs up), so keep only the newest registrations.
        while (this.clients.size > MAX_CLIENTS) this.clients.delete(this.clients.keys().next().value);
        return full;
      },
    };
  }

  /** Shows the sign-in page; the key is checked by POST /login. */
  async authorize(client, params, res) {
    const request = secret();
    this.pending.set(request, { clientId: client.client_id, params, expires: Date.now() + LOGIN_TTL });
    sendLogin(res, 200, { request, clientName: client.client_name });
  }

  async challengeForAuthorizationCode(client, code) {
    const c = this.codes.get(code);
    if (!c || c.clientId !== client.client_id || c.expires < Date.now()) throw new InvalidGrantError('Invalid or expired code');
    return c.params.codeChallenge;
  }

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
    const c = this.codes.get(code);
    this.codes.delete(code); // single use
    if (!c || c.clientId !== client.client_id || c.expires < Date.now()) throw new InvalidGrantError('Invalid or expired code');
    if (redirectUri && redirectUri !== c.params.redirectUri) throw new InvalidGrantError('redirect_uri does not match');
    return this.issue(client.client_id, c.siteKey);
  }

  async exchangeRefreshToken(client, refreshToken) {
    const r = this.refresh.get(refreshToken);
    this.refresh.delete(refreshToken); // rotated on every use
    if (!r || r.clientId !== client.client_id || r.expires < Date.now()) throw new InvalidGrantError('Invalid or expired refresh token');
    return this.issue(client.client_id, r.siteKey);
  }

  async verifyAccessToken(token) {
    const a = this.access.get(token);
    if (!a || a.expires < Date.now()) throw new InvalidTokenError('Invalid or expired token');
    return { token, clientId: a.clientId, scopes: [], expiresAt: Math.floor(a.expires / 1000), extra: { siteKey: a.siteKey } };
  }

  async revokeToken(_client, { token }) {
    this.access.delete(token);
    this.refresh.delete(token);
  }

  issue(clientId, siteKey) {
    const accessToken = secret();
    const refreshToken = secret();
    this.access.set(accessToken, { clientId, siteKey, expires: Date.now() + ACCESS_TTL });
    this.refresh.set(refreshToken, { clientId, siteKey, expires: Date.now() + REFRESH_TTL });
    return { access_token: accessToken, token_type: 'bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refreshToken };
  }
}

function sendLogin(res, status, page) {
  res.status(status)
    .set('X-Frame-Options', 'DENY')
    .set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    .set('Cache-Control', 'no-store')
    .type('html')
    .send(loginPage(page));
}

/**
 * Starts the HTTP MCP server. publicUrl is the tunnel's https address (defaults to the local address,
 * which only local testing tools can use).
 * @returns {Promise<{ url: string, publicUrl: string, close: () => Promise<void> }>}
 */
export async function startHttp({ siteUrl, publicUrl, port = 8787, host = '127.0.0.1', manualDir }) {
  // Find the port first when 0 is asked for, so the public address is known before the routes are built.
  const listener = await new Promise((resolve, reject) => {
    const s = express().listen(port, host, () => resolve(s));
    s.on('error', reject);
  });
  const actualPort = listener.address().port;
  await new Promise((r) => listener.close(r));

  const localUrl = `http://${host}:${actualPort}`;
  const base = new URL(publicUrl || localUrl);
  const mcpUrl = new URL('/mcp', base);
  const provider = new KeyProvider();

  const app = createMcpExpressApp({ host, allowedHosts: [...new Set([base.hostname, host, 'localhost'])] });
  app.set('trust proxy', 'loopback'); // the tunnel connects from this computer

  app.use(mcpAuthRouter({ provider, issuerUrl: base, baseUrl: base, resourceServerUrl: mcpUrl, resourceName: 'FantasyArticles' }));

  const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
  app.post('/login', loginLimit, express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    const request = String(req.body?.request || '');
    const pending = provider.pending.get(request);
    if (!pending || pending.expires < Date.now()) {
      provider.pending.delete(request);
      return res.status(400).type('text').send('This sign-in link has expired. Start connecting again from your AI app.');
    }
    const client = provider.clients.get(pending.clientId);
    const key = String(req.body?.key || '').trim();
    const again = (error) => sendLogin(res, 401, { request, clientName: client?.client_name, error });
    if (!key || key.length > MAX_KEY_LENGTH) return again('Paste the AI key from Admin → My AI keys.');

    try {
      await createClient({ siteUrl, token: key }).get('/ping');
    } catch {
      return again('That key was not accepted by the site, or the site could not be reached. Check the key and try again.');
    }

    provider.pending.delete(request);
    const code = secret();
    provider.codes.set(code, { clientId: pending.clientId, params: pending.params, siteKey: key, expires: Date.now() + CODE_TTL });
    const to = new URL(pending.params.redirectUri);
    to.searchParams.set('code', code);
    if (pending.params.state !== undefined) to.searchParams.set('state', pending.params.state);
    res.redirect(302, to.href);
  });

  const bearer = requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) });

  // Stateless Streamable HTTP: each request gets its own server acting with the signed-in person's key.
  app.post('/mcp', bearer, async (req, res) => {
    // remote: no tool reads or writes files on this computer for a network client.
    const server = createMcpServer({ siteUrl, token: req.auth.extra.siteKey, manualDir, remote: true });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  });
  const notAllowed = (_req, res) => res.status(405).set('Allow', 'POST')
    .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  app.get('/mcp', bearer, notAllowed);
  app.delete('/mcp', bearer, notAllowed);

  // Old entries are dropped every few minutes.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const map of [provider.pending, provider.codes, provider.access, provider.refresh]) {
      for (const [k, v] of map) if (v.expires < now) map.delete(k);
    }
  }, 5 * 60 * 1000);
  sweep.unref();

  const server = await new Promise((resolve, reject) => {
    const s = app.listen(actualPort, host, () => resolve(s));
    s.on('error', reject);
  });

  return {
    url: localUrl,
    publicUrl: base.href.replace(/\/$/, ''),
    close: () => new Promise((r) => {
      clearInterval(sweep);
      server.closeAllConnections?.();
      server.close(() => r());
    }),
  };
}
