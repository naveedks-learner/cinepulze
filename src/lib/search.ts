import { getMoviesByIds } from './db/movies';
import type { Movie } from './domain/types';

const MAX_QUERY_CHARS = 100;
const MAX_TOKENS = 8;

/**
 * Statements that refresh the search index for a movie. Only published, non-deleted movies are
 * indexed; for any other state the statements just remove the movie from the index.
 * Callers run them in (or right after) the batch that changes the movie.
 */
export function reindexMovie(db: D1Database, movie: Movie): D1PreparedStatement[] {
  const stmts = [
    db.prepare('DELETE FROM movies_fts WHERE movie_id = ?').bind(movie.id),
    db.prepare('DELETE FROM titles_trgm WHERE movie_id = ?').bind(movie.id),
  ];
  if (movie.status !== 'published') return stmts;
  const people = [
    movie.director, movie.producer, movie.musicDirector, movie.productionHouse,
    ...movie.cast.flatMap((c) => [c.name, c.role]),
  ].filter(Boolean).join(' ');
  stmts.push(
    db.prepare('INSERT INTO movies_fts (movie_id, title, alternate_titles, people, genres, languages, synopsis) VALUES (?,?,?,?,?,?,?)')
      .bind(movie.id, movie.title, movie.alternateTitles.join(' '), people, movie.genres.join(' '), movie.languages.join(' '), movie.synopsis ?? ''),
    db.prepare('INSERT INTO titles_trgm (movie_id, titles) VALUES (?, ?)').bind(movie.id, [movie.title, ...movie.alternateTitles].join(' | ')),
  );
  return stmts;
}

/**
 * Rebuilds both search indexes from the movies table: clears them, then re-adds every published,
 * non-deleted movie. Used after a backup restore (D1 exports cannot include FTS5 virtual tables)
 * or to repair a stale index. Returns the number of movies indexed.
 */
export async function rebuildSearchIndex(db: D1Database): Promise<number> {
  await db.batch([db.prepare('DELETE FROM movies_fts'), db.prepare('DELETE FROM titles_trgm')]);
  const { results } = await db
    .prepare("SELECT id FROM movies WHERE status = 'published' AND deleted_at IS NULL")
    .all<{ id: string }>();
  const ids = results.map((r) => r.id);
  let indexed = 0;
  for (let i = 0; i < ids.length; i += 25) {
    const movies = await getMoviesByIds(db, ids.slice(i, i + 25), { publishedOnly: true });
    const stmts = movies.flatMap((m) => reindexMovie(db, m));
    if (stmts.length) await db.batch(stmts);
    indexed += movies.length;
  }
  return indexed;
}

/** Splits user input into safe search tokens: letters, combining marks (Indic scripts) and digits only. */
export function searchTokens(q: string): string[] {
  return q
    .normalize('NFKC')
    .slice(0, MAX_QUERY_CHARS)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TOKENS);
}

const FTS_KEYWORDS = new Set(['and', 'or', 'not', 'near']);

/**
 * Full-text search over published movies: word-prefix matching on titles, people, genres,
 * languages and synopsis, plus substring matching on titles via a trigram index.
 */
export async function searchMovies(db: D1Database, q: string, limit = 20): Promise<Movie[]> {
  const tokens = searchTokens(q);
  if (tokens.length === 0) return [];
  // Every token is wrapped in double quotes (tokens contain no quotes), so FTS operators are inert.
  const ftsQuery = tokens.map((t) => `"${t}"*`).join(' ');
  const trigramTokens = tokens.filter((t) => [...t].length >= 3 && !FTS_KEYWORDS.has(t.toLowerCase()));
  const trigramQuery = trigramTokens.map((t) => `"${t}"`).join(' AND ');

  const stmts = [
    db.prepare('SELECT movie_id FROM movies_fts WHERE movies_fts MATCH ? ORDER BY bm25(movies_fts, 0, 10, 8, 4, 2, 2, 1) LIMIT ?').bind(ftsQuery, limit),
  ];
  if (trigramQuery) stmts.push(db.prepare('SELECT movie_id FROM titles_trgm WHERE titles MATCH ? LIMIT ?').bind(trigramQuery, limit));

  let results: D1Result<{ movie_id: string }>[];
  try {
    results = await db.batch<{ movie_id: string }>(stmts);
  } catch {
    return []; // malformed MATCH expression: treat as no results rather than an error page
  }
  const ids: string[] = [];
  for (const r of results) for (const row of r.results) if (!ids.includes(row.movie_id)) ids.push(row.movie_id);
  return getMoviesByIds(db, ids.slice(0, limit), { publishedOnly: true });
}
