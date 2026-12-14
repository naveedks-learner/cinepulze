import type { Movie, MovieImage, MovieInput, MovieStatus, RatingInput, WatchOptionInput } from '../domain/types';
import { slugify } from '../domain/slug';
import { canonicalYouTubeUrl, parseYouTubeId } from '../domain/urls';
import { reindexMovie } from '../search';
import { auditStatement } from './audit';

export class PublishError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PublishError';
  }
}
export class NotFoundError extends Error {
  constructor(message = 'Movie not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export type FieldOrigin = 'excel' | 'manual' | 'research';
export type MovieSummary = Pick<Movie, 'id' | 'title' | 'slug' | 'status' | 'updatedAt'>;

// ---------- row mapping ----------

type MovieRow = {
  id: string; slug: string; title: string; alternate_titles: string; languages: string; release_date: string | null;
  certificate: string | null; runtime_minutes: number | null; genres: string; synopsis: string | null; director: string | null;
  cast_members: string; producer: string | null; music_director: string | null; production_house: string | null;
  status: MovieStatus; display_order: number; created_at: string; updated_at: string; published_at: string | null;
};
type RatingRow = { movie_id: string; source: string; score: number; scale: number; vote_count: number | null; url: string | null; as_of_date: string | null };
type VideoRow = { movie_id: string; type: Movie['videos'][number]['type']; label: string; youtube_id: string };
type WatchRow = { movie_id: string; kind: WatchOptionInput['kind']; platform: string; url: string; available_from: string | null };
type ImageRow = { id: string; movie_id: string; role: MovieImage['role']; key_original: string; key_watermarked: string; width: number; height: number; alt_text: string; sort: number };

function opt<T>(v: T | null): T | undefined {
  return v === null ? undefined : v;
}

function parseJsonArray<T>(s: string): T[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

function toMovie(r: MovieRow, ratings: RatingRow[], videos: VideoRow[], watch: WatchRow[], images: ImageRow[]): Movie {
  return stripUndefined({
    id: r.id,
    slug: r.slug,
    status: r.status,
    displayOrder: r.display_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    publishedAt: opt(r.published_at),
    title: r.title,
    alternateTitles: parseJsonArray<string>(r.alternate_titles),
    languages: parseJsonArray<string>(r.languages),
    releaseDate: opt(r.release_date),
    certificate: opt(r.certificate),
    runtimeMinutes: opt(r.runtime_minutes),
    genres: parseJsonArray<string>(r.genres),
    synopsis: opt(r.synopsis),
    director: opt(r.director),
    cast: parseJsonArray(r.cast_members),
    producer: opt(r.producer),
    musicDirector: opt(r.music_director),
    productionHouse: opt(r.production_house),
    ratings: ratings.map((x) => stripUndefined<RatingInput>({
      source: x.source, score: x.score, scale: x.scale, voteCount: opt(x.vote_count), url: opt(x.url), asOfDate: opt(x.as_of_date),
    })),
    videos: videos.map((x) => ({ type: x.type, label: x.label, youtubeUrl: canonicalYouTubeUrl(x.youtube_id), youtubeId: x.youtube_id })),
    watchOptions: watch.map((x) => stripUndefined<WatchOptionInput>({ kind: x.kind, platform: x.platform, url: x.url, availableFrom: opt(x.available_from) })),
    images: images.map((x) => ({
      id: x.id, movieId: x.movie_id, role: x.role, keyOriginal: x.key_original, keyWatermarked: x.key_watermarked,
      width: x.width, height: x.height, altText: x.alt_text, sort: x.sort,
    })),
  });
}

/** Strips server-only fields, giving the editable input shape of a movie. */
export function toInput(m: Movie): MovieInput {
  return stripUndefined({
    title: m.title, alternateTitles: m.alternateTitles, languages: m.languages, releaseDate: m.releaseDate,
    certificate: m.certificate, runtimeMinutes: m.runtimeMinutes, genres: m.genres, synopsis: m.synopsis,
    director: m.director, cast: m.cast, producer: m.producer, musicDirector: m.musicDirector,
    productionHouse: m.productionHouse, ratings: m.ratings,
    videos: m.videos.map(({ type, label, youtubeUrl }) => ({ type, label, youtubeUrl })),
    watchOptions: m.watchOptions,
  });
}

async function loadMovies(db: D1Database, rows: MovieRow[]): Promise<Movie[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const [ratings, videos, watch, images] = await db.batch([
    db.prepare(`SELECT * FROM ratings WHERE movie_id IN (${placeholders}) ORDER BY sort`).bind(...ids),
    db.prepare(`SELECT * FROM videos WHERE movie_id IN (${placeholders}) ORDER BY sort`).bind(...ids),
    db.prepare(`SELECT * FROM watch_options WHERE movie_id IN (${placeholders}) ORDER BY sort`).bind(...ids),
    db.prepare(`SELECT * FROM images WHERE movie_id IN (${placeholders}) ORDER BY sort, created_at`).bind(...ids),
  ]);
  const by = <T extends { movie_id: string }>(list: T[], id: string) => list.filter((x) => x.movie_id === id);
  return rows.map((r) =>
    toMovie(r, by(ratings!.results as RatingRow[], r.id), by(videos!.results as VideoRow[], r.id), by(watch!.results as WatchRow[], r.id), by(images!.results as ImageRow[], r.id)),
  );
}

// ---------- reads ----------

export async function getMovieById(db: D1Database, id: string): Promise<Movie | null> {
  const row = await db.prepare('SELECT * FROM movies WHERE id = ? AND deleted_at IS NULL').bind(id).first<MovieRow>();
  return row ? ((await loadMovies(db, [row]))[0] ?? null) : null;
}

export async function getMovieBySlug(db: D1Database, slug: string, opts: { publishedOnly: boolean }): Promise<Movie | null> {
  const sql = `SELECT * FROM movies WHERE slug = ? AND deleted_at IS NULL${opts.publishedOnly ? " AND status = 'published'" : ''}`;
  const row = await db.prepare(sql).bind(slug).first<MovieRow>();
  return row ? ((await loadMovies(db, [row]))[0] ?? null) : null;
}

export async function getMoviesByIds(db: D1Database, ids: string[], opts: { publishedOnly: boolean }): Promise<Movie[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const sql = `SELECT * FROM movies WHERE id IN (${placeholders}) AND deleted_at IS NULL${opts.publishedOnly ? " AND status = 'published'" : ''}`;
  const { results } = await db.prepare(sql).bind(...ids).all<MovieRow>();
  const movies = await loadMovies(db, results);
  const order = new Map(ids.map((id, i) => [id, i]));
  return movies.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export async function findMovieForImport(db: D1Database, title: string): Promise<Movie | null> {
  const row = await db
    .prepare('SELECT * FROM movies WHERE lower(trim(title)) = lower(trim(?)) AND deleted_at IS NULL ORDER BY created_at LIMIT 1')
    .bind(title)
    .first<MovieRow>();
  return row ? ((await loadMovies(db, [row]))[0] ?? null) : null;
}

export async function listMoviesAdmin(db: D1Database): Promise<MovieSummary[]> {
  const { results } = await db
    .prepare('SELECT id, title, slug, status, updated_at FROM movies WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000')
    .all<{ id: string; title: string; slug: string; status: MovieStatus; updated_at: string }>();
  return results.map((r) => ({ id: r.id, title: r.title, slug: r.slug, status: r.status, updatedAt: r.updated_at }));
}

export async function listPublished(db: D1Database, opts: { lang?: string; genre?: string; limit?: number; offset?: number } = {}): Promise<Movie[]> {
  const where = ["status = 'published'", 'deleted_at IS NULL'];
  const binds: unknown[] = [];
  if (opts.lang) {
    where.push('EXISTS (SELECT 1 FROM json_each(movies.languages) WHERE lower(json_each.value) = lower(?))');
    binds.push(opts.lang);
  }
  if (opts.genre) {
    where.push('EXISTS (SELECT 1 FROM json_each(movies.genres) WHERE lower(json_each.value) = lower(?))');
    binds.push(opts.genre);
  }
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 500);
  const offset = Math.max(opts.offset ?? 0, 0);
  const sql = `SELECT * FROM movies WHERE ${where.join(' AND ')} ORDER BY display_order DESC, release_date DESC, title LIMIT ? OFFSET ?`;
  const { results } = await db.prepare(sql).bind(...binds, limit, offset).all<MovieRow>();
  return loadMovies(db, results);
}

/** Distinct languages and genres across published movies (for listing filters). */
export async function publishedFacets(db: D1Database): Promise<{ languages: string[]; genres: string[] }> {
  const q = (col: 'languages' | 'genres') =>
    db.prepare(`SELECT DISTINCT json_each.value AS v FROM movies, json_each(movies.${col}) WHERE status = 'published' AND deleted_at IS NULL ORDER BY v`);
  const [langs, genres] = await db.batch<{ v: string }>([q('languages'), q('genres')]);
  return { languages: langs!.results.map((r) => r.v), genres: genres!.results.map((r) => r.v) };
}

// ---------- writes ----------

async function uniqueSlug(db: D1Database, base: string): Promise<string> {
  const { results } = await db
    .prepare("SELECT slug FROM movies WHERE slug = ? OR slug LIKE ? || '-%'")
    .bind(base, base)
    .all<{ slug: string }>();
  const taken = new Set(results.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

function childStatements(db: D1Database, movieId: string, input: MovieInput): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [
    db.prepare('DELETE FROM ratings WHERE movie_id = ?').bind(movieId),
    db.prepare('DELETE FROM videos WHERE movie_id = ?').bind(movieId),
    db.prepare('DELETE FROM watch_options WHERE movie_id = ?').bind(movieId),
  ];
  input.ratings.forEach((r, i) =>
    stmts.push(
      db.prepare('INSERT INTO ratings (id, movie_id, source, score, scale, vote_count, url, as_of_date, sort) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), movieId, r.source, r.score, r.scale, r.voteCount ?? null, r.url ?? null, r.asOfDate ?? null, i),
    ),
  );
  input.videos.forEach((v, i) => {
    const ytId = parseYouTubeId(v.youtubeUrl);
    if (!ytId) throw new Error(`Invalid YouTube link: ${v.youtubeUrl}`);
    stmts.push(
      db.prepare('INSERT INTO videos (id, movie_id, type, label, youtube_id, sort) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(), movieId, v.type, v.label, ytId, i),
    );
  });
  input.watchOptions.forEach((w, i) =>
    stmts.push(
      db.prepare('INSERT INTO watch_options (id, movie_id, kind, platform, url, available_from, sort) VALUES (?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), movieId, w.kind, w.platform, w.url, w.availableFrom ?? null, i),
    ),
  );
  return stmts;
}

function movieColumns(input: MovieInput): unknown[] {
  return [
    input.title, JSON.stringify(input.alternateTitles), JSON.stringify(input.languages), input.releaseDate ?? null,
    input.certificate ?? null, input.runtimeMinutes ?? null, JSON.stringify(input.genres), input.synopsis ?? null,
    input.director ?? null, JSON.stringify(input.cast), input.producer ?? null, input.musicDirector ?? null, input.productionHouse ?? null,
  ];
}

const INPUT_FIELDS: (keyof MovieInput)[] = [
  'title', 'alternateTitles', 'languages', 'releaseDate', 'certificate', 'runtimeMinutes', 'genres', 'synopsis',
  'director', 'cast', 'producer', 'musicDirector', 'productionHouse', 'ratings', 'videos', 'watchOptions',
];

function changedFields(before: MovieInput | null, after: MovieInput): (keyof MovieInput)[] {
  return INPUT_FIELDS.filter((f) => {
    const a = after[f];
    if (!before) return a !== undefined && !(Array.isArray(a) && a.length === 0);
    return JSON.stringify(before[f]) !== JSON.stringify(a);
  });
}

function provenanceStatements(db: D1Database, movieId: string, fields: (keyof MovieInput)[], input: MovieInput, origin: FieldOrigin, actor: string, now: string) {
  return fields.map((f) =>
    db.prepare('INSERT INTO field_sources (id, movie_id, field, value, source_url, origin, approved_by, approved_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), movieId, f, JSON.stringify(input[f] ?? null).slice(0, 4000), null, origin, actor, now),
  );
}

export async function createMovie(db: D1Database, input: MovieInput, actor: string, origin: FieldOrigin): Promise<Movie> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const slug = await uniqueSlug(db, slugify(input.title));
  await db.batch([
    db.prepare(
      `INSERT INTO movies (id, slug, title, alternate_titles, languages, release_date, certificate, runtime_minutes, genres, synopsis,
        director, cast_members, producer, music_director, production_house, status, display_order, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',0,?,?)`,
    ).bind(id, slug, ...movieColumns(input), now, now),
    ...childStatements(db, id, input),
    ...provenanceStatements(db, id, changedFields(null, input), input, origin, actor, now),
    auditStatement(db, { actor, action: 'movie.create', entity: 'movie', entityId: id, summary: `Created "${input.title}" (${origin})` }),
  ]);
  return (await getMovieById(db, id))!;
}

export async function updateMovie(db: D1Database, id: string, input: MovieInput, actor: string, origin: FieldOrigin): Promise<Movie> {
  const existing = await getMovieById(db, id);
  if (!existing) throw new NotFoundError();
  const now = new Date().toISOString();
  const changed = changedFields(toInput(existing), input);
  await db.batch([
    db.prepare(
      `UPDATE movies SET title=?, alternate_titles=?, languages=?, release_date=?, certificate=?, runtime_minutes=?, genres=?, synopsis=?,
        director=?, cast_members=?, producer=?, music_director=?, production_house=?, updated_at=? WHERE id=? AND deleted_at IS NULL`,
    ).bind(...movieColumns(input), now, id),
    ...childStatements(db, id, input),
    ...provenanceStatements(db, id, changed, input, origin, actor, now),
    auditStatement(db, { actor, action: 'movie.update', entity: 'movie', entityId: id, summary: `Updated ${changed.join(', ') || 'nothing'} (${origin})` }),
  ]);
  const updated = (await getMovieById(db, id))!;
  const idx = reindexMovie(db, updated);
  if (idx.length) await db.batch(idx);
  return updated;
}

export async function setStatus(db: D1Database, id: string, status: MovieStatus, actor: string): Promise<Movie> {
  const existing = await getMovieById(db, id);
  if (!existing) throw new NotFoundError();
  if (status === 'published' && !existing.images.some((i) => i.role === 'poster')) {
    throw new PublishError('A poster image is required');
  }
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('UPDATE movies SET status = ?, updated_at = ?, published_at = COALESCE(published_at, CASE WHEN ? = \'published\' THEN ? END) WHERE id = ?')
      .bind(status, now, status, now, id),
    auditStatement(db, { actor, action: `movie.${status}`, entity: 'movie', entityId: id, summary: `Status ${existing.status} → ${status}` }),
  ]);
  const updated = (await getMovieById(db, id))!;
  const idx = reindexMovie(db, updated);
  if (idx.length) await db.batch(idx);
  return updated;
}

export async function softDelete(db: D1Database, id: string, actor: string): Promise<void> {
  const existing = await getMovieById(db, id);
  if (!existing) throw new NotFoundError();
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('UPDATE movies SET deleted_at = ?, status = ?, updated_at = ? WHERE id = ?').bind(now, 'unpublished', now, id),
    auditStatement(db, { actor, action: 'movie.delete', entity: 'movie', entityId: id, summary: `Deleted "${existing.title}"` }),
    ...reindexMovie(db, { ...existing, status: 'unpublished' }),
  ]);
}
