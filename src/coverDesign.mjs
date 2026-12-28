// Featured pictures designed like a magazine cover with the punch of a video thumbnail. One to three real photos
// are corrected and colour-graded as one set; the photo itself decides where the headline goes and how big it can
// be, so the subject stays visible. Several finished options are made; the agent compares them and picks one.
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const DIR = fileURLToPath(new URL('../fonts/', import.meta.url));
// The text engine on macOS asks Apple's font system, which never sees our font files, so every headline fell back
// to Helvetica. Its fontconfig side does read them. Set before the first text is drawn; a user's own setting wins.
if (process.platform === 'darwin' && !process.env.PANGOCAIRO_BACKEND) process.env.PANGOCAIRO_BACKEND = 'fc';
if (!process.env.FONTCONFIG_FILE) process.env.FONTCONFIG_FILE = join(DIR, 'fonts.conf');
const FONT = {
  bold: { file: join(DIR, 'DMSans-Bold.ttf'), name: 'DM Sans 9pt Bold' },
  semi: { file: join(DIR, 'DMSans-SemiBold.ttf'), name: 'DM Sans 9pt Semi-Bold' },
  serif: { file: join(DIR, 'LibreBaskerville-Bold.ttf'), name: 'Libre Baskerville Bold' },
};

export const LAYOUTS = ['overlay', 'fade', 'panel', 'band', 'lens', 'spotlight', 'number', 'duotone', 'print', 'callout', 'duo', 'trio', 'inset', 'photo'];
export const GRADES = ['natural', 'clean', 'cinematic', 'warm', 'cool', 'moody', 'mono', 'none'];
export const TEXT_SIZES = ['medium', 'large', 'huge'];

/** The website's topic colours (Atlas theme). */
export const TOPIC_COLOURS = {
  science: '#3d7bff', tech: '#8b5cf6', health: '#f0b429', history: '#8d97ad', business: '#14b8c4', earth: '#2fbf5f', life: '#ff7051', news: '#ff5c93',
};
const TOPIC_WORDS = [
  ['news', /\b(news|politic\w*|election\w*|breaking)\b/],
  ['tech', /\b(tech\w*|ai|artificial|computer\w*|software|internet|online|robot\w*|digital|cyber\w*|chip\w*|app|apps|phone\w*|gpt|crypto\w*|nft\w*|hack\w*)\b/],
  ['health', /\b(health\w*|body|mind|brain|medic\w*|sleep\w*|food|diet|fitness|disease\w*|cancer|doctor\w*|mental|depress\w*|habit\w*)\b/],
  ['history', /\b(histor\w*|war|wars|ancient|empire\w*|century|colonial|dynast\w*)\b/],
  ['business', /\b(business|money|econom\w*|market\w*|financ\w*|bank\w*|compan\w*|trade|price\w*|ceo)\b/],
  ['earth', /\b(earth|climate|nature|environment\w*|weather|animal\w*|ocean\w*|forest\w*|leaves|autumn|winter|temperature\w*)\b/],
  ['science', /\b(science|space|physic\w*|math\w*|chemi\w*|astro\w*|quantum|universe|biolog\w*|rocket\w*|planet\w*|gravity|prime|numbers?)\b/],
  ['life', /\b(life|culture|film\w*|movie\w*|music|sport\w*|entertain\w*|art|travel|oscar\w*|birthday)\b/],
];
// News photos get only a correction: a news picture must show what happened. History stays natural too.
const GRADE_FOR = { science: 'cool', tech: 'cinematic', health: 'clean', history: 'natural', business: 'cinematic', earth: 'natural', life: 'warm', news: 'natural' };

// Tone curve points (in -> out), shadow and highlight tints, saturation and vibrance. Gentle on purpose:
// the photo has to stay true, the grade only gives the set one mood.
const GRADE = {
  natural: { curve: [[0, 0.012], [0.25, 0.235], [0.5, 0.5], [0.75, 0.766], [1, 0.99]], sh: [0, 0, 0], hi: [0, 0, 0], sat: 1, vib: 0.16 },
  clean: { curve: [[0, 0.03], [0.25, 0.268], [0.5, 0.535], [0.75, 0.78], [1, 0.995]], sh: [0, 0.004, 0.012], hi: [0.008, 0.004, 0], sat: 0.97, vib: 0.12 },
  cinematic: { curve: [[0, 0.035], [0.25, 0.215], [0.5, 0.495], [0.75, 0.78], [1, 0.965]], sh: [-0.028, 0.008, 0.038], hi: [0.032, 0.012, -0.028], sat: 0.94, vib: 0.14 },
  warm: { curve: [[0, 0.045], [0.25, 0.25], [0.5, 0.51], [0.75, 0.762], [1, 0.965]], sh: [0.022, 0.01, -0.008], hi: [0.028, 0.014, -0.022], sat: 0.9, vib: 0.06 },
  cool: { curve: [[0, 0.03], [0.25, 0.225], [0.5, 0.5], [0.75, 0.775], [1, 0.985]], sh: [-0.014, 0.004, 0.036], hi: [-0.006, 0.004, 0.014], sat: 0.98, vib: 0.14 },
  moody: { curve: [[0, 0.04], [0.25, 0.2], [0.5, 0.45], [0.75, 0.72], [1, 0.945]], sh: [-0.01, 0.004, 0.024], hi: [0.012, 0.006, -0.006], sat: 0.8, vib: 0.05 },
  mono: { curve: [[0, 0.03], [0.25, 0.22], [0.5, 0.5], [0.75, 0.78], [1, 0.98]], sh: [0, 0, 0], hi: [0, 0, 0], sat: 0, vib: 0, mono: true },
};

// ---- small helpers ----
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => { const x = rgb(a); const y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lumOf = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const lum = (h) => lumOf(...rgb(h));
const ratio = (y1, y2) => (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05);
const contrast = (a, b) => ratio(lum(a), lum(b));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return h; };
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);
const INK = '#0b1020';
const WHITE = '#ffffff';

/** Which website topic a label or title belongs to, or null. */
export function topicOf(...texts) {
  for (const t of texts) {
    const s = String(t || '').toLowerCase();
    for (const [topic, re] of TOPIC_WORDS) if (re.test(s)) return topic;
  }
  return null;
}

