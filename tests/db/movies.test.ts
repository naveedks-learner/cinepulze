import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import {
  createMovie, findMovieForImport, getMovieById, getMovieBySlug, listMoviesAdmin, listPublished,
  PublishError, setStatus, softDelete, updateMovie,
} from '../../src/lib/db/movies';
import { addImage, movieInput } from '../helpers/db';

const ACTOR = 'karan@example.com';

describe('movies repository', () => {
  it('creates with unique slugs', async () => {
    const a = await createMovie(env.DB, movieInput({ title: 'Slug Test' }), ACTOR, 'manual');
    const b = await createMovie(env.DB, movieInput({ title: 'Slug Test' }), ACTOR, 'manual');
    const c = await createMovie(env.DB, movieInput({ title: 'Slug Test' }), ACTOR, 'manual');
    expect([a.slug, b.slug, c.slug]).toEqual(['slug-test', 'slug-test-2', 'slug-test-3']);
    expect(a.status).toBe('draft');
  });

  it('round-trips all fields and child rows', async () => {
    const input = movieInput({
      title: 'Round Trip', alternateTitles: ['RT'], releaseDate: '2027-01-01', runtimeMinutes: 120, synopsis: 'S',
      ratings: [{ source: 'IMDb', score: 8.1, scale: 10, voteCount: 100, url: 'https://imdb.com/x', asOfDate: '2026-12-01' }],
      watchOptions: [{ kind: 'ott', platform: 'Netflix', url: 'https://netflix.com/x', availableFrom: '2027-02-01' }],
    });
    const m = await createMovie(env.DB, input, ACTOR, 'excel');
    const got = await getMovieById(env.DB, m.id);
    expect(got).toMatchObject({ ...input, videos: [{ ...input.videos[0], youtubeId: 'dQw4w9WgXcQ' }] });
    expect(got?.images).toEqual([]);
  });

  it('draft is hidden from public slug lookup', async () => {
    const m = await createMovie(env.DB, movieInput({ title: 'Hidden Draft' }), ACTOR, 'manual');
    expect(await getMovieBySlug(env.DB, m.slug, { publishedOnly: true })).toBeNull();
    expect((await getMovieBySlug(env.DB, m.slug, { publishedOnly: false }))?.id).toBe(m.id);
  });

  it('publish requires a poster', async () => {
    const m = await createMovie(env.DB, movieInput({ title: 'No Poster' }), ACTOR, 'manual');
    await expect(setStatus(env.DB, m.id, 'published', ACTOR)).rejects.toThrow(new PublishError('A poster image is required'));
    await addImage(m.id, 'poster');
    await setStatus(env.DB, m.id, 'published', ACTOR);
    const got = await getMovieBySlug(env.DB, m.slug, { publishedOnly: true });
    expect(got?.status).toBe('published');
    expect(got?.publishedAt).toBeTruthy();
  });

  it('update replaces child rows and writes audit + provenance', async () => {
    const m = await createMovie(env.DB, movieInput({ title: 'Audit Me' }), ACTOR, 'manual');
    await updateMovie(env.DB, m.id, movieInput({ title: 'Audit Me', director: 'New Director', ratings: [] }), 'dev@example.com', 'manual');
    const got = await getMovieById(env.DB, m.id);
    expect(got?.director).toBe('New Director');
    expect(got?.ratings).toEqual([]);
    const audit = await env.DB.prepare("SELECT actor_email, action FROM audit_log WHERE entity_id = ? AND action = 'movie.update'").bind(m.id).first();
    expect(audit).toEqual({ actor_email: 'dev@example.com', action: 'movie.update' });
    const src = await env.DB.prepare("SELECT origin, approved_by FROM field_sources WHERE movie_id = ? AND field = 'director'").bind(m.id).first();
    expect(src).toEqual({ origin: 'manual', approved_by: 'dev@example.com' });
  });

  it('update of a missing movie throws', async () => {
    await expect(updateMovie(env.DB, 'nope', movieInput(), ACTOR, 'manual')).rejects.toThrow('Movie not found');
  });

  it('finds import match case-insensitively and ignores deleted', async () => {
    const m = await createMovie(env.DB, movieInput({ title: 'Match Me' }), ACTOR, 'manual');
    expect((await findMovieForImport(env.DB, '  match me '))?.id).toBe(m.id);
    await softDelete(env.DB, m.id, ACTOR);
    expect(await findMovieForImport(env.DB, 'Match Me')).toBeNull();
    expect(await getMovieById(env.DB, m.id)).toBeNull();
    expect((await listMoviesAdmin(env.DB)).some((x) => x.id === m.id)).toBe(false);
  });

  it('listPublished filters by language and genre', async () => {
    const k = await createMovie(env.DB, movieInput({ title: 'Lang K', languages: ['Kannada'], genres: ['Action'] }), ACTOR, 'manual');
    const t = await createMovie(env.DB, movieInput({ title: 'Lang T', languages: ['Tamil'], genres: ['Drama'] }), ACTOR, 'manual');
    for (const m of [k, t]) { await addImage(m.id); await setStatus(env.DB, m.id, 'published', ACTOR); }
    const kannada = await listPublished(env.DB, { lang: 'kannada' });
    expect(kannada.map((m) => m.id)).toContain(k.id);
    expect(kannada.map((m) => m.id)).not.toContain(t.id);
    const drama = await listPublished(env.DB, { genre: 'Drama' });
    expect(drama.map((m) => m.id)).toContain(t.id);
    expect(drama.map((m) => m.id)).not.toContain(k.id);
  });
});
