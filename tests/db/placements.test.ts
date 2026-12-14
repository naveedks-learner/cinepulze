import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { createMovie } from '../../src/lib/db/movies';
import {
  createPlacement, deletePlacement, expiringSoon, isLive, listPlacementsForMovie, livePlacements, PlacementError,
} from '../../src/lib/db/placements';
import { POST as placementsPost, DELETE as placementsDelete, GET as placementsGet } from '../../src/pages/api/admin/placements';
import { addImage, movieInput } from '../helpers/db';
import { callRoute } from '../helpers/route';

const ACTOR = 'karan@example.com';
const H = 3600_000;
const iso = (ms: number) => new Date(ms).toISOString();

async function movie(title: string, hero = false) {
  const m = await createMovie(env.DB, movieInput({ title }), ACTOR, 'manual');
  if (hero) await addImage(m.id, 'hero');
  return m;
}

describe('placements', () => {
  it('expired placement not live', async () => {
    const m = await movie('Expired Promo');
    const now = Date.now();
    const p = await createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: iso(now - 48 * H), endAt: iso(now - H) }, ACTOR);
    expect(isLive(p, new Date(now))).toBe(false);
    expect((await livePlacements(env.DB, new Date(now))).map((x) => x.id)).not.toContain(p.id);
  });

  it('future placement not live; current one is', async () => {
    const m = await movie('Timed Promo');
    const now = Date.now();
    const future = await createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: iso(now + 24 * H), endAt: iso(now + 48 * H) }, ACTOR);
    const current = await createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: iso(now - H), endAt: iso(now + H) }, ACTOR);
    const live = (await livePlacements(env.DB, new Date(now))).map((x) => x.id);
    expect(live).not.toContain(future.id);
    expect(live).toContain(current.id);
  });

  it('end boundary is exclusive, start inclusive', () => {
    const p = { id: 'x', movieId: 'm', type: 'promoted' as const, startAt: '2027-01-01T00:00:00.000Z', endAt: '2027-01-02T00:00:00.000Z' };
    expect(isLive(p, new Date('2027-01-01T00:00:00.000Z'))).toBe(true);
    expect(isLive(p, new Date('2027-01-02T00:00:00.000Z'))).toBe(false);
  });

  it('end must be after start', async () => {
    const m = await movie('Bad Window');
    const t = iso(Date.now());
    await expect(createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: t, endAt: t }, ACTOR)).rejects.toThrow(PlacementError);
  });

  it('featured_hero requires a hero image', async () => {
    const m = await movie('No Hero');
    const now = Date.now();
    await expect(createPlacement(env.DB, { movieId: m.id, type: 'featured_hero', startAt: iso(now), endAt: iso(now + H) }, ACTOR))
      .rejects.toThrow('A hero image is required for the carousel');
    const ok = await movie('Has Hero', true);
    await expect(createPlacement(env.DB, { movieId: ok.id, type: 'featured_hero', startAt: iso(now), endAt: iso(now + H) }, ACTOR)).resolves.toBeTruthy();
  });

  it('unknown movie is rejected', async () => {
    const now = Date.now();
    await expect(createPlacement(env.DB, { movieId: 'nope', type: 'promoted', startAt: iso(now), endAt: iso(now + H) }, ACTOR)).rejects.toThrow('Movie not found');
  });

  it('expiringSoon returns live placements ending within 7 days', async () => {
    const m = await movie('Expiring Movie');
    const now = Date.now();
    const soon = await createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: iso(now - H), endAt: iso(now + 3 * 24 * H) }, ACTOR);
    const later = await createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: iso(now - H), endAt: iso(now + 10 * 24 * H) }, ACTOR);
    const list = await expiringSoon(env.DB, new Date(now));
    expect(list.map((p) => p.id)).toContain(soon.id);
    expect(list.map((p) => p.id)).not.toContain(later.id);
    expect(list.find((p) => p.id === soon.id)?.movieTitle).toBe('Expiring Movie');
  });

  it('delete removes and lists per movie', async () => {
    const m = await movie('Delete Placement');
    const now = Date.now();
    const p = await createPlacement(env.DB, { movieId: m.id, type: 'promoted', startAt: iso(now), endAt: iso(now + H) }, ACTOR);
    expect((await listPlacementsForMovie(env.DB, m.id)).map((x) => x.id)).toEqual([p.id]);
    await deletePlacement(env.DB, p.id, ACTOR);
    expect(await listPlacementsForMovie(env.DB, m.id)).toEqual([]);
  });
});

describe('placements api', () => {
  const URL_ = 'https://cinepulze.example/api/admin/placements';
  it('creates, lists and deletes; validates input', async () => {
    const m = await movie('Api Placement');
    const now = Date.now();
    const res = await callRoute(placementsPost, {
      url: URL_, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movieId: m.id, type: 'promoted', startAt: iso(now), endAt: iso(now + H), notes: 'Paid 2 weeks' }),
    });
    expect(res.status).toBe(201);
    const { id } = await res.json<{ id: string }>();
    const list = await callRoute(placementsGet, { url: `${URL_}?movieId=${m.id}` });
    expect((await list.json<{ id: string }[]>()).map((p) => p.id)).toEqual([id]);

    const bad = await callRoute(placementsPost, {
      url: URL_, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movieId: m.id, type: 'sponsored', startAt: 'x', endAt: 'y' }),
    });
    expect(bad.status).toBe(422);

    const noHero = await callRoute(placementsPost, {
      url: URL_, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ movieId: m.id, type: 'featured_hero', startAt: iso(now), endAt: iso(now + H) }),
    });
    expect(noHero.status).toBe(409);
    expect(await noHero.json()).toEqual({ error: 'A hero image is required for the carousel' });

    const del = await callRoute(placementsDelete, { url: `${URL_}?id=${id}`, method: 'DELETE' });
    expect(del.status).toBe(204);
  });
});