/** '#rrggbb' from a hex colour or topic name, or null. */
export function accentOf(value) {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  if (TOPIC_COLOURS[v]) return TOPIC_COLOURS[v];
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join('')}`;
  return null;
}

/** A version of the accent that reaches 4.5:1 on the given background. */
function inkFor(accent, bg, plain) {
  const toward = lum(bg) < 0.3 ? '#ffffff' : '#000000';
  // A topic colour that must be washed out to stay readable no longer looks like itself: then the plain text colour is better.
  for (let t = 0; t <= 0.45; t += 0.05) { const c = mix(accent, toward, t); if (contrast(c, bg) >= 4.5) return c; }
  return plain ?? toward;
}

// ---- photos: load, correct, grade ----

/** Reads a photo upright, at least W x H. */
async function loadPhoto(sharp, input, W, H, subject) {
  const meta = await sharp(input).metadata();
  const turned = (meta.orientation || 1) >= 5;
  const ow = (turned ? meta.height : meta.width) || W; const oh = (turned ? meta.width : meta.height) || H;
  // A strip far longer than it is high (or the other way) can't make a cover and would need a huge amount of memory.
  if (ow / oh > 6 || oh / ow > 6) throw new Error(`A photo of ${ow}x${oh} is too long or too tall for a cover: crop it first (at most 6 times wider than high, or higher than wide).`);
  const r = await sharp(input, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).resize(W, H, { fit: 'outside' })
    .toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (r.info.channels !== 3) throw new Error('This photo has an unusual colour format; convert it to a normal JPG first.');
  return { data: r.data, width: r.info.width, height: r.info.height, enlarged: Math.max(W / ow, H / oh), ow, oh, subject };
}

/** Levels, neutral colour, brightness spread and how colourful the photo is. */
function analyse(p) {
  const { data } = p; const n = data.length / 3; const step = Math.max(1, Math.floor(n / 80000));
  const hist = new Uint32Array(256); let cnt = 0; let sr = 0; let sg = 0; let sb = 0; let nn = 0; let sat = 0; let sy = 0; let sy2 = 0;
  for (let i = 0; i < n; i += step) {
    const r = data[i * 3]; const g = data[i * 3 + 1]; const b = data[i * 3 + 2];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b; const s = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    hist[Math.round(y)]++; cnt++; sy += y; sy2 += y * y; sat += s;
    if (s < 0.12 && y > 40 && y < 230) { sr += r; sg += g; sb += b; nn++; }
  }
  const pct = (q) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= q * cnt) return v; } return 255; };
  const mean = sy / cnt;
  return { lo: pct(0.004), hi: pct(0.996), mean, std: Math.sqrt(Math.max(0, sy2 / cnt - mean * mean)), sat: sat / cnt, neutral: nn / cnt > 0.04 ? [sr / nn, sg / nn, sb / nn] : null };
}

/** Levels as [black point, scale]: stretches a flat or veiled photo a little, never by much. */
const levels = (st) => { const lo = Math.min(st.lo, 20); const hi = Math.max(st.hi, 232); return [lo, 255 / (hi - lo)]; };

/** Per-channel correction tables: gentle white balance, levels, and (in a set) matched brightness and contrast. */
function correction(st, target) {
  let gains = [1, 1, 1];
  if (st.neutral && st.sat > 0.03) {
    const grey = (st.neutral[0] + st.neutral[1] + st.neutral[2]) / 3;
    gains = st.neutral.map((c) => 1 + clamp((grey / c - 1) * 0.7, -0.06, 0.06));
  }
  const [lo, a] = levels(st);
  const m1 = (st.mean - lo) * a; const s1 = st.std * a;
  const k = target ? clamp(1 + 0.5 * (target.std / Math.max(8, s1) - 1), 0.88, 1.15) : 1;
  const d = target ? 0.5 * (target.mean - m1) : 0;
  return gains.map((gn) => Uint8Array.from({ length: 256 }, (_, v) => Math.round(clamp(((v * gn - lo) * a - m1) * k + m1 + d, 0, 255))));
}

/** Monotone smooth tone curve as a 256-entry table (Fritsch-Carlson). */
function curveLut(points) {
  const xs = points.map((q) => q[0]); const ys = points.map((q) => q[1]); const n = xs.length;
  const d = []; for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n); m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    const a = m[i] / d[i]; const b = m[i + 1] / d[i]; const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  const lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const x = v / 255; let i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i]; const t = (x - xs[i]) / h; const t2 = t * t; const t3 = t2 * t;
    lut[v] = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  }
  return lut;
}

/** Correction then grade, in place. Black-and-white photos stay neutral black and white. */
function gradePhoto(p, luts, g, monoSource) {
  const d = p.data; const curve = curveLut(g.curve); const mono = g.mono || monoSource;
  for (let i = 0; i < d.length; i += 3) {
    let r = curve[luts[0][d[i]]]; let gg = curve[luts[1][d[i + 1]]]; let b = curve[luts[2][d[i + 2]]];
    let y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    if (mono) { r = y; gg = y; b = y; } else {
      const ws = (1 - y) * (1 - y); const wh = y * y;
      r += g.sh[0] * ws + g.hi[0] * wh; gg += g.sh[1] * ws + g.hi[1] * wh; b += g.sh[2] * ws + g.hi[2] * wh;
      y = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
      const s = Math.max(r, gg, b) - Math.min(r, gg, b);
      let f = g.sat * (1 + g.vib * (1 - Math.min(1, s * 2)));
      if (r > gg && gg > b && s > 0.06 && s < 0.5 && y > 0.18 && y < 0.88) f = 1 + (f - 1) * 0.3; // skin tones stay true
      r = y + (r - y) * f; gg = y + (gg - y) * f; b = y + (b - y) * f;
    }
    d[i] = clamp(Math.round(r * 255), 0, 255); d[i + 1] = clamp(Math.round(gg * 255), 0, 255); d[i + 2] = clamp(Math.round(b * 255), 0, 255);
  }
}

/** Corrects and grades one picture at its own size (for pictures inside the article). PNG out. */
export async function gradeOnly(sharp, input, kind) {
  const r = await sharp(input).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const p = { data: r.data, width: r.info.width, height: r.info.height };
  if (GRADE[kind] && r.info.channels === 3) { const st = analyse(p); gradePhoto(p, correction(st, null), GRADE[kind], st.sat < 0.035); }
  return sharp(p.data, { raw: r.info }).png().toBuffer();
}

// ---- what the photo shows: an importance map ----
const GRID = 64;

/** 0..1 per cell: detail, the most eye-catching point, and the agent's subject box (which always counts fully). */
async function importanceMap(sharp, p) {
  const gw = GRID; const gh = Math.max(8, Math.round((GRID * p.height) / p.width));
  const raw = { raw: { width: p.width, height: p.height, channels: 3 } };
  const { data } = await sharp(p.data, raw).greyscale().resize(gw, gh, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const e = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const v = data[y * gw + x];
    const dx = x + 1 < gw ? Math.abs(v - data[y * gw + x + 1]) : 0; const dy = y + 1 < gh ? Math.abs(v - data[(y + 1) * gw + x]) : 0;
    e[y * gw + x] = Math.min(1, (dx + dy) / 42);
  }
  const map = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0; let n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i; const yy = y + j; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) { s += e[yy * gw + xx]; n++; } }
    map[y * gw + x] = (s / n) * 0.8;
  }
  // On a plain background (studio, sky, wall), whatever differs from the background colour is the subject.
  const col = (await sharp(p.data, raw).resize(gw, gh, { fit: 'fill' }).raw().toBuffer());
  const ring = [];
  for (let x = 0; x < gw; x++) ring.push(x, (gh - 1) * gw + x);
  for (let y = 1; y < gh - 1; y++) ring.push(y * gw, y * gw + gw - 1);
  const med = [0, 1, 2].map((c) => { const v = ring.map((k) => col[k * 3 + c]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const spread = Math.sqrt(ring.reduce((t, k) => t + [0, 1, 2].reduce((q, c) => q + (col[k * 3 + c] - med[c]) ** 2, 0), 0) / ring.length / 3);
  if (spread < 28) {
    for (let k = 0; k < gw * gh; k++) {
      const dist = Math.sqrt([0, 1, 2].reduce((q, c) => q + (col[k * 3 + c] - med[c]) ** 2, 0) / 3);
      map[k] = Math.max(map[k], clamp((dist - spread - 6) / 40, 0, 1) * 0.85);
    }
  }
  let focus = null;
  if (p.subject) {
    const [x0, y0, x1, y1] = p.subject.map((v) => clamp(v / 100, 0, 1));
    focus = { x: (x0 + x1) / 2, y: y0 + (y1 - y0) * 0.35 }; // heads and faces sit high in a subject: crops keep the top
    // The agent decided what the subject is: only its box counts as subject; the rest is kept when possible.
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const fx = (x + 0.5) / gw; const fy = (y + 0.5) / gh;
      map[y * gw + x] = fx >= x0 && fx <= x1 && fy >= y0 && fy <= y1 ? 1 : Math.min(map[y * gw + x], 0.55);
    }
  } else {
    const size = 256;
    const { info } = await sharp(p.data, raw).resize(size, size, { fit: 'cover', position: sharp.strategy.attention }).toBuffer({ resolveWithObject: true });
    if (info.attentionX !== undefined) {
      const sc = Math.max(size / p.width, size / p.height);
      focus = { x: info.attentionX / (p.width * sc), y: info.attentionY / (p.height * sc) };
      const sx = 0.1 * gw; const sy = 0.14 * gh;
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
        const g = Math.exp(-(((x + 0.5 - focus.x * gw) ** 2) / (2 * sx * sx) + ((y + 0.5 - focus.y * gh) ** 2) / (2 * sy * sy)));
        map[y * gw + x] = Math.max(map[y * gw + x], g);
      }
    }
  }
  const at = (fx, fy) => map[clamp(Math.floor(fy * gh), 0, gh - 1) * gw + clamp(Math.floor(fx * gw), 0, gw - 1)];
  return { map, gw, gh, at, focus };
}

/** Importance inside a window (fractions of the photo): total, and how much of it is "subject" (above 0.6). */
function massIn(imp, x, y, w, h) {
  let all = 0; let subj = 0;
  const x0 = Math.floor(x * imp.gw); const x1 = Math.ceil((x + w) * imp.gw); const y0 = Math.floor(y * imp.gh); const y1 = Math.ceil((y + h) * imp.gh);
  for (let yy = Math.max(0, y0); yy < Math.min(imp.gh, y1); yy++) for (let xx = Math.max(0, x0); xx < Math.min(imp.gw, x1); xx++) {
    const v = imp.map[yy * imp.gw + xx]; all += v; if (v >= 0.6) subj += v;
  }
  return { all, subj };
}

/** The photo cropped to bw x bh, keeping as much of what matters as possible. */
async function crop(sharp, p, imp, bw, bh, { aim = null, zoom = 1 } = {}) {
  const sc = Math.max(bw / p.width, bh / p.height) * zoom;
  const sw = Math.max(bw, Math.round(p.width * sc)); const sh = Math.max(bh, Math.round(p.height * sc));
  const fw = bw / sw; const fh = bh / sh; const total = massIn(imp, 0, 0, 1, 1);
  let best = null;
  for (let k = 0; k <= 32 * 9; k++) {
    // every horizontal place, each with 9 vertical places
    const fx = (1 - fw) * (Math.floor(k / 9) / 32); const fy = (1 - fh) * ((k % 9) / 8);
    const m = massIn(imp, fx, fy, fw, fh);
    const centre = imp.focus ? -Math.abs(fx + fw * (aim ?? 0.5) - imp.focus.x) * (aim === null ? 1 : 3) - Math.abs(fy + fh / 2 - imp.focus.y) : 0;
    const score = (total.subj ? (m.subj / total.subj) * 3 : 0) + (total.all ? m.all / total.all : 0) + centre * 0.6;
    if (!best || score > best.score) best = { score, fx, fy, m };
  }
  const left = clamp(Math.round(best.fx * sw), 0, sw - bw); const top = clamp(Math.round(best.fy * sh), 0, sh - bh);
  const data = await sharp(p.data, { raw: { width: p.width, height: p.height, channels: 3 } }).resize(sw, sh).extract({ left, top, width: bw, height: bh }).raw().toBuffer();
  const win = { x: left / sw, y: top / sh, w: fw, h: fh };
  return {
    data, width: bw, height: bh, win, zoom,
    /** share of the subject inside part of this crop (fractions of the crop) */
    subjectIn: (x, y, w, h) => (total.subj ? massIn(imp, win.x + x * win.w, win.y + y * win.h, w * win.w, h * win.h).subj / total.subj : 0),
    kept: total.all ? best.m.all / total.all : 1,
    keptSubject: total.subj ? best.m.subj / total.subj : 1,
    /** importance at a point of this crop (0..1 fractions of the crop) */
    at: (cx, cy) => imp.at(win.x + cx * win.w, win.y + cy * win.h),
  };
}

// ---- type ----
async function textImage(sharp, markup, font, size, { align = 'left', lineHeight = 1 } = {}) {
  return sharp({ text: { text: `<span line_height="${lineHeight}">${markup}</span>`, font: `${font.name} ${size}`, fontfile: font.file, dpi: 72, rgba: true, align } })
    .png().toBuffer({ resolveWithObject: true });
}

const trackingFor = (size, u) => (size >= 56 * u ? -0.03 : size >= 36 * u ? -0.02 : -0.01);
const span = (text, { colour, alpha, tracking = 0, size }) => `<span foreground="${colour}"${alpha ? ` alpha="${alpha}%"` : ''}`
  + `${tracking ? ` letter_spacing="${Math.round(tracking * size * 1024)}"` : ''}>${esc(text)}</span>`;

/** Splits words into at most maxLines lines no wider than maxW, as even as possible, with no lone last word when avoidable. */
const WEAK = new Set(['are', 'was', 'were', 'be', 'will', 'can', 'has', 'have', 'who', 'which', 'than', 'into', 'about', 'not', 'this', 'their', 'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'and', 'or', 'but', 'with', 'from', 'as', 'is', 'its', 'your', 'our', 'my', 'that']);

function breakLines(widths, space, maxW, maxLines, words = []) {
  const n = widths.length; const lineW = (i, j) => widths.slice(i, j).reduce((a, b) => a + b, 0) + space * (j - i - 1);
  if (!n || widths.some((w) => w > maxW)) return null;
  let lines = 1; let cur = widths[0];
  for (let k = 1; k < n; k++) { if (cur + space + widths[k] <= maxW) cur += space + widths[k]; else { lines++; cur = widths[k]; } }
  if (lines > maxLines) return null;
  let best = null;
  const walk = (start, left, acc) => {
    if (left === 1) {
      const w = lineW(start, n); if (w > maxW) return;
      const all = [...acc, [start, n]]; const widest = Math.max(...all.map(([a, b]) => lineW(a, b)));
      const lone = all.length > 1 && n - start === 1 ? 1 : 0;
      const weak = all.slice(0, -1).filter(([, e]) => WEAK.has(String(words[e - 1] || '').toLowerCase().replace(/[^\p{L}]/gu, ''))).length;
      const rag = all.slice(0, -1).reduce((t, [x, y]) => t + (widest - lineW(x, y)) ** 2, 0) / widest; // uneven lines look careless
      const stub = all.length > 2 ? all.filter(([x, y]) => y - x === 1 && lineW(x, y) < widest * 0.45).length : 0; // "are" alone on a line
      const score = widest + lone * maxW * 0.3 + (weak + stub) * maxW * 0.2 + rag * 0.8;
      if (!best || score < best.score) best = { score, lines: all, widest, flaws: weak + lone + stub };
      return;
    }
    for (let k = start + 1; k <= n - left + 1; k++) { if (lineW(start, k) > maxW) break; walk(k, left - 1, [...acc, [start, k]]); }
  };
  if (n <= 16) walk(0, lines, []);
  return best;
}

/** Measures a title once so many sizes and widths can be tried without drawing. */
async function measurer(sharp, title, font) {
  const words = title.trim().split(/\s+/); const REF = 100; const cache = new Map();
  const w = async (s, tr) => (await textImage(sharp, span(s, { colour: WHITE, tracking: tr, size: REF }), font, REF)).info.width;
  return {
    words,
    async at(tracking) {
      if (!cache.has(tracking)) {
        const widths = await Promise.all(words.map((x) => w(x, tracking)));
        cache.set(tracking, { widths, space: (await w('n n', tracking)) - (await w('nn', tracking)) });
      }
      return cache.get(tracking);
    },
  };
}

/** Plans a headline: the line split at a size, or null when it doesn't fit. */
async function planHeadline(m, size, maxW, maxLines, u) {
  const tracking = trackingFor(size, u); const { widths, space } = await m.at(tracking);
  const k = size / 100; const plan = breakLines(widths.map((x) => x * k), space * k, maxW, maxLines, m.words);
  return plan ? { size, tracking, lines: plan.lines, width: plan.widest, flaws: plan.flaws } : null;
}

const leading = (size, u) => (size >= 90 * u ? 0.94 : 0.98);

/** A font's own line spacing, as a share of its size: the line_height factor multiplies it, not the size. */
const NATURAL = new Map();
async function naturalLead(sharp, font) {
  if (!NATURAL.has(font.file)) {
    const one = await textImage(sharp, span('Hg', { colour: WHITE, size: 100 }), font, 100);
    const two = await textImage(sharp, `${span('Hg', { colour: WHITE, size: 100 })}\n${span('Hg', { colour: WHITE, size: 100 })}`, font, 100);
    NATURAL.set(font.file, clamp((two.info.height - one.info.height) / 100, 0.9, 1.6));
  }
  return NATURAL.get(font.file);
}

/** Draws a planned headline. */
async function drawHeadline(sharp, m, plan, font, { colour, accentInk, highlight, align = 'left', u }) {
  const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const marked = new Set((highlight || []).map(norm).filter(Boolean));
  const markup = plan.lines.map(([a, b]) => m.words.slice(a, b).map((w) => span(w, { colour: marked.has(norm(w)) ? accentInk : colour, tracking: plan.tracking, size: plan.size })).join(' ')).join('\n');
  return textImage(sharp, markup, font, plan.size, { align, lineHeight: leading(plan.size, u) / (await naturalLead(sharp, font)) });
}

/** The small topic label with its round dot (the website's signature). */
async function labelImage(sharp, label, size, colour, dot) {
  const t = await textImage(sharp, span(label, { colour, alpha: 90, size }), FONT.semi, size);
  const d = Math.round(size * 0.46); const gap = Math.round(size * 0.5);
  const w = d + gap + t.info.width; const h = t.info.height;
  const data = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: svg(d, d, `<circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}" fill="${dot}"/>`), left: 0, top: Math.round(h * 0.56 - d / 2) },
      { input: t.data, left: d + gap, top: 0 }]).png().toBuffer();
  return { data, info: { width: w, height: h } };
}

