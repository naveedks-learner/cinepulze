import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { POST as importRoute } from '../../src/pages/api/admin/import';
import { DELETE as deleteRoute, GET as getRoute, PUT as putRoute } from '../../src/pages/api/admin/movies/[id]';
import { POST as statusRoute } from '../../src/pages/api/admin/movies/[id]/status';
import { getMovieById } from '../../src/lib/db/movies';
import { addImage, movieInput } from '../helpers/db';
import { callRoute, fileForm } from '../helpers/route';
import { makeWorkbook, validMovieSheets } from '../helpers/workbook';

const BASE = 'https://cinepulze.example/api/admin';

function sheetsWithTitle(title: string, mutate?: (rows: unknown[][]) => unknown[][]) {
  const s = validMovieSheets();
  s.Movie = s.Movie!.map((r) => (r[0] === 'Title *' ? ['Title *', title] : r));
  if (mutate) s.Movie = mutate(s.Movie);
  return s;
}

async function countMovies(): Promise<number> {
  return (await env.DB.prepare('SELECT COUNT(*) AS n FROM movies').first<{ n: number }>())!.n;
}

async function importFile(mode: 'preview' | 'commit', data: ArrayBuffer | Uint8Array, name = 'movie.xlsx', extra: Record<string, string> = {}) {
  return callRoute(importRoute, { url: `${BASE}/import?mode=${mode}`, method: 'POST', body: fileForm(name, data, extra) });
}

