// The report for the owner of the site, who doesn't have to know the subject. The server writes it from what it saw itself,
// never from what the agent says about its own work.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u === 'calculated' ? 'calculated by the MCP itself' : 'worked out from numbers on the sources'; } };
/** Opens the page at the sentence and highlights it (current browsers). */
const deepLink = (l) => (/^https?:/.test(l.url) ? `${l.url.split('#')[0]}#:~:text=${encodeURIComponent(l.text.split(/\s+/).slice(0, 8).join(' ')).replace(/-/g, '%2D')}` : null);
/** The report's file name: only small letters, numbers and hyphens, so a slug can never point to another folder. */
export const reportName = (slug) => `${String(slug || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '') || 'article'}-check-report.html`;
const SENSITIVE = { health: 'health', money: 'money', law_politics: 'law or politics' };

/** { colour, title, reasons } in plain words. */
export function verdictOf({ proved, explains, unproven, open, review, subject, locked }) {
  const reasons = [];
  if (locked || open || unproven) {
    if (locked) reasons.push('The AI that checked the article accepted too many wrong statements that were mixed in on purpose, so its check can\'t be trusted. Use a stronger model for the review.');
    if (unproven) reasons.push(`${unproven} statement(s) have no proof.`);
    if (open) reasons.push(`${open} statement(s) were not checked.`);
    return { colour: 'red', title: 'Do not publish yet', reasons };
  }
  if (SENSITIVE[subject]) reasons.push(`The article is about ${SENSITIVE[subject]}. A mistake can hurt someone, so ask a person who knows the subject to read it.`);
  if (explains / Math.max(1, proved + explains) > 0.45) reasons.push(`${explains} of ${proved + explains} sentences only explain or give examples. They were read, but they can't be compared with a source.`);
  if (review.fails >= 3) reasons.push(`The checking AI fell for ${review.fails} of ${review.traps} test statements before it checked properly. Its wrong answers were thrown away, but look at the proof below a little longer.`);
  if (!review.traps) reasons.push('No test statement could be mixed in, so nobody knows how carefully the check was done.');
  return reasons.length ? { colour: 'yellow', title: 'Good, but look at this first', reasons } : { colour: 'green', title: 'Passed every check', reasons: ['Every fact was matched with a line on a source page, and the checking AI noticed the wrong statements that were mixed in to test it.'] };
}

/** The whole report as a page that needs nothing from the internet. */
export function reportHtml({ title, postId, claims, verdicts, verdict, review, images, score, words, sources, date, sites = [], coverage = null }) {
  const colour = { green: '#157347', yellow: '#9a6700', red: '#b42318' }[verdict.colour];
  const rows = claims.map((c) => ({ ...c, v: verdicts[c.id] || { answer: 'open', lines: [] } }));
  const proof = (l) => `<div class="p">“${esc(l.text)}” ${deepLink(l) ? `<a href="${esc(deepLink(l))}" target="_blank" rel="noopener noreferrer">see it on ${esc(host(l.url))}</a>` : `<span>${esc(host(l.url))}</span>`}</div>`;
  const facts = rows.filter((r) => r.v.answer === 'proved');
  const samples = [...facts].filter((r) => r.v.lines.some((l) => /^https?:/.test(l.url))).sort((a, b) => (b.text.match(/\d/g) || []).length - (a.text.match(/\d/g) || []).length).slice(0, 3);
  const others = rows.filter((r) => r.v.answer !== 'proved');
  const label = { explains: 'explains, no source needed', no: 'NO PROOF', open: 'NOT CHECKED' };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Check report: ${esc(title)}</title>
<style>body{font:17px/1.6 system-ui,sans-serif;max-width:820px;margin:0 auto;padding:24px 16px;color:#1c2024;background:#fff}h1{font-size:26px;line-height:1.3}h2{font-size:20px;margin-top:36px}
.v{border-left:8px solid ${colour};padding:12px 18px;background:#f6f7f9}.v b{color:${colour};font-size:22px}li,.r{margin:10px 0}.r{border-top:1px solid #dde1e6;padding-top:10px}.p{color:#4a5260;font-size:15px;margin-top:4px}
img{max-width:220px;height:auto;margin:6px 10px 6px 0}a{color:#1a4fd6}@media(prefers-color-scheme:dark){body{background:#14171b;color:#e8eaed}.v{background:#1f242a}.p{color:#aeb6c1}.r{border-color:#333a42}a{color:#8fb0ff}.v b{filter:brightness(1.7)}}</style></head><body>
<h1>${esc(title)}</h1><p>Check report, ${esc(date)}${postId ? `, draft number ${esc(postId)}` : ''}. The MCP server wrote this page itself; the AI that wrote the article can't change what it says here.</p>
<div class="v"><b>${esc(verdict.title)}</b><ul>${verdict.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
<h2>What was checked</h2><ul><li>${facts.length} fact sentences have a proof line on a source page.</li><li>${rows.filter((r) => r.v.answer === 'explains').length} sentences explain or give an example.</li>
<li>${review.traps} wrong statements were mixed in as a test; ${review.caught} were noticed. Answers given together with a missed one were thrown away.</li>
<li>Each section was read for words a beginner would not understand.</li><li>${esc(words)} words, ${esc(sources)} source pages${score ? `, ${esc(score)} of 100 points` : ''}. No sentence is copied from a source.</li></ul>
<h2>Your 3-minute check (you don't need to know the subject)</h2><ol><li>Click these links. The browser opens the source at the right line. Does it say the same as the article?${samples.map((r) => `<div class="r">${esc(r.text)}${r.v.lines.slice(0, 1).map(proof).join('')}</div>`).join('')}</li>
<li>Look at the pictures. Do they show what the article is about?<br>${images.map((i) => `<img src="${esc(i.src)}" alt="${esc(i.alt)}">`).join('')}</li>
<li>Read the article once. If you don't understand a sentence, your readers won't either: tell the AI "explain this sentence more simply".</li></ol>
${sites.length ? `<h2>Where the facts come from</h2><ul>${sites.map((x) => `<li><a href="${esc(/^https?:/.test(x.url) ? x.url : '#')}" target="_blank" rel="noopener noreferrer">${esc(x.site)}</a>: ${x.level === 'weak' ? '<b>little known</b>, ' : ''}${esc(x.why || 'trust not checked')}</li>`).join('')}</ul>` : ''}
${coverage ? `<h2>Which countries were covered</h2><p>Reports were found for: ${esc(coverage.countries.join(', ') || 'no country')}.</p>${coverage.leftOut.length ? `<ul>${coverage.leftOut.map((x) => `<li>Left out: ${esc(x.country)} (${esc(x.why)})</li>`).join('')}</ul>` : ''}${coverage.regions.length ? `<ul>${coverage.regions.map((x) => `<li>Searched separately: ${esc(x.region)}: ${esc(x.found)}</li>`).join('')}</ul>` : ''}<p>Nobody can prove that nothing was missed: some attacks are never reported.</p>` : ''}
<h2>What this check can't promise</h2><p>A source can be wrong itself, and an explanation can be right but clumsy. This check makes mistakes much less likely; it does not make them impossible.</p>
${others.length ? `<h2>Sentences without a source line</h2>${others.map((r) => `<div class="r"><b>${esc(label[r.v.answer] || r.v.answer)}:</b> ${esc(r.text)}</div>`).join('')}` : ''}
<h2>Every fact and its proof</h2>${facts.map((r) => `<div class="r">${esc(r.text)}${r.v.lines.map(proof).join('')}</div>`).join('')}
</body></html>`;
}