/** A soft shadow under white text, so it holds on any photo: the text itself, turned black, faded and blurred. */
async function softShadow(sharp, png, blur, opacity) {
  const pad = Math.ceil(blur * 3);
  const data = await sharp(png).ensureAlpha().linear([0, 0, 0, opacity], [0, 0, 0, 0])
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).blur(blur).png().toBuffer();
  return { data, pad };
}

const vignette = (w, h, amount) => svg(w, h, `<defs><radialGradient id="v" cx="50%" cy="46%" r="78%"><stop offset="0.5" stop-color="#000" stop-opacity="0"/>`
  + `<stop offset="1" stop-color="#000" stop-opacity="${amount}"/></radialGradient></defs><rect width="${w}" height="${h}" fill="url(#v)"/>`);

/** Brightness under a rectangle: sRGB luma percentiles (0..255). */
function areaStats(c, r) {
  const vals = []; const x0 = clamp(Math.round(r.x), 0, c.width - 1); const x1 = clamp(Math.round(r.x + r.w), x0 + 1, c.width);
  const y0 = clamp(Math.round(r.y), 0, c.height - 1); const y1 = clamp(Math.round(r.y + r.h), y0 + 1, c.height);
  const step = Math.max(1, Math.round(Math.sqrt(((x1 - x0) * (y1 - y0)) / 4000)));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * c.width + x) * 3; vals.push(0.2126 * c.data[i] + 0.7152 * c.data[i + 1] + 0.0722 * c.data[i + 2]);
  }
  vals.sort((a, b) => a - b);
  const q = (t) => vals[Math.min(vals.length - 1, Math.floor(t * vals.length))] ?? 0;
  return { p10: q(0.1), p50: q(0.5), p92: q(0.92) };
}

// ---- layouts ----
const SIZES = { huge: [112, 100], large: [88, 78], medium: [68, 58] };

/**
 * Where a headline sits on the photo, and how big: the biggest size that leaves the subject visible.
 * Tries sizes from huge to medium, three block widths and eight places inside the safe area.
 */
async function planOverlay(ctx, c, { blocked = [], force } = {}) {
  const { W, H, u, m } = ctx;
  const classes = force ? [force] : ['huge', 'large', 'medium'];
  const labelH = ctx.label ? ctx.labelH + Math.round(16 * u) : 0;
  const anchors = ['bl', 'tl', 'l', 'br', 'tr', 'r', 'b', 't'];
  let fallback = null;
  for (const cls of classes) {
    let best = null;
    for (const base of SIZES[cls]) {
      const size = Math.round(base * u);
      for (const frac of [0.46, 0.6, 0.76]) {
        const plan = await planHeadline(ctx.m1, size, W * frac, cls === 'huge' ? 3 : 4, u);
        if (!plan) continue;
        const twoLines = plan.lines.length <= 2;
        const bw = Math.max(plan.width, ctx.labelW || 0); const bh = labelH + plan.lines.length * size * leading(size, u) + size * 0.22;
        if (bw > W - 2 * m.x || bh > H - 2 * m.y) continue;
        for (const a of anchors) {
          const centred = a === 'b' || a === 't';
          if (centred && !twoLines) continue; const right = a === 'br' || a === 'tr' || a === 'r';
          const x = centred ? (W - bw) / 2 : right ? W - m.x - bw : m.x;
          const y = a[0] === 't' ? m.y : a[0] === 'b' ? H - m.y - bh : (H - bh) / 2;
          const rect = { x, y, w: bw, h: bh };
          const pad = 18 * u; let sum = 0; let subj = 0; let n = 0;
          for (let j = 0; j <= 10; j++) for (let i = 0; i <= 14; i++) {
            const v = c.at(clamp((rect.x - pad + (i / 14) * (rect.w + 2 * pad)) / W, 0, 0.999), clamp((rect.y - pad + (j / 10) * (rect.h + 2 * pad)) / H, 0, 0.999));
            sum += v; if (v >= 0.6) subj++; n++;
          }
          const hit = blocked.some((b) => rect.x < b.x + b.w && rect.x + rect.w > b.x && rect.y < b.y + b.h && rect.y + rect.h > b.y);
          const mean = sum / n; const cover = subj / n;
          const cost = mean + cover * 2 + plan.flaws * 0.06 + (hit ? 9 : 0) + (centred ? 0.04 : 0) + (right ? 0.02 : 0) + (frac === 0.76 ? 0.03 : 0);
          const cand = { cls, plan, rect, anchor: a, centred, right, mean, cover, cost };
          if (!best || cost < best.cost) best = cand;
          if (!fallback || cost < fallback.cost) fallback = cand;
        }
      }
    }
    const ok = best && best.mean <= 0.32 && best.cover <= 0.06 && best.cost < 9;
    if (best && (force || ok)) return { ...best, ok };
  }
  return fallback ? { ...fallback, ok: false } : null;
}

