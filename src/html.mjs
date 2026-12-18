/**
 * Post content must be the article only. If an AI sends a whole web page, keep what is inside
 * <body> and drop the doctype, <html>, <head> and the page's own header, menu and footer.
 * <h1> becomes <h2>: the site already shows the post title as the page's h1.
 * The site cleans the HTML again on its side; this just keeps the draft (and any saved CSV) right.
 */
export function articleHtml(html) {
  let s = String(html ?? '');
  const body = s.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i);
  if (body) s = body[1];
  return s
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '')
    .replace(/<\/?html\b[^>]*>/gi, '')
    .replace(/<(header|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(\/?)h1\b([^>]*)>/gi, '<$1h2$2>')
    .trim();
}
