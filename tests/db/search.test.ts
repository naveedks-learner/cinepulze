import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createMovie, setStatus, updateMovie, toInput } from '../../src/lib/db/movies';
import { rebuildSearchIndex, searchMovies } from '../../src/lib/search';
import { addImage, movieInput } from '../helpers/db';

const ACTOR = 'karan@example.com';
const ids: Record<string, string> = {};

async function publish(title: string, extra: Parameters<typeof movieInput>[0] = {}) {
  const m = await createMovie(env.DB, movieInput({ title, ...extra }), ACTOR, 'manual');
  await addImage(m.id);
  await setStatus(env.DB, m.id, 'published', ACTOR);
  ids[title] = m.id;
  return m;
}

beforeAll(async () => {
  await publish('పుష్ప', { alternateTitles: ['Pushpa', 'Pushpa The Rise'], languages: ['Telugu'], cast: [{ name: 'Allu Arjun' }] });
  await publish('Hubballi Hunters', { cast: [{ name: 'Rashmika Mandanna' }] });
  await publish('Café Society', { synopsis: 'A romantic comedy.' });
  const draft = await createMovie(env.DB, movieInput({ title: 'Secret Draft Film' }), ACTOR, 'manual');
  ids.draft = draft.id;
});

const found = async (q: string) => (await searchMovies(env.DB, q)).map((m) => m.id);

describe('searchMovies', () => {
  it('finds by alternate title', async () => {
    expect(await found('pushpa')).toContain(ids['పుష్ప']);
  });
  it('finds by native-script title', async () => {
    expect(await found('పుష్ప')).toContain(ids['పుష్ప']);
  });
  it('finds partial titles', async () => {
    expect(await found('hubbal')).toContain(ids['Hubballi Hunters']);
    expect(await found('hunt')).toContain(ids['Hubballi Hunters']);
  });
  it('finds by cast', async () => {
    expect(await found('Rashmika')).toContain(ids['Hubballi Hunters']);
    expect(await found('allu arjun')).toContain(ids['పుష్ప']);
  });
  it('ignores diacritics', async () => {
    expect(await found('cafe')).toContain(ids['Café Society']);
  });
  it('searches synopsis words', async () => {
    expect(await found('romantic')).toContain(ids['Café Society']);
  });
  it('never returns drafts', async () => {
    expect(await found('Secret Draft')).not.toContain(ids.draft);
  });
  it('drops a movie from results when unpublished, restores on publish', async () => {
    await setStatus(env.DB, ids['Café Society']!, 'unpublished', ACTOR);
    expect(await found('cafe')).not.toContain(ids['Café Society']);
    await setStatus(env.DB, ids['Café Society']!, 'published', ACTOR);
    expect(await found('cafe')).toContain(ids['Café Society']);
  });
  it('reflects title edits', async () => {
    const id = ids['Hubballi Hunters']!;
    const m = (await (await import('../../src/lib/db/movies')).getMovieById(env.DB, id))!;
    await updateMovie(env.DB, id, { ...toInput(m), alternateTitles: ['HH Returns'] }, ACTOR, 'manual');
    expect(await found('returns')).toContain(id);
  });
  it('handles hostile and empty input', async () => {
    expect(await found('"; DROP TABLE movies; --')).toEqual([]);
    expect(await found('   ')).toEqual([]);
    expect(await found('NEAR( AND OR * ^')).toEqual([]);
    expect(await found('x'.repeat(5000))).toEqual([]);
  });
});

describe('rebuildSearchIndex', () => {
  it('restores search after the index tables are emptied (e.g. after a backup restore)', async () => {
    await env.DB.batch([env.DB.prepare('DELETE FROM movies_fts'), env.DB.prepare('DELETE FROM titles_trgm')]);
    expect(await found('pushpa')).toEqual([]);
    const n = await rebuildSearchIndex(env.DB);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(await found('pushpa')).toContain(ids['పుష్ప']);
    expect(await found('hubbal')).toContain(ids['Hubballi Hunters']);
    expect(await found('secret draft')).not.toContain(ids.draft);
  });
});