/** Draws an overlay plan on the canvas: a scrim only as strong as the text needs, then label and headline. */
async function drawOverlay(sharp, ctx, canvas, pl) {
  const { W, H, u, acc, highlight } = ctx;
  const r = pl.rect; const pad = 24 * u;
  const area = areaStats(canvas, { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad });
  const dark = area.p50 >= 172 && area.p10 >= 120; // bright area (sky, snow, studio white): dark text, the way a magazine cover does it
  const textC = dark ? INK : WHITE; const scrimC = dark ? '#f4f6fb' : mix(acc, '#04060c', 0.9);
  // Strength: the text reaches 4.5:1 against the brightest (or darkest) tenth of the area under it.
  const vs = rgb(scrimC).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const target = dark ? 205 : 112; const v = dark ? area.p10 : area.p92;
  let A = dark ? (v >= target ? 0 : (target - v) / (vs - v)) : (v <= target ? 0 : (v - target) / (v - vs));
  A = clamp(A + 0.08, dark ? 0.14 : 0.32, 0.9);
  // Gradient from the text's side of the picture: full strength over the text, eased out beyond it.
  let from; let to;
  if (pl.centred) {
    const bottom = pl.anchor === 'b'; from = [W / 2, bottom ? H : 0]; to = [W / 2, bottom ? r.y - 0.25 * H : r.y + r.h + 0.25 * H];
  } else if (pl.anchor === 'l' || pl.anchor === 'r') {
    from = [pl.right ? W : 0, H / 2]; to = [pl.right ? r.x - 0.3 * W : r.x + r.w + 0.3 * W, H / 2];
  } else {
    const fx = pl.right ? W : 0; const fy = pl.anchor[0] === 'b' ? H : 0;
    const far = [pl.right ? r.x : r.x + r.w, fy ? r.y : r.y + r.h];
    from = [fx, fy]; to = [far[0] + (far[0] - fx) * 0.6, far[1] + (far[1] - fy) * 0.6];
  }
  const len2 = (to[0] - from[0]) ** 2 + (to[1] - from[1]) ** 2 || 1;
  const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
  const t1 = clamp(Math.max(...corners.map(([x, y]) => ((x - from[0]) * (to[0] - from[0]) + (y - from[1]) * (to[1] - from[1])) / len2)), 0.3, 0.85);
  const ease = [[0, 1], [t1, 1], [t1 + (1 - t1) * 0.35, 0.55], [t1 + (1 - t1) * 0.7, 0.18], [1, 0]];
  const stops = ease.map(([o, a]) => `<stop offset="${o.toFixed(3)}" stop-color="${scrimC}" stop-opacity="${(a * A).toFixed(3)}"/>`).join('');
  const scrim = { input: svg(W, H, `<defs><linearGradient id="s" gradientUnits="userSpaceOnUse" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}">${stops}</linearGradient></defs>`
    + `<rect width="${W}" height="${H}" fill="url(#s)"/>`), left: 0, top: 0 };
  const layers = [scrim];
  if (!dark) layers.push({ input: vignette(W, H, 0.2), left: 0, top: 0 });
  const raw = { raw: { width: W, height: H, channels: 3 } };
  const under = await rgbOf(sharp, sharp(canvas.data, raw).composite([scrim]));
  const after = areaStats({ data: under, width: W, height: H }, r);
  const bgY = lumOf(...Array(3).fill(dark ? after.p10 : after.p92));
  const bgHex = hex(Array(3).fill(dark ? after.p10 : after.p92));
  const head = await drawHeadline(sharp, ctx.m1, pl.plan, ctx.font || FONT.bold, { colour: textC, accentInk: inkFor(acc, bgHex, textC), highlight, align: pl.centred ? 'centre' : 'left', u });
  const lab = ctx.label ? await labelImage(sharp, ctx.label, Math.round(26 * u), textC, acc) : null;
  const xFor = (w) => Math.round(pl.centred ? (W - w) / 2 : pl.right ? r.x + r.w - w : r.x);
  const textLayers = []; let y = Math.round(r.y);
  if (lab) { textLayers.push({ input: lab.data, left: xFor(lab.info.width), top: y }); y += lab.info.height + Math.round(16 * u); }
  textLayers.push({ input: head.data, left: xFor(head.info.width), top: y });
  if (!dark) {
    for (const t of textLayers) {
      const s = await softShadow(sharp, t.input, 10 * u, 0.4);
      layers.push({ input: s.data, left: t.left - s.pad, top: t.top - s.pad + Math.round(2 * u) });
    }
  }
  layers.push(...textLayers);
  const data = await rgbOf(sharp, sharp(canvas.data, raw).composite(layers.map((l) => ({ ...l, left: Math.round(l.left), top: Math.round(l.top) }))));
  return { data, text: dark ? 'dark' : 'white', contrast: Math.round(ratio(bgY, lum(textC)) * 10) / 10 };
}

/** The title block (label, headline, accent bar) for a solid area. */
async function textBlock(sharp, ctx, plan, { tone, bar = true }) {
  const { u, acc, highlight } = ctx;
  const textC = lum(tone) < 0.3 ? WHITE : INK; const ink = inkFor(acc, tone, textC);
  const head = await drawHeadline(sharp, ctx.m1, plan, ctx.font || FONT.bold, { colour: textC, accentInk: ink, highlight, u });
  const lab = ctx.label ? await labelImage(sharp, ctx.label, Math.round(26 * u), textC, acc) : null;
  const gap = Math.round(16 * u); const barGap = Math.round(26 * u); const barH = Math.max(4, Math.round(6 * u)); const barW = Math.round(52 * u);
  const parts = []; let y = 0;
  if (lab) { parts.push({ input: lab.data, left: 0, top: 0 }); y += lab.info.height + gap; }
  parts.push({ input: head.data, left: 0, top: y }); y += head.info.height;
  if (bar) { parts.push({ input: svg(barW, barH, `<rect width="${barW}" height="${barH}" rx="${barH / 2}" fill="${ink}"/>`), left: 0, top: y + barGap }); y += barGap + barH; }
  return { parts, h: y, contrast: Math.round(contrast(textC, tone) * 10) / 10 };
}

/** Panel colour: dark for a bright photo, light for a dark one (sometimes dark anyway, for variety). */
const toneFor = (acc, photoMean, seed) => (photoMean > 118 || seed % 3 === 0 ? mix(acc, '#070a13', 0.88) : mix(acc, '#f4f6fb', 0.92));
const meanOf = (c) => { let s = 0; let n = 0; for (let i = 0; i < c.data.length; i += 2991) { s += 0.2126 * c.data[i] + 0.7152 * c.data[i + 1] + 0.0722 * c.data[i + 2]; n++; } return s / n; };
const rawIn = (c) => ({ input: c.data, raw: { width: c.width, height: c.height, channels: 3 } });
/** Raw RGB pixels of a pipeline: compositing adds an alpha channel, which is dropped here. */
async function rgbOf(sharp, img) {
  const r = await img.raw().toBuffer({ resolveWithObject: true });
  return r.info.channels === 3 ? r.data : sharp(r.data, { raw: r.info }).removeAlpha().raw().toBuffer();
}

/** The biggest headline size (big..small at 1200 wide) that fits maxW in maxLines. */
async function fitBox(ctx, maxW, maxLines, big, small) {
  let first = null;
  for (let s = Math.round(big * ctx.u); s >= Math.round(small * ctx.u); s -= Math.max(2, Math.round(s * 0.05))) {
    const p = await planHeadline(ctx.m1, s, maxW, maxLines, ctx.u);
    if (!p) continue;
    if (!p.flaws) return p; // clean line breaks are worth a slightly smaller size
    first ??= p;
    if (s < first.size * 0.84) break;
  }
  return first || fitAnyway(ctx, maxW, small);
}

/** Last resort for a very long word: the size at which the longest word still fits. */
async function fitAnyway(ctx, maxW, small) {
  const { widths } = await ctx.m1.at(-0.01);
  const size = Math.max(8, Math.min(Math.round(small * ctx.u), Math.floor((100 * maxW) / (Math.max(...widths) * 1.04))));
  return planHeadline(ctx.m1, size, maxW, 12, ctx.u);
}

// ---- the designer ----

/**
 * Makes finished options for a featured picture, best first.
 * @param {object} sharp
 * @param {object} o { photos: [{ input, subject?: [x0,y0,x1,y1] in % }], width, height, title?, label?, layout ('auto' or one of LAYOUTS),
 *   options (1-4), text_size ('auto' or one of TEXT_SIZES), grade ('auto' or one of GRADES), accent?, highlight?: string[] }
 * @returns {Promise<Array<{ data: Buffer, layout: string, grade: string, text: string, covers_subject: number, contrast: number|null, notes: string[] }>>}
 */
