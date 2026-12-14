// Builds transparent-background logo PNGs from the black-background source JPG.
// Usage: node scripts/make-logo.mjs   (outputs committed to public/)
import sharp from 'sharp';

const SRC = 'docs/reference/cinepulze-logo.jpg';

async function keyOutBlack(input) {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b);
    // Treat near-black as fully transparent; ramp alpha up to full by brightness 96.
    const a = max < 24 ? 0 : Math.min(255, Math.round(((max - 24) / 72) * 255));
    // Un-premultiply against black so edges keep their colour instead of going dark.
    const k = a > 0 ? 255 / Math.max(a, max) : 0;
    out[j] = Math.min(255, Math.round(r * k));
    out[j + 1] = Math.min(255, Math.round(g * k));
    out[j + 2] = Math.min(255, Math.round(b * k));
    out[j + 3] = a;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

const keyed = await keyOutBlack(SRC);
const trimmed = await sharp(keyed).trim({ threshold: 1 }).png().toBuffer();
await sharp(trimmed).resize({ width: 600, withoutEnlargement: true }).png({ compressionLevel: 9 }).toFile('public/logo.png');
await sharp(trimmed).resize({ width: 480, withoutEnlargement: true }).png({ compressionLevel: 9 }).toFile('public/logo-mark.png');
await sharp(trimmed).extract({ left: 0, top: 0, width: Math.round((await sharp(trimmed).metadata()).height * 1.05), height: (await sharp(trimmed).metadata()).height })
  .resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toFile('public/favicon.png');
console.log('Wrote public/logo.png, public/logo-mark.png, public/favicon.png');
