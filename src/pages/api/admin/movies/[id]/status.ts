import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { NotFoundError, PublishError, setStatus } from '../../../../../lib/db/movies';
import { errorJson, issuesJson, json, readJson, requireUser } from '../../../../../lib/http/json';

const Body = z.object({ status: z.enum(['draft', 'published', 'unpublished']) });

export const POST: APIRoute = async ({ params, request, locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const body = await readJson(request);
  if (!body.ok) return body.res;
  const parsed = Body.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Validation failed', issues: issuesJson(parsed.error) }, 422);
  try {
    const m = await setStatus(env.DB, params.id ?? '', parsed.data.status, user.email);
    return json({ id: m.id, status: m.status });
  } catch (e) {
    if (e instanceof PublishError) return errorJson(e.message, 409);
    if (e instanceof NotFoundError) return errorJson(e.message, 404);
    throw e;
  }
};
