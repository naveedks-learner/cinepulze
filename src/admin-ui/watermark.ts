import { fitWithin, WATERMARK, watermarkLayout } from '../lib/images/layout';

export type WatermarkResult = { original: Blob; watermarked: Blob; width: number; height: number };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/webp', quality),
  );
}

let logoPromise: Promise<HTMLImageElement> | null = null;
export function loadLogo(src = '/logo-mark.png'): Promise<HTMLImageElement> {
  logoPromise ??= loadImage(src);
  return logoPromise;
}

/**
 * Browser-only. Resizes to maxDim, re-encodes as WebP, and returns a clean original plus a copy
 * with the CinePulze logo in the top-left corner.
 */
export async function applyWatermark(file: File, logo: HTMLImageElement, opts: { maxDim?: number; quality?: number } = {}): Promise<WatermarkResult> {
  const { maxDim = 2400, quality = 0.85 } = opts;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, maxDim);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.drawImage(img, 0, 0, width, height);
    const original = await toBlob(canvas, quality);
    const pos = watermarkLayout(width, height, logo.naturalWidth, logo.naturalHeight);
    ctx.globalAlpha = WATERMARK.opacity;
    ctx.drawImage(logo, pos.x, pos.y, pos.width, pos.height);
    ctx.globalAlpha = 1;
    const watermarked = await toBlob(canvas, quality);
    return { original, watermarked, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
