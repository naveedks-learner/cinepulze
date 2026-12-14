import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { createPlacement, deletePlacement, listPlacementsForMovie, PlacementError } from '../../../lib/db/placements';
import { errorJson, issuesJson, json, readJson, requireUser } from '../../../lib/http/json';

const Body = z.object({
  movieId: z.string().min(1).max(64),
  type: z.enum(['promoted', 'featured_hero']),
  startAt: z.iso.datetime({ offset: true }),
  endAt: z.iso.datetime({ offset: true }),
  notes: z.string().max(500).optional(),
});

export const GET: APIRoute = async ({ url, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const movieId = url.searchParams.get('movieId');
  if (!movieId) return errorJson('movieId is required', 400);
  return json(await listPlacementsForMovie(env.DB, movieId));
};

export const POST: APIRoute = async ({ request, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const body = await readJson(request);
  if (!body.ok) return body.res;
  const parsed = Body.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Validation failed', issues: issuesJson(parsed.error) }, 422);
  try {
    return json(await createPlacement(env.DB, parsed.data, user.email), 201);
  } catch (e) {
    if (e instanceof PlacementError) return errorJson(e.message, e.message === 'Movie not found' ? 404 : 409);
    throw e;
  }
};

export const DELETE: APIRoute = async ({ url, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const id = url.searchParams.get('id');
  if (!id) return errorJson('id is required', 400);
  return (await deletePlacement(env.DB, id, user.email)) ? new Response(null, { status: 204 }) : errorJson('Placement not found', 404);
};
