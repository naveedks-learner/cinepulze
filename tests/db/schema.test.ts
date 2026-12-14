import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

const TABLES = [
  'movies', 'ratings', 'videos', 'watch_options', 'images', 'field_sources',
  'placements', 'settings', 'audit_log', 'movies_fts', 'titles_trgm',
];

describe('schema', () => {
  it('all tables exist', async () => {
    const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type IN ('table')").all<{ name: string }>();
    const names = results.map((r) => r.name);
    for (const t of TABLES) expect(names).toContain(t);
  });

  it('rejects bad status', async () => {
    const now = new Date().toISOString();
    await expect(
      env.DB.prepare(
        "INSERT INTO movies (id, slug, title, alternate_titles, languages, genres, cast_members, status, created_at, updated_at) VALUES ('m1','m1','T','[]','[]','[]','[]','live',?,?)",
      ).bind(now, now).run(),
    ).rejects.toThrow();
  });

  it('trigram tokenizer available', async () => {
    await env.DB.prepare("INSERT INTO titles_trgm (movie_id, titles) VALUES ('m1', 'Pushpa The Rise')").run();
    const { results } = await env.DB.prepare("SELECT movie_id FROM titles_trgm WHERE titles MATCH 'shpa'").all<{ movie_id: string }>();
    expect(results.map((r) => r.movie_id)).toEqual(['m1']);
  });

  it('deleting a movie cascades to child rows', async () => {
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO movies (id, slug, title, alternate_titles, languages, genres, cast_members, status, created_at, updated_at) VALUES ('m2','m2','T','[]','[]','[]','[]','draft',?,?)").bind(now, now),
      env.DB.prepare("INSERT INTO ratings (id, movie_id, source, score, scale, sort) VALUES ('r1','m2','IMDb',8,10,0)"),
    ]);
    await env.DB.prepare("DELETE FROM movies WHERE id='m2'").run();
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM ratings WHERE movie_id='m2'").first<{ n: number }>();
    expect(row?.n).toBe(0);
  });
});
