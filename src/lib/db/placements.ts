import { auditStatement } from './audit';

export type PlacementType = 'promoted' | 'featured_hero';
export type Placement = { id: string; movieId: string; type: PlacementType; startAt: string; endAt: string; notes?: string };

export class PlacementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlacementError';
  }
}

type Row = { id: string; movie_id: string; type: PlacementType; start_at: string; end_at: string; notes: string | null };

function toPlacement(r: Row): Placement {
  const p: Placement = { id: r.id, movieId: r.movie_id, type: r.type, startAt: r.start_at, endAt: r.end_at };
  if (r.notes) p.notes = r.notes;
  return p;
}

/** Timestamps are stored as `Date#toISOString()` so string comparison equals time comparison. */
function normalise(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) throw new PlacementError('Invalid date');
  return d.toISOString();
}

/** Live iff startAt <= now < endAt. */
export function isLive(p: Pick<Placement, 'startAt' | 'endAt'>, now: Date): boolean {
  const t = now.getTime();
  return new Date(p.startAt).getTime() <= t && t < new Date(p.endAt).getTime();
}

export async function createPlacement(db: D1Database, p: Omit<Placement, 'id'>, actor: string): Promise<Placement> {
  const startAt = normalise(p.startAt);
  const endAt = normalise(p.endAt);
  if (endAt <= startAt) throw new PlacementError('End must be after start');
  const movie = await db
    .prepare(`SELECT title, (SELECT COUNT(*) FROM images WHERE movie_id = movies.id AND role = 'hero') AS heroes FROM movies WHERE id = ? AND deleted_at IS NULL`)
    .bind(p.movieId)
    .first<{ title: string; heroes: number }>();
  if (!movie) throw new PlacementError('Movie not found');
  if (p.type === 'featured_hero' && movie.heroes === 0) throw new PlacementError('A hero image is required for the carousel');

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.batch([
    db.prepare('INSERT INTO placements (id, movie_id, type, start_at, end_at, notes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(id, p.movieId, p.type, startAt, endAt, p.notes?.trim() || null, actor, now),
    auditStatement(db, { actor, action: 'placement.create', entity: 'placement', entityId: id, summary: `${p.type} for "${movie.title}" ${startAt} → ${endAt}` }),
  ]);
  return { id, movieId: p.movieId, type: p.type, startAt, endAt, ...(p.notes?.trim() ? { notes: p.notes.trim() } : {}) };
}

export async function deletePlacement(db: D1Database, id: string, actor: string): Promise<boolean> {
  const [res] = await db.batch([
    db.prepare('DELETE FROM placements WHERE id = ?').bind(id),
    auditStatement(db, { actor, action: 'placement.delete', entity: 'placement', entityId: id, summary: 'Deleted placement' }),
  ]);
  return (res?.meta.changes ?? 0) > 0;
}

/** Live placements for published, non-deleted movies. */
export async function livePlacements(db: D1Database, now: Date): Promise<Placement[]> {
  const t = now.toISOString();
  const { results } = await db
    .prepare(
      `SELECT p.* FROM placements p JOIN movies m ON m.id = p.movie_id
       WHERE p.start_at <= ? AND p.end_at > ? AND m.deleted_at IS NULL ORDER BY p.start_at`,
    )
    .bind(t, t)
    .all<Row>();
  return results.map(toPlacement);
}

export async function expiringSoon(db: D1Database, now: Date, days = 7): Promise<(Placement & { movieTitle: string })[]> {
  const t = now.toISOString();
  const until = new Date(now.getTime() + days * 86_400_000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT p.*, m.title AS movie_title FROM placements p JOIN movies m ON m.id = p.movie_id
       WHERE p.start_at <= ? AND p.end_at > ? AND p.end_at <= ? AND m.deleted_at IS NULL ORDER BY p.end_at`,
    )
    .bind(t, t, until)
    .all<Row & { movie_title: string }>();
  return results.map((r) => ({ ...toPlacement(r), movieTitle: r.movie_title }));
}

/** All live placements with movie titles (admin dashboard). */
export async function liveWithTitles(db: D1Database, now: Date): Promise<(Placement & { movieTitle: string })[]> {
  const t = now.toISOString();
  const { results } = await db
    .prepare(
      `SELECT p.*, m.title AS movie_title FROM placements p JOIN movies m ON m.id = p.movie_id
       WHERE p.start_at <= ? AND p.end_at > ? AND m.deleted_at IS NULL ORDER BY p.end_at`,
    )
    .bind(t, t)
    .all<Row & { movie_title: string }>();
  return results.map((r) => ({ ...toPlacement(r), movieTitle: r.movie_title }));
}

export async function listPlacementsForMovie(db: D1Database, movieId: string): Promise<Placement[]> {
  const { results } = await db.prepare('SELECT * FROM placements WHERE movie_id = ? ORDER BY start_at DESC').bind(movieId).all<Row>();
  return results.map(toPlacement);
}