export async function designCover(sharp, o) {
  const W = o.width || 1200; const H = o.height || Math.round((W * 9) / 16); const u = W / 1200;
  const topic = topicOf(o.label, o.title);
  const acc = accentOf(o.accent) || (topic && TOPIC_COLOURS[topic]) || '#4a5cff';
  const gradeKind = !o.grade || o.grade === 'auto' ? (GRADE_FOR[topic] || 'natural') : o.grade;
  const seed = hash(`${o.title || ''}|${o.label || ''}`);
  const notes = [];

  // Photos: corrected, matched to each other, graded as one set.
  const photos = [];
  for (const ph of o.photos) photos.push(await loadPhoto(sharp, ph.input, W, H, ph.subject));
  const stats = photos.map(analyse);
  let target = null;
  if (photos.length > 1) {
    const after = stats.map((s) => { const [lo, a] = levels(s); return { mean: (s.mean - lo) * a, std: s.std * a }; });
    target = { mean: after.reduce((a, s) => a + s.mean, 0) / after.length, std: after.reduce((a, s) => a + s.std, 0) / after.length };
  }
  photos.forEach((p, i) => {
    if (p.enlarged > 1.25) notes.push(`photo ${i + 1} is small (${p.ow}x${p.oh}), enlarged ${p.enlarged.toFixed(1)}x: may look soft`);
    if (gradeKind === 'none') return;
    const mono = stats[i].sat < 0.035;
    if (mono && GRADE[gradeKind] && !GRADE[gradeKind].mono) notes.push(`photo ${i + 1} is black and white: kept black and white`);
    gradePhoto(p, correction(stats[i], target), GRADE[gradeKind], mono);
  });
  const imps = [];
  for (const p of photos) imps.push(await importanceMap(sharp, p));

  // Safe area: the site also shows these pictures cut to 3:2 and 2:1, so text keeps clear of the edges.
  const m = { x: Math.round(96 * u), y: Math.round(64 * u) };
  const title = (o.title || '').trim();
  const ctx = { W, H, u, m, acc, label: title && o.label ? o.label : null, highlight: o.highlight };
  if (title) ctx.m1 = await measurer(sharp, title, FONT.bold);
  if (ctx.label) { const l = await labelImage(sharp, ctx.label, Math.round(26 * u), WHITE, acc); ctx.labelW = l.info.width; ctx.labelH = l.info.height; }
  const force = o.text_size && o.text_size !== 'auto' ? o.text_size : null;

  const n = photos.length; const want = o.layout && o.layout !== 'auto' ? o.layout : null;
  const candidates = [];
  const add = (layout, score, make) => { if (!want || want === layout) candidates.push({ layout, score, make }); };
  const bandFor = (plan) => Math.round(52 * u + (ctx.label ? ctx.labelH + 14 * u : 0) + plan.size * leading(plan.size, u) * plan.lines.length + plan.size * 0.22 + 56 * u);
  // The photos stay the main thing: the band takes at most 40% of the height. One line can be smaller than two,
  // so the biggest headline that fits wins, and two lines only when they still leave the photos most of the room.
  const bandPlan = async (big) => {
    let best = null;
    for (const lines of [1, 2]) {
      for (let s = big; s >= 50; s -= 6) {
        const p = await fitBox(ctx, W - 2 * m.x, lines, s, Math.max(48, s - 6));
        if (p && p.lines.length <= lines && bandFor(p) <= H * 0.4) { if (!best || p.size > best.size * 1.12) best = p; break; }
      }
    }
    return best || fitBox(ctx, W - 2 * m.x, 2, 56, 44);
  };

  if (title) {
    // Text on the photo, at the size the photo allows.
    const full = await crop(sharp, photos[0], imps[0], W, H);
    const pl = await planOverlay(ctx, full, { force });
    if (pl) {
      add('overlay', pl.ok ? { huge: 1, large: 0.93, medium: 0.8 }[pl.cls] - pl.mean * 0.4 : 0.4 - pl.cover, async () => {
        const r = await drawOverlay(sharp, ctx, full, pl);
        return { data: r.data, text: `${r.text} ${pl.plan.size}px, ${pl.plan.lines.length} lines, ${{ bl: 'bottom left', tl: 'top left', l: 'left', br: 'bottom right', tr: 'top right', r: 'right', b: 'bottom', t: 'top' }[pl.anchor]}`, covers: pl.cover, contrast: r.contrast };
      });
    }

    // Title on a solid panel beside the photo: nothing in the photo is covered.
    let plan = null; let frac = 0.4; let rank = -Infinity;
    for (const f of [0.38, 0.42, 0.46, 0.5]) {
      const q = await fitBox(ctx, W * f - m.x - 56 * u, 4, 88, 52);
      // big, few lines, clean breaks, and the photo as wide as possible
      const r = q ? q.size / u - q.flaws * 14 - Math.max(0, q.lines.length - 3) * 12 - (f - 0.38) * 60 : -Infinity;
      if (r > rank) { rank = r; plan = q; frac = f; }
    }
    const pw = Math.round(W * frac); const photoW = W - pw;
    const side = await crop(sharp, photos[0], imps[0], photoW, H);
    add('panel', 0.58 + 0.3 * (side.keptSubject * 0.6 + side.kept * 0.4), async () => {
      const panelLeft = side.win.x + side.win.w / 2 >= 0.5; // the photo keeps its own composition: its kept part stays on its side
      const tone = toneFor(acc, meanOf(side), seed);
      const tb = await textBlock(sharp, ctx, plan, { tone });
      const tx = panelLeft ? m.x : photoW + Math.round(56 * u); const ty = Math.round((H - tb.h) / 2);
      const data = await rgbOf(sharp, sharp({ create: { width: W, height: H, channels: 3, background: tone } })
        .composite([{ ...rawIn(side), left: panelLeft ? pw : 0, top: 0 }, ...tb.parts.map((p) => ({ ...p, left: tx + p.left, top: ty + p.top }))]));
      return { data, text: `${lum(tone) < 0.3 ? 'white' : 'dark'} ${plan.size}px on a ${panelLeft ? 'left' : 'right'} panel`, covers: 0, contrast: tb.contrast };
    });

    // Title on a band under (or over) a wide crop of the photo.
    const bplan = await bandPlan(92);
    const bandH = bandFor(bplan);
    const wide = await crop(sharp, photos[0], imps[0], W, H - bandH);
    add('band', 0.58 + 0.3 * (wide.keptSubject * 0.6 + wide.kept * 0.4) - (bandH > H * 0.4 ? 0.1 : 0), async () => {
      const top = imps[0].focus && imps[0].focus.y > 0.62; // subject low in the photo: the band goes on top
      // The band's colour is set against the strip of photo it touches, so the edge between them is clear.
      const edge = areaStats(wide, { x: 0, y: top ? 0 : wide.height - Math.round(40 * u), w: W, h: Math.round(40 * u) }).p50;
      const tone = edge > 150 ? mix(acc, '#070a13', 0.88) : edge < 90 ? mix(acc, '#f4f6fb', 0.92) : toneFor(acc, meanOf(wide), seed + 1);
      const tb = await textBlock(sharp, ctx, bplan, { tone, bar: false });
      const ty = (top ? 0 : H - bandH) + Math.round((bandH - tb.h) / 2);
      const data = await rgbOf(sharp, sharp({ create: { width: W, height: H, channels: 3, background: tone } })
        .composite([{ ...rawIn(wide), left: 0, top: top ? bandH : 0 }, ...tb.parts.map((p) => ({ ...p, left: m.x + p.left, top: ty + p.top }))]));
      return { data, text: `${lum(tone) < 0.3 ? 'white' : 'dark'} ${bplan.size}px on a ${top ? 'top' : 'bottom'} band`, covers: 0, contrast: tb.contrast };
    });

    // A lens: the photo above, the title on a band below, and a round close-up of the subject across the edge between
    // them: a magazine cover with the zoom of a video thumbnail. The close-up comes from the same graded photo.
    const D = Math.round(300 * u); const ring = Math.max(4, Math.round(7 * u)); const gapX = Math.round(40 * u);
    let lplan = null; // the biggest headline whose band leaves the photo most of the height
    const lensBand = (q) => Math.round(88 * u + (ctx.label ? ctx.labelH + 14 * u : 0) + q.size * leading(q.size, u) * q.lines.length + q.size * 0.22);
    for (let sz = 84; sz >= 44 && !lplan; sz -= 6) { const q = await fitBox(ctx, W - 2 * m.x - D - gapX, 2, sz, Math.max(40, sz - 6)); if (q && lensBand(q) <= H * 0.4) lplan = q; }
    const lbandH = lplan ? Math.max(Math.round(H * 0.26), lensBand(lplan)) : H;
    if (lplan) {
      const lwide = await crop(sharp, photos[0], imps[0], W, H - lbandH);
      const p0 = photos[0]; const f = imps[0].focus || { x: 0.5, y: 0.5 };
      const [x0, y0, x1, y1] = Array.isArray(p0.subject) && p0.subject.length === 4 ? p0.subject.map((v) => v / 100) : [f.x - 0.15, f.y - 0.15, f.x + 0.15, f.y + 0.15];
      const bw = (x1 - x0) * p0.width; const bh = (y1 - y0) * p0.height;
      // The close-up aims at the point the agent chose (an eye, a face, a label); without one, at the subject's busiest point.
      const dt = Array.isArray(o.photos[0].detail) && o.photos[0].detail.length === 2 ? o.photos[0].detail.map((v) => clamp(v / 100, 0, 1)) : null;
      const inBox = f.x >= x0 && f.x <= x1 && f.y >= y0 && f.y <= y1;
      const cx = (dt ? dt[0] : inBox ? f.x : (x0 + x1) / 2) * p0.width; const cy = (dt ? dt[1] : inBox ? f.y : (y0 + y1) / 2) * p0.height;
      // A real close-up: the photo again at Z times the size (from the original pixels where it has them), graded the same.
      // It shows the whole subject when that is small in the photo, else the detail around its most important point.
      const Z = clamp((1.2 * p0.ow) / p0.width, 1.8, 2.6);
      const big = Math.max(bw, bh) > Math.min(p0.width, p0.height) * 0.45;
      const right = ((dt ? dt[0] : f.x) - lwide.win.x) / lwide.win.w < 0.5; // the lens goes on the side away from the subject
      const seam = H - lbandH; const lx = right ? W - m.x - D : m.x; const ly = Math.round(seam - D * 0.58);
      const covers = lwide.subjectIn(lx / W, ly / seam, D / W, (seam - ly) / seam);
      const soft = (Z * p0.width) / p0.ow > 1.3; // the close-up would be enlarged past the photo's own pixels
      add('lens', (dt ? 0.96 : 0.62) - (soft ? 0.12 : 0) - covers * 1.5 - (p0.enlarged > 1.25 ? 0.15 : 0), async () => {
        const r0 = D / 2;
        const pz = await loadPhoto(sharp, o.photos[0].input, Math.round(p0.width * Z), Math.round(p0.height * Z), p0.subject);
        if (gradeKind !== 'none') gradePhoto(pz, correction(stats[0], target), GRADE[gradeKind], stats[0].sat < 0.035);
        const side = Math.round(big ? D : clamp(Math.max(bw, bh) * 1.08 * Z, D, Math.min(pz.width, pz.height)));
        const sx = clamp(Math.round(cx * Z - side / 2), 0, pz.width - side); const sy = clamp(Math.round(cy * Z - side / 2), 0, pz.height - side);
        const zoom = await sharp(pz.data, { raw: { width: pz.width, height: pz.height, channels: 3 } }).extract({ left: sx, top: sy, width: side, height: side }).resize(D, D).png().toBuffer();
        const round = await sharp(zoom).composite([{ input: svg(D, D, `<circle cx="${r0}" cy="${r0}" r="${r0}" fill="#fff"/>`), blend: 'dest-in' }]).png().toBuffer();
        const rings = svg(D, D, `<circle cx="${r0}" cy="${r0}" r="${r0 - ring / 2}" fill="none" stroke="#ffffff" stroke-width="${ring}"/>`
          + `<circle cx="${r0}" cy="${r0}" r="${r0 - ring - 2 * u}" fill="none" stroke="${acc}" stroke-width="${Math.max(2, Math.round(3 * u))}"/>`);
        const shadow = await softShadow(sharp, svg(D, D, `<circle cx="${r0}" cy="${r0}" r="${r0}" fill="#000"/>`), Math.round(14 * u), 0.5);
        const edge = areaStats(lwide, { x: 0, y: seam - Math.round(40 * u), w: W, h: Math.round(40 * u) }).p50;
        const tone = edge > 150 ? mix(acc, '#070a13', 0.88) : edge < 90 ? mix(acc, '#f4f6fb', 0.92) : toneFor(acc, meanOf(lwide), seed + 2);
        const tb = await textBlock(sharp, ctx, lplan, { tone, bar: false });
        const tx = right ? m.x : m.x + D + gapX; const ty = seam + Math.round((lbandH - tb.h) / 2);
        const data = await rgbOf(sharp, sharp({ create: { width: W, height: H, channels: 3, background: tone } }).composite([
          { ...rawIn(lwide), left: 0, top: 0 }, ...tb.parts.map((q) => ({ ...q, left: tx + q.left, top: ty + q.top })),
          { input: shadow.data, left: lx - shadow.pad, top: ly - shadow.pad + Math.round(8 * u) }, { input: round, left: lx, top: ly }, { input: rings, left: lx, top: ly },
        ]));
        return { data, text: `${lum(tone) < 0.3 ? 'white' : 'dark'} ${lplan.size}px on a band, with a close-up lens on the ${right ? 'right' : 'left'}${soft ? ' (the close-up may look soft: the photo has few pixels there)' : ''}`, covers, contrast: tb.contrast };
      });
    }

    // Spotlight: the photo dimmed and quieter, except a soft bright oval around the subject; the headline sits in the dim part.
    const sp = await crop(sharp, photos[0], imps[0], W, H);
    const sb = Array.isArray(photos[0].subject) && photos[0].subject.length === 4 ? photos[0].subject.map((v) => v / 100) : null;
    if (sb) {
      const bx0 = (sb[0] - sp.win.x) / sp.win.w; const bx1 = (sb[2] - sp.win.x) / sp.win.w; // the subject box, in this crop
      const by0 = (sb[1] - sp.win.y) / sp.win.h; const by1 = (sb[3] - sp.win.y) / sp.win.h;
      const area = clamp(Math.min(bx1, 1) - Math.max(bx0, 0), 0, 1) * clamp(Math.min(by1, 1) - Math.max(by0, 0), 0, 1);
      const ex = Math.round(((bx0 + bx1) / 2) * W); const ey = Math.round(((by0 + by1) / 2) * H);
      const rx = Math.round(Math.max(H * 0.2, ((bx1 - bx0) / 2) * W * 1.25)); const ry = Math.round(Math.max(H * 0.2, ((by1 - by0) / 2) * H * 1.25));
      const mask = svg(W, H, `<defs><radialGradient id="g" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(${ex} ${ey}) scale(${rx} ${ry})">`
        + '<stop offset="0.68" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>'
        + `<rect width="${W}" height="${H}" fill="url(#g)"/>`);
      const raw = { raw: { width: W, height: H, channels: 3 } };
      const bright = await sharp(sp.data, raw).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
      const lit = await rgbOf(sharp, sharp(sp.data, raw).modulate({ brightness: 0.42, saturation: 0.55 }).composite([{ input: bright, left: 0, top: 0 }]));
      const canvas = { ...sp, data: lit };
      const spl = await planOverlay(ctx, canvas, { blocked: [{ x: ex - rx * 0.8, y: ey - ry * 0.8, w: rx * 1.6, h: ry * 1.6 }], force });
      if (spl) {
        add('spotlight', (area > 0.03 && area < 0.4 ? 0.93 : 0.5) - (spl.ok ? 0 : 0.3) - spl.cover * 0.8 - (sp.keptSubject < 0.8 ? 0.2 : 0), async () => {
          const r = await drawOverlay(sharp, ctx, canvas, spl);
          return { data: r.data, text: `${r.text} ${spl.plan.size}px in the dark around a spotlit subject`, covers: spl.cover, contrast: r.contrast };
        });
      }
    }

    // Big number: a number from the title, huge in the topic colour on a calm panel, the headline under it, the photo beside.
    const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20, hundred: 100, thousand: 1000 };
    const nm = title.match(/(?<![\p{L}\p{N}])(\d[\d,.]*%?|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|thousand)(?![\p{L}\p{N}])/iu);
    const bigNum = nm ? String(WORDS[nm[1].toLowerCase()] ?? nm[1]).replace(/[.,]$/, '') : null;
    if (bigNum && bigNum.length <= 5) {
      const npw = Math.round(W * 0.46); const nPhotoW = W - npw;
      const nside = await crop(sharp, photos[0], imps[0], nPhotoW, H);
      const nplan = await fitBox(ctx, npw - m.x - 56 * u, 3, 60, 38);
      add('number', 0.94 - (1 - nside.keptSubject) * 0.3, async () => {
        const panelLeft = nside.win.x + nside.win.w / 2 >= 0.5;
        const tone = toneFor(acc, meanOf(nside), seed + 3);
        const ink = inkFor(acc, tone, lum(tone) < 0.3 ? WHITE : INK);
        const tb = await textBlock(sharp, ctx, nplan, { tone, bar: false });
        const maxW = npw - m.x - 56 * u; const maxH = H - 2 * m.y - tb.h - 18 * u;
        let size = Math.round(320 * u); let num = null;
        for (let k = 0; k < 6; k++) {
          num = await sharp((await textImage(sharp, span(bigNum, { colour: ink, size, tracking: -0.04 }), FONT.bold, size)).data).trim().png().toBuffer({ resolveWithObject: true });
          if (num.info.width <= maxW && num.info.height <= maxH) break;
          size = Math.round(size * Math.min(maxW / num.info.width, maxH / num.info.height, 0.92));
        }
        const gap = Math.round(18 * u); const tx = panelLeft ? m.x : nPhotoW + Math.round(56 * u);
        const ty = Math.round((H - (num.info.height + gap + tb.h)) / 2);
        const data = await rgbOf(sharp, sharp({ create: { width: W, height: H, channels: 3, background: tone } }).composite([
          { ...rawIn(nside), left: panelLeft ? npw : 0, top: 0 }, { input: num.data, left: tx, top: ty },
          ...tb.parts.map((q) => ({ ...q, left: tx + q.left, top: ty + num.info.height + gap + q.top })),
        ]));
        return { data, text: `${lum(tone) < 0.3 ? 'white' : 'dark'} ${nplan.size}px under a big "${bigNum}" on a ${panelLeft ? 'left' : 'right'} panel`, covers: 0, contrast: tb.contrast };
      });
    }

    // Duotone poster: the photo printed in two inks (deep shadows, the topic colour in the light) and a serif headline,
    // placed like any text on a photo: where the picture has room, never on the subject.
    const gray = await sharp(sp.data, { raw: { width: W, height: H, channels: 3 } }).greyscale().normalise().toColourspace('b-w').raw().toBuffer();
    const inkD = rgb(mix(acc, '#05070f', 0.8)); const inkL = rgb(mix(acc, '#f6e6c6', 0.9)); // deep ink, warm paper
    const tones = Array.from({ length: 256 }, (_, v) => { const t = (v / 255) ** 2 * (3 - 2 * (v / 255)); return inkD.map((d, i) => Math.round(d + (inkL[i] - d) * t)); });
    const duoData = Buffer.alloc(W * H * 3);
    for (let i = 0, j = 0; i < W * H; i++, j += 3) { const c = tones[gray[i]]; duoData[j] = c[0]; duoData[j + 1] = c[1]; duoData[j + 2] = c[2]; }
    const dctx = { ...ctx, m1: await measurer(sharp, title, FONT.serif), font: FONT.serif };
    const dcanvas = { ...sp, data: duoData };
    const dpl = await planOverlay(dctx, dcanvas, { force });
    if (dpl) {
      add('duotone', (dpl.ok ? 0.9 : 0.45) - dpl.cover * 0.8, async () => {
        const r = await drawOverlay(sharp, dctx, dcanvas, dpl);
        return { data: r.data, text: `${r.text} ${dpl.plan.size}px serif on a duotone photo`, covers: dpl.cover, contrast: r.contrast };
      });
    }

    // Print on paper: the photo as an instant print, slightly tilted and taped onto grained paper, with a serif headline
    // beside it like a printed page. A physical scene instead of text on a photo; the whole print stays visible.
    {
      const pctx = { ...ctx, m1: await measurer(sharp, title, FONT.serif), font: FONT.serif };
      const bd = Math.round(16 * u); const bdB = Math.round(58 * u); const printH = Math.round(H * 0.8);
      const ph = printH - bd - bdB; const pw = Math.round(ph * 1.04); const printW = pw + 2 * bd; const gapX = Math.round(56 * u);
      const pplan = await fitBox(pctx, W - 2 * m.x - printW - gapX, 3, 76, 42);
      const pc = await crop(sharp, photos[0], imps[0], pw, ph);
      if (pplan) {
        add('print', 0.92 - (1 - pc.keptSubject) * 0.6, async () => {
          const left = seed % 2 === 0; const ang = (left ? -1 : 1) * (2 + (seed % 3) * 0.5); const rad = (ang * Math.PI) / 180;
          const paper = mix(acc, '#f6eee0', 0.975); const [pr, pg, pb] = rgb(paper);
          const base = Buffer.alloc(W * H * 3); let rnd = (seed * 2654435761 + 7) >>> 0; // fine paper grain, the same for the same seed
          for (let i = 0, j = 0; i < W * H; i++, j += 3) {
            rnd = (rnd * 1664525 + 1013904223) >>> 0; const n = (((rnd >>> 24) - 128) / 128) * 5;
            base[j] = clamp(Math.round(pr + n), 0, 255); base[j + 1] = clamp(Math.round(pg + n), 0, 255); base[j + 2] = clamp(Math.round(pb + n), 0, 255);
          }
          const card = await sharp({ create: { width: printW, height: printH, channels: 4, background: '#fbfaf6' } }).composite([{ ...rawIn(pc), left: bd, top: bd }]).png().toBuffer();
          const tilted = await sharp(card).rotate(ang, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer({ resolveWithObject: true });
          const shadow = await softShadow(sharp, tilted.data, Math.round(12 * u), 0.36);
          const cx = left ? m.x + printW / 2 : W - m.x - printW / 2; const cy = H / 2;
          const px = Math.round(cx - tilted.info.width / 2); const py = Math.round(cy - tilted.info.height / 2);
          const corner = (dx, dy) => [cx + dx * Math.cos(rad) - dy * Math.sin(rad), cy + dx * Math.sin(rad) + dy * Math.cos(rad)];
          const tw = Math.round(118 * u); const th = Math.round(34 * u);
          const strip = ([x, y], deg) => `<rect x="${x - tw / 2}" y="${y - th / 2}" width="${tw}" height="${th}" fill="#efe4c6" fill-opacity="0.78" transform="rotate(${deg + ang} ${x} ${y})"/>`;
          const tape = svg(W, H, strip(corner(-printW / 2 + 8 * u, -printH / 2 + 8 * u), -38) + strip(corner(printW / 2 - 8 * u, -printH / 2 + 8 * u), 38));
          const tb = await textBlock(sharp, pctx, pplan, { tone: paper, bar: true });
          const tx = left ? Math.round(m.x + printW + gapX) : m.x; const ty = Math.round((H - tb.h) / 2);
          const data = await rgbOf(sharp, sharp(base, { raw: { width: W, height: H, channels: 3 } }).composite([
            { input: shadow.data, left: px - shadow.pad, top: py - shadow.pad + Math.round(10 * u) }, { input: tilted.data, left: px, top: py },
            { input: tape, left: 0, top: 0 }, ...tb.parts.map((q) => ({ ...q, left: tx + q.left, top: ty + q.top })),
          ]));
          return { data, text: `dark ${pplan.size}px serif beside a taped print on paper (${left ? 'print left' : 'print right'})`, covers: 0, contrast: tb.contrast };
        });
      }
    }

    // Callout: the clean photo annotated like a field guide. A thin ring marks the key detail and a leader line runs from it
    // to a small solid card with the headline, in the corner farthest from the subject. Nothing but the ring touches it.
    {
      const det = Array.isArray(o.photos[0].detail) && o.photos[0].detail.length === 2 ? o.photos[0].detail.map((v) => clamp(v / 100, 0, 1)) : null;
      const fo = det ? { x: det[0], y: det[1] } : (imps[0].focus || { x: 0.5, y: 0.5 });
      const tx0 = ((fo.x - sp.win.x) / sp.win.w) * W; const ty0 = ((fo.y - sp.win.y) / sp.win.h) * H;
      const pad = Math.round(30 * u); const cmax = Math.round(W * 0.4);
      const cplan = await fitBox(ctx, cmax - 2 * pad, 3, 56, 34);
      if (cplan && tx0 > W * 0.08 && tx0 < W * 0.92 && ty0 > H * 0.1 && ty0 < H * 0.9) {
        const tone = mix(acc, '#070a13', 0.9);
        const tb = await textBlock(sharp, ctx, cplan, { tone, bar: false });
        const cw = Math.round(Math.min(cmax, Math.max(cplan.width, 240 * u) + 2 * pad)); const ch = Math.round(tb.h + 2 * pad);
        const right = tx0 < W / 2; const below = ty0 < H / 2; // the card goes to the far corner
        const cx = right ? W - m.x - cw : m.x; const cy = below ? H - m.y - ch : m.y;
        const covers = sp.subjectIn(cx / W, cy / H, cw / W, ch / H);
        add('callout', (det ? 0.93 : 0.78) - covers * 1.5 - (sp.keptSubject < 0.8 ? 0.2 : 0), async () => {
          const R = Math.round(clamp(H * 0.09, 44 * u, 80 * u));
          const ax = right ? cx : cx + cw; const ay = Math.round(cy + ch / 2); // where the line meets the card
          const ang = Math.atan2(ay - ty0, ax - tx0); const p0 = [tx0 + R * Math.cos(ang), ty0 + R * Math.sin(ang)];
          const sx = Math.sign(ax - p0[0]) || 1; const elbow = [p0[0] + sx * Math.abs(ay - p0[1]), ay];
          const pts = sx * (ax - elbow[0]) > 24 * u ? [p0, elbow, [ax, ay]] : [p0, [ax, ay]];
          const path = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${Math.round(x)} ${Math.round(y)}`).join(' ');
          const sw = Math.max(2, 2.5 * u);
          const lines = (c, w, op) => `<circle cx="${tx0}" cy="${ty0}" r="${R}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${op}"/>`
            + `<path d="${path}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${op}" stroke-linejoin="round"/>`;
          const marks = svg(W, H, lines('#000000', sw * 3, 0.28) + lines('#ffffff', sw, 1)
            + `<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="${Math.round(8 * u)}" fill="${tone}"/>`
            + `<circle cx="${ax}" cy="${ay}" r="${Math.round(6 * u)}" fill="${acc}" stroke="#ffffff" stroke-width="${sw}"/>`);
          const data = await rgbOf(sharp, sharp(sp.data, { raw: { width: W, height: H, channels: 3 } }).composite([
            { input: marks, left: 0, top: 0 }, ...tb.parts.map((q) => ({ ...q, left: cx + pad + q.left, top: cy + pad + q.top })),
          ]));
          return { data, text: `white ${cplan.size}px on a card, with a ring on the ${det ? 'chosen detail' : 'subject'} and a line to it`, covers, contrast: tb.contrast };
        });
      }
    }
  }

  if (title) {
    // The photo fills the frame with its subject to one side; the other side fades into a deep colour that holds the headline.
    const zoneW = 0.46; let fc = null;
    for (const zoom of [1, 1.12, 1.25]) {
      for (const textLeft of [true, false]) {
        const c = await crop(sharp, photos[0], imps[0], W, H, { aim: textLeft ? 0.7 : 0.3, zoom });
        const inZone = c.subjectIn(textLeft ? 0 : 1 - zoneW, 0, zoneW, 1);
        const okay = c.keptSubject >= 0.85 && inZone <= 0.06;
        const cost = inZone * 3 + (1 - c.keptSubject) + (zoom - 1) * 0.8 + (textLeft ? 0 : 0.02);
        if (okay && (!fc || cost < fc.cost)) fc = { c, textLeft, cost, extended: false };
      }
      if (fc) break;
    }
    if (!fc) {
      // No room beside the subject: the photo keeps 62% of the width, and a soft, darkened copy of it fills the rest.
      const pw = Math.round(W * 0.62); const side = await crop(sharp, photos[0], imps[0], pw, H);
      const textLeft = side.win.x + side.win.w / 2 >= 0.5;
      // A mirrored, blurred copy of the photo's own edge continues it (horizon and light line up at the seam).
      const rest = W - pw;
      const soft = await sharp(side.data, { raw: { width: pw, height: H, channels: 3 } }).blur(Math.max(1, 24 * u)).raw().toBuffer();
      const mirror = await sharp(soft, { raw: { width: pw, height: H, channels: 3 } }).flop()
        .extract({ left: textLeft ? pw - rest : 0, top: 0, width: rest, height: H }).raw().toBuffer();
      const back = await rgbOf(sharp, sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).composite([
        { input: soft, raw: { width: pw, height: H, channels: 3 }, left: textLeft ? rest : 0, top: 0 },
        { input: mirror, raw: { width: rest, height: H, channels: 3 }, left: textLeft ? 0 : pw, top: 0 }]));
      const fadeW = Math.round(W * 0.14);
      const mask = svg(pw, H, `<defs><linearGradient id="m" x1="${textLeft ? 0 : 1}" y1="0" x2="${textLeft ? 1 : 0}" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/>`
        + `<stop offset="${(fadeW / pw).toFixed(3)}" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient></defs><rect width="${pw}" height="${H}" fill="url(#m)"/>`);
      const sharpPart = await sharp(side.data, { raw: { width: pw, height: H, channels: 3 } }).ensureAlpha()
        .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer().catch(() => null);
      const merged = sharpPart
        ? await rgbOf(sharp, sharp(back, { raw: { width: W, height: H, channels: 3 } }).composite([{ input: sharpPart, left: textLeft ? W - pw : 0, top: 0 }]))
        : null;
      if (merged) fc = { c: { data: merged, width: W, height: H, keptSubject: side.keptSubject }, textLeft, cost: 0.4, extended: true };
    }
    if (fc) {
      const { c, textLeft } = fc;
      const fplan = await fitBox(ctx, W * 0.44 - m.x, 4, 100, 56);
      add('fade', (fc.extended ? 0.8 : 0.83) + 0.04 * c.keptSubject - fc.cost * 0.1, async () => {
        const deep = mix(acc, '#04060c', 0.9);
        const head = await drawHeadline(sharp, ctx.m1, fplan, FONT.bold, { colour: WHITE, accentInk: inkFor(acc, deep, WHITE), highlight: ctx.highlight, u });
        const lab = ctx.label ? await labelImage(sharp, ctx.label, Math.round(26 * u), WHITE, acc) : null;
        const blockH = (lab ? lab.info.height + Math.round(16 * u) : 0) + head.info.height;
        const blockW = Math.max(head.info.width, lab ? lab.info.width : 0);
        const x = textLeft ? m.x : W - m.x - blockW; const y = Math.round((H - blockH) / 2 + 8 * u);
        // Full colour behind the text, eased out across the middle of the picture.
        const edge = (x0) => (textLeft ? x0 : W - x0);
        const solid = (m.x + blockW + 40 * u) / W;
        const stops = [[0, 0.94], [solid, 0.9], [solid + 0.08, 0.74], [solid + 0.18, 0.44], [solid + 0.3, 0.15], [solid + 0.42, 0]]
          .map(([o, a]) => `<stop offset="${clamp(o, 0, 1).toFixed(3)}" stop-color="${deep}" stop-opacity="${a}"/>`).join('');
        const scrim = svg(W, H, `<defs><linearGradient id="f" gradientUnits="userSpaceOnUse" x1="${edge(0)}" y1="0" x2="${edge(W)}" y2="0">${stops}</linearGradient></defs><rect width="${W}" height="${H}" fill="url(#f)"/>`);
        const raw = { raw: { width: W, height: H, channels: 3 } };
        const under = await rgbOf(sharp, sharp(c.data, raw).composite([{ input: scrim, left: 0, top: 0 }]));
        const after = areaStats({ data: under, width: W, height: H }, { x, y, w: blockW, h: blockH });
        const parts = [{ input: scrim, left: 0, top: 0 }, { input: vignette(W, H, 0.18), left: 0, top: 0 }];
        // One left edge for label and headline, as in a magazine, on whichever side the text is.
        if (lab) parts.push({ input: lab.data, left: Math.round(x), top: y });
        parts.push({ input: head.data, left: Math.round(x), top: y + (lab ? lab.info.height + Math.round(16 * u) : 0) });
        const data = await rgbOf(sharp, sharp(c.data, raw).composite(parts));
        return { data, text: `white ${fplan.size}px, ${fplan.lines.length} lines, on a ${textLeft ? 'left' : 'right'} fade${fc.extended ? ' (photo extended)' : ''}`,
          covers: 0, contrast: Math.round(ratio(lumOf(after.p92, after.p92, after.p92), 1) * 10) / 10 };
      });
    }
  }

  if (n >= 2) {
    // Two or three photos side by side, the title on a band under them.
    const gut = Math.max(4, Math.round(6 * u));
    const make = (three) => async () => {
      const plan = title ? await bandPlan(84) : null;
      const bandH = plan ? bandFor(plan) : 0;
      const ph = H - bandH - (plan ? gut : 0);
      const tiles = [];
      if (three) {
        const bigW = Math.round(W * 0.58 - gut / 2); const smallW = W - bigW - gut; const smallH = Math.round((ph - gut) / 2);
        tiles.push({ c: await crop(sharp, photos[0], imps[0], bigW, ph), x: 0, y: 0 });
        tiles.push({ c: await crop(sharp, photos[1], imps[1], smallW, smallH), x: bigW + gut, y: 0 });
        tiles.push({ c: await crop(sharp, photos[2], imps[2], smallW, ph - smallH - gut), x: bigW + gut, y: smallH + gut });
      } else {
        const half = Math.round((W - gut) / 2);
        tiles.push({ c: await crop(sharp, photos[0], imps[0], half, ph), x: 0, y: 0 });
        tiles.push({ c: await crop(sharp, photos[1], imps[1], W - half - gut, ph), x: half + gut, y: 0 });
      }
      const tone = mix(acc, '#070a13', 0.88);
      const layers = tiles.map((t) => ({ ...rawIn(t.c), left: t.x, top: t.y }));
      let tb = null;
      if (plan) {
        tb = await textBlock(sharp, ctx, plan, { tone, bar: false });
        layers.push(...tb.parts.map((p) => ({ ...p, left: m.x + p.left, top: H - bandH + Math.round((bandH - tb.h) / 2) + p.top })));
      }
      const data = await rgbOf(sharp, sharp({ create: { width: W, height: H, channels: 3, background: tone } }).composite(layers));
      return { data, text: plan ? `white ${plan.size}px on a band under ${three ? 3 : 2} photos` : `${three ? 3 : 2} photos, no text`, covers: 0, contrast: tb?.contrast ?? null };
    };
    // The agent chose several photos to tell the story together: the combined layouts come first.
    add('duo', 1.04, make(false));
    if (n >= 3) add('trio', 1.08, make(true));

    // The second photo as a framed inset on the first.
    const full = await crop(sharp, photos[0], imps[0], W, H);
    const iw = Math.round(W * 0.3); const ih = Math.round((iw * 3) / 4); const b = Math.max(3, Math.round(5 * u)); const rr = Math.round(10 * u);
    const spots = [{ x: W - m.x - iw, y: m.y }, { x: m.x, y: m.y }, { x: W - m.x - iw, y: H - m.y - ih }, { x: m.x, y: H - m.y - ih }];
    const costOf = (q) => { let s = 0; for (let k = 0; k < 25; k++) s += full.at(clamp((q.x + ((k % 5) + 0.5) * (iw / 5)) / W, 0, 0.999), clamp((q.y + (Math.floor(k / 5) + 0.5) * (ih / 5)) / H, 0, 0.999)); return s / 25; };
    const spot = spots.slice(0, title ? 3 : 4).sort((p1, p2) => costOf(p1) - costOf(p2))[0];
    const ipl = title ? await planOverlay(ctx, full, { blocked: [{ x: spot.x - 24 * u, y: spot.y - 24 * u, w: iw + 48 * u, h: ih + 48 * u }], force }) : null;
    const insetScore = (title ? (ipl?.ok ? 0.88 - ipl.mean * 0.4 : 0.3 - (ipl?.cover || 0)) : 0.8) - costOf(spot) * 0.3;
    add('inset', insetScore, async () => {
      const inner = await crop(sharp, photos[1], imps[1], iw - 2 * b, ih - 2 * b);
      const framed = await sharp({ create: { width: iw, height: ih, channels: 4, background: '#ffffff' } }).composite([{ ...rawIn(inner), left: b, top: b }]).png().toBuffer();
      const rounded = await sharp(framed).composite([{ input: svg(iw, ih, `<rect width="${iw}" height="${ih}" rx="${rr}" fill="#fff"/>`), blend: 'dest-in' }]).png().toBuffer();
      const sh = svg(iw + 80, ih + 80, `<defs><filter id="f" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${16 * u}"/></filter></defs>`
        + `<rect x="40" y="${40 + 10 * u}" width="${iw}" height="${ih}" rx="${rr}" fill="#000" fill-opacity="0.45" filter="url(#f)"/>`);
      const base = await rgbOf(sharp, sharp(full.data, { raw: { width: W, height: H, channels: 3 } })
        .composite([{ input: sh, left: spot.x - 40, top: spot.y - 40 }, { input: rounded, left: spot.x, top: spot.y }]));
      if (!title) return { data: base, text: 'no text, inset photo', covers: 0, contrast: null };
      const pl = ipl;
      const r = await drawOverlay(sharp, ctx, { ...full, data: base }, pl);
      return { data: r.data, text: `${r.text} ${pl.plan.size}px with an inset photo`, covers: pl.cover, contrast: r.contrast };
    });
  }

  // The photo alone, graded: when the picture says it best without words.
  add('photo', title ? 0.3 : n >= 2 ? 0.7 : 1, async () => {
    const c = await crop(sharp, photos[0], imps[0], W, H);
    return { data: c.data, text: 'no text', covers: 0, contrast: null };
  });

  if (!candidates.length) {
    throw new Error(`The layout "${want}" needs ${want === 'trio' ? '3 photos' : want === 'duo' || want === 'inset' ? '2 photos' : want === 'number' ? 'a title with a number' : want === 'spotlight' ? 'a title and a subject box' : 'a title'}.`);
  }
  // Designs that score almost the same take turns from one article to the next, so covers don't all look alike.
  for (const cand of candidates) if (['panel', 'band', 'fade', 'overlay', 'lens', 'spotlight', 'number', 'duotone', 'print', 'callout'].includes(cand.layout)) cand.score += (hash(`${seed}|${cand.layout}`) % 1000) / 1000 * 0.1;
  candidates.sort((a, b) => b.score - a.score);
  const out = [];
  for (const cand of candidates.slice(0, clamp(o.options || 3, 1, 4))) {
    const r = await cand.make();
    const png = await sharp(r.data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    out.push({ data: png, layout: cand.layout, grade: gradeKind, text: r.text, covers_subject: Math.round((r.covers || 0) * 100), contrast: r.contrast, notes: [...notes] });
  }
  return out;
}

/** A numbered sheet of the options, to compare them side by side. */
export async function optionsSheet(sharp, images) {
  const tw = 560; const th = 315; const g = 12; const cols = images.length > 1 ? 2 : 1; const rows = Math.ceil(images.length / cols);
  const layers = [];
  for (let k = 0; k < images.length; k++) {
    const x = g + (k % cols) * (tw + g); const y = g + Math.floor(k / cols) * (th + g);
    layers.push({ input: await sharp(images[k]).resize(tw, th).png().toBuffer(), left: x, top: y });
    const num = await sharp({ text: { text: `<span foreground="#ffffff">${k + 1}</span>`, font: `${FONT.bold.name} 22`, fontfile: FONT.bold.file, dpi: 72, rgba: true } }).png().toBuffer({ resolveWithObject: true });
    layers.push({ input: svg(40, 40, '<circle cx="20" cy="20" r="19" fill="#111" stroke="#fff" stroke-width="2"/>'), left: x + 10, top: y + 10 });
    layers.push({ input: num.data, left: x + 30 - Math.round(num.info.width / 2), top: y + 30 - Math.round(num.info.height / 2) });
  }
  return sharp({ create: { width: g + cols * (tw + g), height: g + rows * (th + g), channels: 3, background: '#9aa0ad' } }).composite(layers).jpeg({ quality: 80 }).toBuffer();
}
