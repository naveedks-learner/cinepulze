import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createMovie, setStatus } from '../../src/lib/db/movies';
import { searchMovies } from '../../src/lib/search';
import { POST } from '../../src/pages/api/admin/reindex';
import { addImage, movieInput } from '../helpers/db';
import { callRoute } from '../helpers/route';

describe('POST /api/admin/reindex', () => {
  it('requires a user', async () => {
    const res = await callRoute(POST, { url: 'https://cinepulze.example/api/admin/reindex', method: 'POST', user: null });
    expect(res.status).toBe(403);
  });

  it('rebuilds the search index and reports the count', async () => {
    const m = await createMovie(env.DB, movieInput({ title: 'Reindex Probe' }), 'karan@example.com', 'manual');
    await addImage(m.id);
    await setStatus(env.DB, m.id, 'published', 'karan@example.com');
    await env.DB.batch([env.DB.prepare('DELETE FROM movies_fts'), env.DB.prepare('DELETE FROM titles_trgm')]);
    expect((await searchMovies(env.DB, 'reindex probe')).map((x) => x.id)).toEqual([]);

    const res = await callRoute(POST, { url: 'https://cinepulze.example/api/admin/reindex', method: 'POST' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { indexed: number }).indexed).toBeGreaterThanOrEqual(1);
    expect((await searchMovies(env.DB, 'reindex probe')).map((x) => x.id)).toContain(m.id);
  });
});
