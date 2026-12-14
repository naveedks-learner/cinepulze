import type { MovieInput } from '../domain/types';
import type { ParsedMovie, RowSection } from './parse';

export type FieldChange = { field: string; before: unknown; after: unknown };

const SCALAR_AND_LIST_FIELDS: (keyof MovieInput)[] = [
  'title', 'alternateTitles', 'languages', 'releaseDate', 'certificate', 'runtimeMinutes', 'genres',
  'synopsis', 'director', 'cast', 'producer', 'musicDirector', 'productionHouse',
];
const ROW_SECTIONS: RowSection[] = ['ratings', 'videos', 'watchOptions'];

const EMPTY: MovieInput = {
  title: '', alternateTitles: [], languages: [], genres: [], cast: [], ratings: [], videos: [], watchOptions: [],
};

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function isEmptyValue(v: unknown): boolean {
  return v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

/**
 * Applies an Excel import onto an existing movie (spec 5.5):
 * blank cells keep existing values; filled cells overwrite;
 * row sections replace wholesale only when the sheet had rows.
 */
export function mergeImport(existing: MovieInput | null, parsed: ParsedMovie): { next: MovieInput; changes: FieldChange[] } {
  const base: MovieInput = existing ? structuredClone(existing) : structuredClone(EMPTY);
  const next: MovieInput = { ...base };
  const changes: FieldChange[] = [];
  const record = (field: string, before: unknown, after: unknown) => {
    if (existing === null && isEmptyValue(after)) return;
    if (!same(before, after)) changes.push({ field, before: existing ? before : undefined, after });
  };

  for (const f of SCALAR_AND_LIST_FIELDS) {
    if (!parsed.presentFields.has(f)) continue;
    const after = parsed.input[f];
    record(f, base[f], after);
    (next as Record<string, unknown>)[f] = after;
  }
  for (const s of ROW_SECTIONS) {
    if (!parsed.sectionsWithRows.has(s)) continue;
    const after = parsed.input[s] ?? [];
    record(s, base[s], after);
    (next as Record<string, unknown>)[s] = after;
  }
  return { next, changes };
}
