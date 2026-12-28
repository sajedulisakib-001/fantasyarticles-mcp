// Built-in image editing with sharp: works on any system without a screen or Python. sharp is an optional
// dependency: if it can't load on this computer, everything else still works and the tools say so.
import { designCover, gradeOnly } from './coverDesign.mjs';

const RATIOS = { '16:9': 16 / 9, '4:3': 4 / 3, '3:2': 3 / 2, '1:1': 1 };
let loading;

/** The sharp module, or null when it isn't available on this computer. */
export function loadSharp() {
  // Pango's own font engines on macOS and Windows ignore font files given by path; fontconfig reads them on every system.
  process.env.PANGOCAIRO_BACKEND ??= 'fc';
  loading ??= import('sharp').then((m) => m.default, () => null);
  return loading;
}

const need = async () => {
  const sharp = await loadSharp();
  if (!sharp) throw new Error('The built-in image editor is not available on this computer (run npm install in the MCP folder). Upload the image unedited, or use another image tool the user chose.');
  return sharp;
};

/** A small JPG to look at, or null without sharp. */
export async function previewOf(input) {
  const sharp = await loadSharp();
  if (!sharp) return null;
  const img = sharp(input).rotate();
  const { width, height } = await sharp(input).metadata();
  return { width, height, data: await img.resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 75 }).toBuffer() };
}

/**
 * @param {Buffer|string} input
 * @param {{ratio?: string, width?: number, focus?: 'auto'|'centre'|'top'|'bottom', brightness?: number, contrast?: number, saturation?: number,
 *   sharpen?: boolean, grade?: string, title?: string, label?: string, format?: 'jpg'|'webp'}} o
 * @returns {Promise<{data: Buffer, width: number, height: number, changes: string[]}>}
 */
export async function editImage(input, o = {}) {
  const sharp = await need();
  // Apply the camera rotation first, so width and height are what people see.
  const base = await sharp(input).rotate().toBuffer({ resolveWithObject: true });
  const changes = [];
  let width = Math.min(o.width || 1200, base.info.width);
  let height = Math.round((width * base.info.height) / base.info.width);
  let img = sharp(base.data);
  if (o.ratio && RATIOS[o.ratio]) {
    const r = RATIOS[o.ratio];
    width = Math.min(width, Math.floor(base.info.height * r));
    height = Math.round(width / r);
    const position = { centre: 'centre', top: 'top', bottom: 'bottom' }[o.focus] || sharp.strategy.attention;
    img = img.resize({ width, height, fit: 'cover', position });
    changes.push('cropped');
  } else {
    img = img.resize({ width, height });
    if (width !== base.info.width) changes.push('resized');
  }
  if ((o.brightness ?? 1) !== 1 || (o.saturation ?? 1) !== 1) {
    img = img.modulate({ brightness: o.brightness ?? 1, saturation: o.saturation ?? 1 });
    changes.push('colours adjusted');
  }
  if ((o.contrast ?? 1) !== 1) {
    img = img.linear(o.contrast, 128 * (1 - o.contrast));
    changes.push('contrast adjusted');
  }
  if (o.sharpen) { img = img.sharpen(); changes.push('sharpened'); }
  if (o.grade && o.grade !== 'none') {
    img = sharp(await gradeOnly(sharp, await img.png().toBuffer(), o.grade));
    changes.push(`colour graded (${o.grade})`);
  }
  if (o.title) {
    // The same designer as design_featured_image, asked for its single best layout.
    const flat = await img.png().toBuffer({ resolveWithObject: true });
    const [best] = await designCover(sharp, { photos: [{ input: flat.data }], width: flat.info.width, height: flat.info.height, title: o.title, label: o.label, options: 1, grade: 'none' });
    img = sharp(best.data);
    changes.push(`title added (${best.layout}: ${best.text})`);
  }
  img = img.flatten({ background: '#fff' });
  const out = await (o.format === 'webp' ? img.webp({ quality: 85 }) : img.jpeg({ quality: 86, mozjpeg: true })).toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height, changes };
}
