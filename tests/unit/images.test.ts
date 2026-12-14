import { describe, expect, it } from 'vitest';
import { sniffImageType } from '../../src/lib/images/sniff';
import { fitWithin, watermarkLayout } from '../../src/lib/images/layout';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);

describe('sniffImageType', () => {
  it('detects jpeg, png, webp', () => {
    expect(sniffImageType(JPEG)).toBe('image/jpeg');
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(WEBP)).toBe('image/webp');
  });
  it('rejects html, gif, riff-non-webp and tiny input', () => {
    expect(sniffImageType(new TextEncoder().encode('<html><script>'))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode('GIF89a....'))).toBeNull();
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20]))).toBeNull();
    expect(sniffImageType(new Uint8Array([0xff]))).toBeNull();
  });
});

describe('image layout', () => {
  it('fitWithin keeps aspect and never upscales', () => {
    expect(fitWithin(4800, 2400, 2400)).toEqual({ width: 2400, height: 1200 });
    expect(fitWithin(1000, 3000, 2400)).toEqual({ width: 800, height: 2400 });
    expect(fitWithin(800, 600, 2400)).toEqual({ width: 800, height: 600 });
  });
  it('watermark is 12% of width, min 60px, at 2.5% margin top-left', () => {
    expect(watermarkLayout(2000, 1000, 600, 150)).toEqual({ x: 50, y: 50, width: 240, height: 60 });
    expect(watermarkLayout(300, 450, 600, 150)).toEqual({ x: 8, y: 8, width: 60, height: 15 });
  });
});
