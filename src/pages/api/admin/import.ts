import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { MovieInputSchema } from '../../../lib/domain/schemas';
import { createMovie, findMovieForImport, getMovieById, toInput, updateMovie } from '../../../lib/db/movies';
import { mergeImport } from '../../../lib/excel/merge';
import { parseMovieWorkbook } from '../../../lib/excel/parse';
import { errorJson, issuesJson, json, requireUser } from '../../../lib/http/json';

const MAX_BYTES = 1024 * 1024;

/**
 * POST /api/admin/import?mode=preview|commit  (multipart: file, movieId?, createNew?)
 * preview: never writes. commit: creates or updates. If the title matches an existing movie and
 * neither movieId nor createNew=1 is given, commit returns 409 so the admin decides.
 */
export const POST: APIRoute = async ({ request, url, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;

  const mode = url.searchParams.get('mode');
  if (mode !== 'preview' && mode !== 'commit') return errorJson('mode must be preview or commit', 400);

  if (Number(request.headers.get('Content-Length') ?? '0') > MAX_BYTES * 2) return errorJson('File too large (max 1 MB)', 413);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorJson('Expected a multipart form upload', 400);
  }
  const file = form.get('file');
  if (!(file instanceof File)) return errorJson('No file uploaded', 400);
  if (file.size > MAX_BYTES) return errorJson('File too large (max 1 MB)', 413);
  if (!file.name.toLowerCase().endsWith('.xlsx')) return errorJson('Not a valid .xlsx file', 400);

  const result = parseMovieWorkbook(await file.arrayBuffer());
  if (!result.ok) {
    if (result.issues.length === 1 && result.issues[0]!.field === 'file') return errorJson('Not a valid .xlsx file', 400);
    return json({ ok: false, issues: result.issues }, 422);
  }

  const movieId = String(form.get('movieId') ?? '').trim();
  const createNew = form.get('createNew') === '1';
  let target = null;
  if (movieId) {
    target = await getMovieById(env.DB, movieId);
    if (!target) return errorJson('Movie not found', 404);
  } else if (!createNew && result.parsed.input.title) {
    target = await findMovieForImport(env.DB, result.parsed.input.title);
  }

  const { next, changes } = mergeImport(target ? toInput(target) : null, result.parsed);
  const valid = MovieInputSchema.safeParse(next);
  if (!valid.success) return json({ ok: false, issues: issuesJson(valid.error).map((i) => ({ sheet: 'Movie', field: i.path, message: i.message })) }, 422);

  const match = target ? { id: target.id, title: target.title, slug: target.slug } : null;
  if (mode === 'preview') return json({ ok: true, match, changes, next: valid.data });

  if (target && !movieId) return json({ error: 'A movie with this title already exists', match }, 409);
  if (target) {
    const m = await updateMovie(env.DB, target.id, valid.data, user.email, 'excel');
    return json({ id: m.id, slug: m.slug }, 200);
  }
  const m = await createMovie(env.DB, valid.data, user.email, 'excel');
  return json({ id: m.id, slug: m.slug }, 201);
};
