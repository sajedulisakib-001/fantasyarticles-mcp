// Built-in image editing with sharp: works on any system without a screen or Python. sharp is an optional
// dependency: if it can't load on this computer, everything else still works and the tools say so.
const RATIOS = { '16:9': 16 / 9, '4:3': 4 / 3, '3:2': 3 / 2, '1:1': 1 };
let loading;

/** The sharp module, or null when it isn't available on this computer. */
export function loadSharp() {
  loading ??= import('sharp').then((m) => m.default, () => null);
  return loading;
}

const need = async () => {
  const sharp = await loadSharp();
  if (!sharp) throw new Error('The built-in image editor is not available on this computer (run npm install in the MCP folder). Upload the image unedited, or use another image tool the user chose.');
  return sharp;
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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
 *   sharpen?: boolean, title?: string, title_position?: 'bottom'|'top', format?: 'jpg'|'webp'}} o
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
  if (o.title) {
    const pad = Math.round(width * 0.05);
    const boxH = Math.round(height * 0.26);
    const text = await sharp({ text: { text: `<span foreground="white"><b>${esc(o.title)}</b></span>`, font: 'sans', width: width - 2 * pad, height: boxH, rgba: true, wrap: 'word' } })
      .png().toBuffer({ resolveWithObject: true });
    const bandH = Math.min(height, text.info.height + pad * 3);
    const top = o.title_position === 'top';
    const band = Buffer.from(`<svg width="${width}" height="${bandH}"><defs><linearGradient id="g" x1="0" y1="${top ? 1 : 0}" x2="0" y2="${top ? 0 : 1}">`
      + '<stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.45" stop-color="#000" stop-opacity="0.6"/><stop offset="1" stop-color="#000" stop-opacity="0.82"/></linearGradient></defs>'
      + `<rect width="${width}" height="${bandH}" fill="url(#g)"/></svg>`);
    img = img.composite([{ input: band, left: 0, top: top ? 0 : height - bandH },
      { input: text.data, left: pad, top: top ? pad : height - text.info.height - pad }]);
    changes.push('title added');
  }
  img = img.flatten({ background: '#fff' });
  const out = await (o.format === 'webp' ? img.webp({ quality: 85 }) : img.jpeg({ quality: 86, mozjpeg: true })).toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height, changes };
}
