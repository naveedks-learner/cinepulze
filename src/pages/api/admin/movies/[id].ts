import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { MovieInputSchema } from '../../../../lib/domain/schemas';
import { getMovieById, NotFoundError, softDelete, updateMovie } from '../../../../lib/db/movies';
import { errorJson, issuesJson, json, readJson, requireUser } from '../../../../lib/http/json';

export const GET: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const m = await getMovieById(env.DB, params.id ?? '');
  return m ? json(m) : errorJson('Movie not found', 404);
};

export const PUT: APIRoute = async ({ params, request, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const body = await readJson(request);
  if (!body.ok) return body.res;
  const parsed = MovieInputSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Validation failed', issues: issuesJson(parsed.error) }, 422);
  try {
    return json(await updateMovie(env.DB, params.id ?? '', parsed.data, user.email, 'manual'));
  } catch (e) {
    if (e instanceof NotFoundError) return errorJson(e.message, 404);
    throw e;
  }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  try {
    await softDelete(env.DB, params.id ?? '', user.email);
    return new Response(null, { status: 204 });
  } catch (e) {
    if (e instanceof NotFoundError) return errorJson(e.message, 404);
    throw e;
  }
};
