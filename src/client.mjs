// Small HTTP client for the site's AI API (/api/ai/v1).
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

export class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

/**
 * @param {{siteUrl: string, token: string}} options
 */
export function createClient({ siteUrl, token }) {
  const base = `${String(siteUrl).replace(/\/+$/, '')}/api/ai/v1`;

  async function request(method, path, { query, json, form } = {}) {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }

    const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
    let body;
    if (form) {
      body = form;
    } else if (json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(json);
    }

    let res;
    try {
      res = await fetch(url, { method, headers, body, redirect: 'error' });
    } catch (err) {
      throw new ApiError('network_error', `Could not reach ${base}: ${err.cause?.code || err.message}`, 0);
    }

    const text = await res.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch { /* handled below */ }

    if (!payload || typeof payload !== 'object' || typeof payload.ok !== 'boolean') {
      throw new ApiError('bad_response', `The site returned an unexpected response (HTTP ${res.status}). Is the AI API enabled?`, res.status);
    }
    if (!payload.ok) {
      throw new ApiError(payload.error?.code || 'error', payload.error?.message || 'Unknown error', res.status);
    }
    return payload.data;
  }

  return {
    get: (path, query) => request('GET', path, { query }),
    post: (path, json) => request('POST', path, { json }),
    patch: (path, json) => request('PATCH', path, { json }),

    /** Uploads a local image file as multipart/form-data. */
    async upload(filePath, alt) {
      const type = MIME[extname(filePath).toLowerCase()];
      const form = new FormData();
      form.append('file', new Blob([await readFile(filePath)], { type }), basename(filePath));
      if (alt) form.append('alt', alt);
      return request('POST', '/images', { form });
    },
  };
}
