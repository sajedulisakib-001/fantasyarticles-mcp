// Rules of the subject, checked on the finished text: religion, wars, money, news, entertainment.
// Only what a program can judge is an error; what needs a person's judgement is a warning.
import { pageText } from './netguard.mjs';

const RELIGION = /\b(?:religio(?:n|ns|us)|islam(?:ic)?|muslims?|christian(?:s|ity)?|catholic(?:s|ism)?|protestant(?:s|ism)?|jewish|judaism|hindu(?:s|ism)?|buddhis(?:t|ts|m)|sikh(?:s|ism)?|bible|biblical|qur'?an|koran|torah|theolog(?:y|ical)|scriptures?|gospels?|prophets?)\b/gi;
const WAR = /\b(?:war|wars|warfare|invasion|airstrikes?|ceasefire|armed conflict|insurgency|genocide|siege|battle of)\b/i;
/** "War" that is not a war. */
const NOT_WAR = /\b(?:star wars|god of war|gears of war|(?:console|browser|price|cola|format|streaming|bidding|trade|culture|chip|current|currents|app|patent|talent|edit|flame|turf|smartphone|burger|sneaker|ad) wars?|war of the currents|wars? on (?:drugs|plastic|cancer|waste)|tug[ -]of[ -]war|battle of the (?:bands|sexes))\b/gi;
const HARM = /\b(?:killed|dead|deaths?|died|casualt(?:y|ies)|wounded|injured|displaced|refugees|fatalities)\b/i;
const ATTRIBUTED = /\b(?:according to|says?|said|estimat\w*|report(?:s|ed)|claim(?:s|ed)?|recorded|counted|documented|verified by|figures from|data from|put the|historians|ministry|united nations|\bUN\b|red cross)\b/i;
const LOADED = /\b(?:evil|barbaric|savages?|heroic|butchers?|bloodthirsty|puppet regime|so-called|cowardly|monsters?|slaughter(?:ed)?)\b/gi;
const GRAPHIC = /\b(?:corpses?|dead bod(?:y|ies)|bodies|blood(?:y|ied)?|mutilated|execution|gore|wounds?)\b/i;
const MARKET = /\b(?:prices?|interest rates?|exchange rates?|inflation|stocks?|shares?|bitcoin|crypto\w*|bond yields?|mortgage rates?|markets?|gdp)\b/i;
const FIGURE = /(?:[$€£¥₹৳]\s?\d|\b\d[\d,.]*\s?(?:%|percent|per cent|dollars|euros|pounds|taka|rupees|yen))/i;
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december';
const DATED = new RegExp(`\\b(?:as of|as at|on|in|since|for|by|during|until)\\s+(?:early |mid-|late |the (?:end|start) of )?(?:\\d{1,2}\\s+)?(?:(?:${MONTHS})\\s+)?(?:\\d{1,2},\\s*)?(?:19|20)\\d{2}\\b`, 'i');
const PROMISE = /\b(?:guaranteed (?:returns?|profits?|income)|risk-free (?:returns?|profits?|investment)|can(?:'|’)?t lose|you should (?:buy|sell|invest in)|buy now before|get rich)\b/i;
const RUMOUR = /\b(?:rumou?rs?|rumou?red|insiders? (?:say|claim)|sources close to|allegedly)\b/gi;

const sentences = (text) => text.split(/(?<=[.!?])\s+/);
const list = (found) => [...new Set(found.map((w) => w.toLowerCase()))].slice(0, 6).join(', ');

/** Whether the title or a section heading is about a war (not "Star Wars" or a price war). */
export const isConflict = (title, headings = []) => [title, ...headings].some((t) => WAR.test(String(t).replace(NOT_WAR, '')));

/**
 * @param {{title: string, content: string, text: string, subject: string, type: string, pages: string[], imagesChecked?: Array<{shows: string}>, now?: Date}} a
 *   text = the article without its Sources list; pages = the text of the verified source pages
 * @returns {{errors: string[], warnings: string[]}}
 */
export function subjectChecks({ title, content, text, subject, type, pages, imagesChecked = [], now = new Date() }) {
  const errors = [];
  const warnings = [];
  const headings = [...content.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)].map((m) => pageText(m[1]));

  // Religion: never the topic; a neutral mention only where a fact needs it.
  const inTitle = [title, ...headings].join(' . ').match(RELIGION);
  const inText = text.match(RELIGION);
  if (inTitle) {
    warnings.push(`The title or a heading is about religion (${list(inTitle)}): we don't publish religious topics. Choose another topic, or another angle if this is history.`);
  } else if (inText) {
    warnings.push(`The text mentions religion ${inText.length} time(s) (${list(inText)}): keep only what a historical or war fact needs, neutral, with a source, and no beliefs, teaching or commentary.`);
  }

  if (isConflict(title, headings)) {
    const bare = sentences(text).filter((s) => HARM.test(s) && /\d/.test(s.replace(/\b(?:1\d|20)\d{2}\b/g, '')) && !ATTRIBUTED.test(s));
    if (bare.length) errors.push(`Say who gives each number of dead, wounded or displaced people ("according to …", "the UN estimates …"): ${bare.slice(0, 3).map((s) => `"${s.trim().slice(0, 120)}"`).join('; ')}`);
    const loaded = text.match(LOADED);
    if (loaded) warnings.push(`Words that take a side (${list(loaded)}): use neutral words, or put them in a quote with the speaker's name.`);
    const graphic = imagesChecked.filter((i) => GRAPHIC.test(i.shows || ''));
    if (graphic.length) errors.push('No graphic images in an article about a war: choose a map, a place, a document or a portrait instead.');
    warnings.push('War or conflict: make sure the sources include each side and an independent one, and that disputed facts are called disputed.');
  }

  if (subject === 'money' || subject === 'business') {
    const undated = MARKET.test(text) && FIGURE.test(text) && !DATED.test(text);
    if (undated) errors.push('Prices, rates and market figures change: say the date of each one ("as of 12 March 2026") and name its source. market_data gives dated figures.');
    if (PROMISE.test(text)) errors.push(`No promises or advice to buy or sell: remove "${text.match(PROMISE)[0]}".`);
  }

  // News needs recent sources. In January and February last year's pages still count.
  if (type === 'news') {
    const year = now.getFullYear();
    const recent = new RegExp(`\\b(?:${now.getMonth() < 2 ? `${year - 1}|` : ''}${year})\\b`);
    const fresh = pages.filter((p) => recent.test(p)).length;
    if (fresh < 2) errors.push(`News needs recent sources: only ${fresh} of the source pages mention ${year}; at least 2 are needed.`);
  }

  if (['entertainment', 'movies_tv', 'music', 'gaming', 'viral_trends'].includes(subject)) {
    const rumour = text.match(RUMOUR);
    if (rumour) warnings.push(`Rumour words (${list(rumour)}): leave out what no official or established source confirms, above all about private lives.`);
  }
  return { errors, warnings };
}
