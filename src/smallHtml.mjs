// Small models like to answer in Markdown. A section sent that way becomes the HTML the site needs.
const inline = (s) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>');

export function sectionHtml(given) {
  const text = String(given ?? '').trim();
  if (/<(p|ul|ol|table|h[2-6]|figure|blockquote)\b/i.test(text)) return text.replace(/<h[12]\b[^>]*>[\s\S]*?<\/h[12]>/gi, '').trim();
  const out = [];
  const cells = (row) => row.replace(/^\s*\||\|\s*$/g, '').split('|').map((c) => inline(c.trim()));
  for (const block of text.split(/\n\s*\n/)) {
    let lines = block.split('\n').filter((l) => l.trim());
    while (lines.length) {
      const kind = (l) => (/^\s*#{1,6}\s/.test(l) ? 'h' : /^\s*[-*•]\s+/.test(l) ? 'ul' : /^\s*\d+[.)]\s+/.test(l) ? 'ol' : /^\s*\|.*\|\s*$/.test(l) ? 'table' : /^\s*\[image \S+\]\s*$/i.test(l) ? 'image' : 'p');
      const k = kind(lines[0]);
      let n = 1;
      if (k !== 'h' && k !== 'image') while (n < lines.length && kind(lines[n]) === k) n++;
      const part = lines.slice(0, n);
      lines = lines.slice(n);
      if (k === 'h') { if (/^\s*#{3,}/.test(part[0])) out.push(`<h3>${inline(part[0].replace(/^\s*#+\s*/, ''))}</h3>`); } // # and ## are the section's own heading
      else if (k === 'image') out.push(part[0].trim());
      else if (k === 'p') out.push(`<p>${inline(part.map((l) => l.trim()).join(' '))}</p>`);
      else if (k === 'table') {
        const rows = part.filter((r) => !/^[\s|:-]+$/.test(r)).map(cells);
        out.push(`<table><tr>${rows[0].map((c) => `<th>${c}</th>`).join('')}</tr>${rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`);
      } else out.push(`<${k}>${part.map((l) => `<li>${inline(l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''))}</li>`).join('')}</${k}>`);
    }
  }
  return out.join('\n');
}