describe('POST /api/admin/import', () => {
  it('preview writes nothing and returns the parsed movie', async () => {
    const before = await countMovies();
    const res = await importFile('preview', makeWorkbook(sheetsWithTitle('Preview Only')));
    expect(res.status).toBe(200);
    const body = await res.json<{ ok: boolean; next: { title: string }; match: unknown; changes: unknown[] }>();
    expect(body.ok).toBe(true);
    expect(body.next.title).toBe('Preview Only');
    expect(body.match).toBeNull();
    expect(body.changes.length).toBeGreaterThan(0);
    expect(await countMovies()).toBe(before);
  });

  it('commit creates a draft movie', async () => {
    const res = await importFile('commit', makeWorkbook(sheetsWithTitle('Committed Movie')));
    expect(res.status).toBe(201);
    const { id, slug } = await res.json<{ id: string; slug: string }>();
    expect(slug).toBe('committed-movie');
    const m = await getMovieById(env.DB, id);
    expect(m?.status).toBe('draft');
    expect(m?.languages).toEqual(['Kannada', 'Hindi']);
  });

  it('invalid workbook returns issues and writes nothing', async () => {
    const before = await countMovies();
    const s = sheetsWithTitle('Bad Video');
    s.Videos = [['Type', 'Label', 'YouTube link'], ['trailer', 'x', 'https://vimeo.com/1']];
    const res = await importFile('commit', makeWorkbook(s));
    expect(res.status).toBe(422);
    const body = await res.json<{ ok: boolean; issues: { sheet: string; row: number }[] }>();
    expect(body.ok).toBe(false);
    expect(body.issues[0]).toMatchObject({ sheet: 'Videos', row: 2 });
    expect(await countMovies()).toBe(before);
  });

  it('rejects files over 1 MB', async () => {
    const res = await importFile('preview', new Uint8Array(1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'File too large (max 1 MB)' });
  });

  it('rejects a PNG renamed to .xlsx', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const res = await importFile('preview', png);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Not a valid .xlsx file' });
  });

  it('rejects wrong extension and missing file', async () => {
    const res = await importFile('preview', makeWorkbook(sheetsWithTitle('X')), 'movie.csv');
    expect(res.status).toBe(400);
    const res2 = await callRoute(importRoute, { url: `${BASE}/import?mode=preview`, method: 'POST', body: new FormData() });
    expect(res2.status).toBe(400);
  });

  it('rejects unknown mode', async () => {
    const res = await importFile('preview', makeWorkbook(sheetsWithTitle('X')));
    expect(res.status).toBe(200);
    const bad = await callRoute(importRoute, { url: `${BASE}/import?mode=yolo`, method: 'POST', body: fileForm('m.xlsx', makeWorkbook(sheetsWithTitle('X'))) });
    expect(bad.status).toBe(400);
  });

  it('commit against a matching title without a decision returns 409', async () => {
    await importFile('commit', makeWorkbook(sheetsWithTitle('Dup Title')));
    const res = await importFile('commit', makeWorkbook(sheetsWithTitle('dup title')));
    expect(res.status).toBe(409);
    const body = await res.json<{ match: { id: string } }>();
    expect(body.match.id).toBeTruthy();
    const forced = await importFile('commit', makeWorkbook(sheetsWithTitle('Dup Title')), 'movie.xlsx', { createNew: '1' });
    expect(forced.status).toBe(201);
  });

  it('re-import keeps a manually set director when the cell is blank', async () => {
    const created = await importFile('commit', makeWorkbook(sheetsWithTitle('Keep Director')));
    const { id } = await created.json<{ id: string }>();
    const m = (await getMovieById(env.DB, id))!;
    const put = await callRoute(putRoute, {
      url: `${BASE}/movies/${id}`, method: 'PUT', params: { id },
      body: JSON.stringify({ ...movieInput({ title: 'Keep Director', languages: m.languages }), director: 'Manual Director' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(put.status).toBe(200);

    const blankDirector = makeWorkbook(sheetsWithTitle('Keep Director', (rows) => rows.map((r) => (r[0] === 'Director' ? ['Director', ''] : r))));
    const preview = await importFile('preview', blankDirector, 'movie.xlsx', { movieId: id });
    const pbody = await preview.json<{ changes: { field: string }[]; match: { id: string } }>();
    expect(pbody.match.id).toBe(id);
    expect(pbody.changes.map((c) => c.field)).not.toContain('director');

    const commit = await importFile('commit', blankDirector, 'movie.xlsx', { movieId: id });
    expect(commit.status).toBe(200);
    expect((await getMovieById(env.DB, id))?.director).toBe('Manual Director');
  });

  it('commit with an unknown movieId returns 404', async () => {
    const res = await importFile('commit', makeWorkbook(sheetsWithTitle('Ghost')), 'movie.xlsx', { movieId: 'nope' });
    expect(res.status).toBe(404);
  });
});

describe('movie edit routes', () => {
  async function newMovie(title: string): Promise<string> {
    const res = await importFile('commit', makeWorkbook(sheetsWithTitle(title)));
    return (await res.json<{ id: string }>()).id;
  }

  it('GET returns the movie; 404 for unknown', async () => {
    const id = await newMovie('Get Me');
    const res = await callRoute(getRoute, { url: `${BASE}/movies/${id}`, params: { id } });
    expect(res.status).toBe(200);
    expect((await res.json<{ title: string }>()).title).toBe('Get Me');
    expect((await callRoute(getRoute, { url: `${BASE}/movies/x`, params: { id: 'x' } })).status).toBe(404);
  });

  it('PUT validates input', async () => {
    const id = await newMovie('Validate Me');
    const res = await callRoute(putRoute, {
      url: `${BASE}/movies/${id}`, method: 'PUT', params: { id },
      body: JSON.stringify({ ...movieInput(), title: '' }), headers: { 'Content-Type': 'application/json' },
    });
    expect(res.status).toBe(422);
    const body = await res.json<{ issues: { path: string }[] }>();
    expect(body.issues.map((i) => i.path)).toContain('title');
  });

  it('PUT rejects malformed JSON', async () => {
    const id = await newMovie('Bad Json');
    const res = await callRoute(putRoute, { url: `${BASE}/movies/${id}`, method: 'PUT', params: { id }, body: '{nope', headers: { 'Content-Type': 'application/json' } });
    expect(res.status).toBe(400);
  });

  it('status: publish without poster is 409 with message; with poster is 200', async () => {
    const id = await newMovie('Publish Me');
    const post = (status: string) => callRoute(statusRoute, {
      url: `${BASE}/movies/${id}/status`, method: 'POST', params: { id },
      body: JSON.stringify({ status }), headers: { 'Content-Type': 'application/json' },
    });
    const r1 = await post('published');
    expect(r1.status).toBe(409);
    expect(await r1.json()).toEqual({ error: 'A poster image is required' });
    await addImage(id, 'poster');
    expect((await post('published')).status).toBe(200);
    expect((await post('bogus')).status).toBe(422);
  });

  it('DELETE soft-deletes', async () => {
    const id = await newMovie('Delete Me');
    const res = await callRoute(deleteRoute, { url: `${BASE}/movies/${id}`, method: 'DELETE', params: { id } });
    expect(res.status).toBe(204);
    expect(await getMovieById(env.DB, id)).toBeNull();
  });

  it('routes refuse when no user is on locals (defence in depth)', async () => {
    const res = await callRoute(getRoute, { url: `${BASE}/movies/x`, params: { id: 'x' }, user: null });
    expect(res.status).toBe(403);
  });
});
