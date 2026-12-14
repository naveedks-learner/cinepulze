import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { writeAudit } from '../../../lib/db/audit';
import { json, requireUser } from '../../../lib/http/json';
import { rebuildSearchIndex } from '../../../lib/search';

/** Rebuilds the search index from the movies table (run after restoring a backup). */
export const POST: APIRoute = async ({ locals }) => {
  const user = requireUser(locals);
  if (user instanceof Response) return user;
  const indexed = await rebuildSearchIndex(env.DB);
  await writeAudit(env.DB, { actor: user.email, action: 'reindex', entity: 'search', entityId: '-', summary: `Rebuilt search index (${indexed} movies)` });
  return json({ indexed });
};
