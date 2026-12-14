/** Scales (w, h) down to fit within maxDim on the longest side. Never upscales. */
export function fitWithin(w: number, h: number, maxDim: number): { width: number; height: number } {
  const scale = Math.min(1, maxDim / Math.max(w, h));
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

export const WATERMARK = { widthRatio: 0.12, minWidth: 60, marginRatio: 0.025, opacity: 0.9 } as const;

/** Where to draw the CinePulze logo: top-left, 12% of image width (min 60px), 2.5% margin. */
export function watermarkLayout(imgW: number, _imgH: number, logoW: number, logoH: number): { x: number; y: number; width: number; height: number } {
  const width = Math.max(WATERMARK.minWidth, Math.round(imgW * WATERMARK.widthRatio));
  const height = Math.round((width * logoH) / logoW);
  const margin = Math.round(imgW * WATERMARK.marginRatio);
  return { x: margin, y: margin, width, height };
}
