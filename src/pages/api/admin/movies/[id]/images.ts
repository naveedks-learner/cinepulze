import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { auditStatement } from '../../../../../lib/db/audit';
import { getMovieById } from '../../../../../lib/db/movies';
import { EXT, sniffImageType, type ImageMime } from '../../../../../lib/images/sniff';
import { errorJson, issuesJson, json, readJson, requireUser } from '../../../../../lib/http/json';

const MAX_FILE = 10 * 1024 * 1024;
const MAX_PER_REQUEST = 10;
const MAX_REQUEST = 95 * 1024 * 1024; // under the Workers request body limit

const Role = z.enum(['hero', 'banner', 'poster', 'gallery']);
const Meta = z.array(z.object({
  role: Role,
  alt: z.string().trim().max(300).default(''),
  sort: z.number().int().min(0).max(10_000),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
})).min(1).max(MAX_PER_REQUEST);

const Patch = z.array(z.object({ id: z.string().min(1).max(64), role: Role, alt: z.string().trim().max(300), sort: z.number().int().min(0).max(10_000) })).min(1).max(500);

type Prepared = { bytes: Uint8Array; type: ImageMime };

async function prepare(file: FormDataEntryValue | null, label: string): Promise<Prepared | Response> {
  if (!(file instanceof File)) return errorJson(`${label}: file missing`, 400);
  if (file.size > MAX_FILE) return errorJson(`${file.name}: file too large (max 10 MB)`, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) return errorJson(`${file.name}: not a JPEG, PNG or WebP image`, 400);
  return { bytes, type };
}

/** POST multipart: meta (JSON array) + original_i / watermarked_i files. All files are validated before anything is stored. */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  if (Number(request.headers.get('Content-Length') ?? '0') > MAX_REQUEST) return errorJson('Upload too large — send fewer images at once', 413);
  const movie = await getMovieById(env.DB, params.id ?? '');
  if (!movie) return errorJson('Movie not found', 404);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorJson('Expected a multipart form upload', 400);
  }
  let rawMeta: unknown;
  try {
    rawMeta = JSON.parse(String(form.get('meta') ?? ''));
  } catch {
    return errorJson('meta must be JSON', 400);
  }
  const meta = Meta.safeParse(rawMeta);
  if (!meta.success) return json({ error: 'Validation failed', issues: issuesJson(meta.error) }, 422);

  const files: { original: Prepared; watermarked: Prepared }[] = [];
  for (let i = 0; i < meta.data.length; i++) {
    const original = await prepare(form.get(`original_${i}`), `image ${i + 1}`);
    if (original instanceof Response) return original;
    const watermarked = await prepare(form.get(`watermarked_${i}`), `image ${i + 1}`);
    if (watermarked instanceof Response) return watermarked;
    files.push({ original, watermarked });
  }

  const now = new Date().toISOString();
  const created = meta.data.map((m, i) => {
    const id = crypto.randomUUID();
    const f = files[i]!;
    return {
      id, movieId: movie.id, role: m.role, altText: m.alt, sort: m.sort, width: m.width, height: m.height,
      keyOriginal: `movies/${movie.id}/${id}-orig.${EXT[f.original.type]}`,
      keyWatermarked: `movies/${movie.id}/${id}-wm.${EXT[f.watermarked.type]}`,
      files: f,
    };
  });

  const written: string[] = [];
  try {
    for (const c of created) {
      await env.MEDIA.put(c.keyOriginal, c.files.original.bytes, { httpMetadata: { contentType: c.files.original.type } });
      written.push(c.keyOriginal);
      await env.MEDIA.put(c.keyWatermarked, c.files.watermarked.bytes, { httpMetadata: { contentType: c.files.watermarked.type } });
      written.push(c.keyWatermarked);
    }
    await env.DB.batch([
      ...created.map((c) =>
        env.DB.prepare('INSERT INTO images (id, movie_id, role, key_original, key_watermarked, width, height, alt_text, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
          .bind(c.id, c.movieId, c.role, c.keyOriginal, c.keyWatermarked, c.width, c.height, c.altText, c.sort, now),
      ),
      auditStatement(env.DB, { actor: user.email, action: 'images.upload', entity: 'movie', entityId: movie.id, summary: `Uploaded ${created.length} image(s)` }),
    ]);
  } catch (e) {
    if (written.length) await env.MEDIA.delete(written);
    throw e;
  }
  return json(created.map(({ files: _f, ...rest }) => rest), 201);
};

/** PATCH JSON [{id, role, alt, sort}] — retag / reorder this movie's images. */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const movieId = params.id ?? '';
  const body = await readJson(request);
  if (!body.ok) return body.res;
  const parsed = Patch.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Validation failed', issues: issuesJson(parsed.error) }, 422);

  const ids = parsed.data.map((p) => p.id);
  const { results } = await env.DB.prepare(`SELECT id FROM images WHERE movie_id = ? AND id IN (${ids.map(() => '?').join(',')})`).bind(movieId, ...ids).all<{ id: string }>();
  if (results.length !== new Set(ids).size) return errorJson('Image not found for this movie', 404);

  await env.DB.batch([
    ...parsed.data.map((p) => env.DB.prepare('UPDATE images SET role = ?, alt_text = ?, sort = ? WHERE id = ? AND movie_id = ?').bind(p.role, p.alt, p.sort, p.id, movieId)),
    auditStatement(env.DB, { actor: user.email, action: 'images.update', entity: 'movie', entityId: movieId, summary: `Retagged/reordered ${ids.length} image(s)` }),
  ]);
  return json({ ok: true });
};

/** DELETE ?imageId= — removes the row and both stored files. */
export const DELETE: APIRoute = async ({ params, url, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const movieId = params.id ?? '';
  const imageId = url.searchParams.get('imageId') ?? '';
  const row = await env.DB.prepare('SELECT key_original, key_watermarked FROM images WHERE id = ? AND movie_id = ?').bind(imageId, movieId)
    .first<{ key_original: string; key_watermarked: string }>();
  if (!row) return errorJson('Image not found for this movie', 404);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM images WHERE id = ?').bind(imageId),
    auditStatement(env.DB, { actor: user.email, action: 'images.delete', entity: 'movie', entityId: movieId, summary: `Deleted image ${imageId}` }),
  ]);
  await env.MEDIA.delete([row.key_original, row.key_watermarked]);
  return new Response(null, { status: 204 });
};
