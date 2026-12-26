// Which countries does a news item name? Used to see where something happened, and which parts of the world nobody looked at.
const REGION_CODES = {
  'North America': 'US CA MX', 'Latin America': 'BR AR CL CO PE VE EC BO PY UY CR PA GT HN SV NI CU DO HT JM TT PR GY SR BZ BB BS',
  Europe: 'GB IE FR DE ES PT IT NL BE LU CH AT DK NO SE FI IS PL CZ SK HU RO BG GR CY MT HR SI RS BA ME MK AL XK EE LV LT UA BY MD RU',
  'Middle East': 'TR IL PS LB SY JO IQ IR SA AE QA KW BH OM YE', Africa: 'ZA NG KE EG MA DZ TN LY SD SS ET GH CI SN ML BF NE TD CM GA CG CD AO ZM ZW MZ MW TZ UG RW BI NA BW LS SZ MG MU SC SO DJ ER GM GN GW LR SL TG BJ MR CV',
  'South Asia': 'IN PK BD LK NP BT MV AF', 'East and Southeast Asia': 'CN HK MO TW JP KR KP MN VN LA KH TH MM MY SG ID PH BN TL KZ UZ KG TJ TM AZ AM GE', Oceania: 'AU NZ FJ PG SB VU WS TO',
};
const ALSO = { US: 'U\\.S\\.|USA|United States|American', GB: 'U\\.K\\.|UK|Britain|British|England|Scotland', KR: 'South Korean?', KP: 'North Korean?', RU: 'Russian?', TR: 'Turkey|Turkish|Türkiye', CZ: 'Czech', AE: 'UAE|Emirates|Emirati',
  AU: 'Australian?', IN: 'Indian?', PK: 'Pakistani?', BD: 'Bangladeshi?', LK: 'Sri Lankan?', NP: 'Nepal(?:i|ese)?', DE: 'German(?!e)', FR: 'French', ES: 'Spanish', PT: 'Portuguese', IT: 'Italian?', NL: 'Dutch|Netherlands', BE: 'Belgian', CH: 'Swiss', AT: 'Austrian?',
  DK: 'Danish', NO: 'Norwegian', SE: 'Swedish', FI: 'Finnish', PL: 'Polish(?= )', UA: 'Ukrainian', RO: 'Romanian?', GR: 'Greek', HU: 'Hungarian', IL: 'Israeli', PS: 'Palestin(?:e|ian)', IR: 'Iranian', IQ: 'Iraqi', SA: 'Saudi', QA: 'Qatari', KW: 'Kuwaiti', LB: 'Lebanese',
  EG: 'Egyptian', ZA: 'South African?', NG: 'Nigerian', KE: 'Kenyan?', GH: 'Ghanaian', MA: 'Moroccan', ET: 'Ethiopian?', UG: 'Ugandan?', TZ: 'Tanzanian?', CD: 'DR Congo|Congolese', CI: 'Ivory Coast|Ivorian', JP: 'Japanese', CN: 'Chinese', TW: 'Taiwanese', HK: 'Hong Kong', VN: 'Vietnamese',
  TH: 'Thai', MY: 'Malaysian?', SG: 'Singaporean?', ID: 'Indonesian?', PH: 'Philippines|Filipino|Philippine', MM: 'Myanmar', KZ: 'Kazakh', BR: 'Brazilian?', AR: 'Argentin(?:a|e|ian)', CL: 'Chilean', CO: 'Colombian?', PE: 'Peruvian', VE: 'Venezuelan?', MX: 'Mexican', CA: 'Canadian', NZ: 'New Zealand' };
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LIST = Object.entries(REGION_CODES).flatMap(([region, codes]) => codes.split(' ').map((code) => {
  const name = names.of(code).replace(/ \(.*\)$/, '').replace(/^Hong Kong.*/, 'Hong Kong').replace(/^Macao.*/, 'Macao').replace(' & ', ' and ');
  // "Georgia" and "Jordan" are also a state and a name: only with a second hint they would be safe, so they need "in" before them.
  const plain = ['GE', 'JO', 'TD', 'GN', 'ML', 'NE'].includes(code) ? `(?<=\\b(?:in|from|of) )${esc(name)}` : esc(name);
  return { code, name, region, find: new RegExp(`(?<![\\p{L}])(?:${[plain, ALSO[code]].filter(Boolean).join('|')})(?![\\p{L}])`, 'u') };
}));
export const REGIONS = Object.keys(REGION_CODES);

/** @returns {Array<{code, name, region}>} */
export const countriesIn = (text) => LIST.filter((c) => c.find.test(String(text)));
