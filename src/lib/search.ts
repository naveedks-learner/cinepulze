import type { Movie } from './domain/types';

/** Statements that refresh the search index for a movie. Implemented in Task 9. */
export function reindexMovie(_db: D1Database, _movie: Movie): D1PreparedStatement[] {
  return [];
}
