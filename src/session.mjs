// Articles started with start_article. check_article only accepts an article_id issued here, so an agent
// can't check (or save) an article without first receiving the checklist and the rules.
import { randomBytes } from 'node:crypto';

const ARTICLE_TTL = 24 * 60 * 60 * 1000;
const MAX_ARTICLES = 2000;
const articles = new Map(); // shared by every MCP server in this process

export function newArticleId(mode) {
  const id = `art_${randomBytes(12).toString('base64url')}`;
  articles.set(id, { mode, expires: Date.now() + ARTICLE_TTL });
  while (articles.size > MAX_ARTICLES) articles.delete(articles.keys().next().value);
  return id;
}

export function knownArticle(id) {
  const a = id ? articles.get(id) : null;
  return Boolean(a && a.expires > Date.now());
}
