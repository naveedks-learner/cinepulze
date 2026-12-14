import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createMovie, getMovieById } from '../../src/lib/db/movies';
import { DELETE as delImages, PATCH as patchImages, POST as postImages } from '../../src/pages/api/admin/movies/[id]/images';
import { GET as getImg } from '../../src/pages/img/[...key]';
import { movieInput } from '../helpers/db';
import { callRoute } from '../helpers/route';

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

function form(movieFiles: { original: Uint8Array; watermarked: Uint8Array; name?: string; role?: string }[]) {
  const fd = new FormData();
  fd.append('meta', JSON.stringify(movieFiles.map((f, i) => ({ role: f.role ?? 'poster', alt: `alt ${i}`, sort: i, width: 1000, height: 1500 }))));
  movieFiles.forEach((f, i) => {
    fd.append(`original_${i}`, new File([f.original as BlobPart], f.name ?? `img${i}.webp`));
    fd.append(`watermarked_${i}`, new File([f.watermarked as BlobPart], f.name ?? `img${i}.webp`));
  });
  return fd;
}

async function r2Count(prefix: string): Promise<number> {
  return (await env.MEDIA.list({ prefix })).objects.length;
}

async function newMovie(title: string) {
  return createMovie(env.DB, movieInput({ title }), 'karan@example.com', 'manual');
}

const url = (id: string) => `https://cinepulze.example/api/admin/movies/${id}/images`;

describe('image upload api', () => {
  it('stores original + watermarked and creates a row', async () => {
    const m = await newMovie('Images Ok');
    const res = await callRoute(postImages, { url: url(m.id), method: 'POST', params: { id: m.id }, body: form([{ original: WEBP, watermarked: WEBP }]) });
    expect(res.status).toBe(201);
    const created = await res.json<{ id: string; role: string; keyWatermarked: string }[]>();
    expect(created).toHaveLength(1);
    expect(created[0]!.role).toBe('poster');
    expect(await r2Count(`movies/${m.id}/`)).toBe(2);
    expect((await getMovieById(env.DB, m.id))?.images).toHaveLength(1);
  });

  it('rejects oversize', async () => {
    const m = await newMovie('Images Big');
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(WEBP);
    const res = await callRoute(postImages, { url: url(m.id), method: 'POST', params: { id: m.id }, body: form([{ original: big, watermarked: WEBP, name: 'big.webp' }]) });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'big.webp: file too large (max 10 MB)' });
    expect(await r2Count(`movies/${m.id}/`)).toBe(0);
  });

  it('rejects spoofed type and writes nothing even if other files are fine', async () => {
    const m = await newMovie('Images Spoof');
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const res = await callRoute(postImages, {
      url: url(m.id), method: 'POST', params: { id: m.id },
      body: form([{ original: WEBP, watermarked: WEBP, name: 'good.webp' }, { original: html, watermarked: html, name: 'a.jpg' }]),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'a.jpg: not a JPEG, PNG or WebP image' });
    expect(await r2Count(`movies/${m.id}/`)).toBe(0);
  });

  it('rejects bad role and unknown movie', async () => {
    const m = await newMovie('Images Role');
    const bad = await callRoute(postImages, { url: url(m.id), method: 'POST', params: { id: m.id }, body: form([{ original: WEBP, watermarked: WEBP, role: 'thumbnail' }]) });
    expect(bad.status).toBe(422);
    const missing = await callRoute(postImages, { url: url('nope'), method: 'POST', params: { id: 'nope' }, body: form([{ original: WEBP, watermarked: WEBP }]) });
    expect(missing.status).toBe(404);
  });

  it('patch retags/reorders only this movie\'s images; delete removes row and objects', async () => {
    const m = await newMovie('Images Patch');
    const res = await callRoute(postImages, { url: url(m.id), method: 'POST', params: { id: m.id }, body: form([{ original: WEBP, watermarked: WEBP }, { original: WEBP, watermarked: WEBP, role: 'gallery' }]) });
    const [a, b] = await res.json<{ id: string }[]>();
    const patch = await callRoute(patchImages, {
      url: url(m.id), method: 'PATCH', params: { id: m.id }, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: a!.id, role: 'hero', alt: 'Hero alt', sort: 1 }, { id: b!.id, role: 'poster', alt: '', sort: 0 }]),
    });
    expect(patch.status).toBe(200);
    const imgs = (await getMovieById(env.DB, m.id))!.images;
    expect(imgs.map((i) => [i.id, i.role, i.sort])).toEqual([[b!.id, 'poster', 0], [a!.id, 'hero', 1]]);

    const other = await newMovie('Images Other');
    const cross = await callRoute(patchImages, {
      url: url(other.id), method: 'PATCH', params: { id: other.id }, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: a!.id, role: 'gallery', alt: '', sort: 0 }]),
    });
    expect(cross.status).toBe(404);

    const del = await callRoute(delImages, { url: `${url(m.id)}?imageId=${a!.id}`, method: 'DELETE', params: { id: m.id } });
    expect(del.status).toBe(204);
    expect(await r2Count(`movies/${m.id}/`)).toBe(2);
  });
});

describe('GET /img/*', () => {
  it('serves watermarked images only, with immutable caching', async () => {
    const m = await newMovie('Images Serve');
    const res = await callRoute(postImages, { url: url(m.id), method: 'POST', params: { id: m.id }, body: form([{ original: WEBP, watermarked: WEBP }]) });
    const [img] = await res.json<{ keyWatermarked: string; keyOriginal: string }[]>();
    const wm = await callRoute(getImg, { url: `https://cinepulze.example/img/${img!.keyWatermarked}`, params: { key: img!.keyWatermarked }, user: null });
    expect(wm.status).toBe(200);
    expect(wm.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(wm.headers.get('Content-Type')).toBe('image/webp');
    const orig = await callRoute(getImg, { url: `https://cinepulze.example/img/${img!.keyOriginal}`, params: { key: img!.keyOriginal }, user: null });
    expect(orig.status).toBe(404);
    const traversal = await callRoute(getImg, { url: 'https://cinepulze.example/img/x', params: { key: '../secrets' }, user: null });
    expect(traversal.status).toBe(404);
  });
});
