import { utils, write } from 'xlsx';
import type { MovieInput } from '../domain/types';

export type MovieFieldKind = 'text' | 'longtext' | 'list' | 'date' | 'int' | 'cast';
export type MovieFieldDef = { key: keyof MovieInput; label: string; kind: MovieFieldKind; required?: boolean; example: string };

/** Rows of the `Movie` sheet, in order. Labels are matched case-insensitively, ignoring `*`. */
export const MOVIE_FIELDS: MovieFieldDef[] = [
  { key: 'title', label: 'Title', kind: 'text', required: true, example: 'Eetha' },
  { key: 'alternateTitles', label: 'Alternate titles', kind: 'list', example: 'ಈತ, Eeta' },
  { key: 'languages', label: 'Languages', kind: 'list', required: true, example: 'Kannada, Hindi' },
  { key: 'releaseDate', label: 'Release date', kind: 'date', example: '2027-01-15 (or 15/01/2027)' },
  { key: 'certificate', label: 'Certificate', kind: 'text', example: 'UA' },
  { key: 'runtimeMinutes', label: 'Runtime (minutes)', kind: 'int', example: '142' },
  { key: 'genres', label: 'Genres', kind: 'list', example: 'Drama, Period' },
  { key: 'synopsis', label: 'Synopsis', kind: 'longtext', example: 'A short summary of the story.' },
  { key: 'director', label: 'Director', kind: 'text', example: 'Director name' },
  { key: 'cast', label: 'Cast', kind: 'cast', example: 'One per line: Actor Name - Character' },
  { key: 'producer', label: 'Producer', kind: 'text', example: 'Producer name' },
  { key: 'musicDirector', label: 'Music director', kind: 'text', example: 'Composer name' },
  { key: 'productionHouse', label: 'Production house', kind: 'text', example: 'Studio name' },
];

export const SHEETS = { movie: 'Movie', ratings: 'Ratings', videos: 'Videos', watch: 'Watch', help: 'Instructions' } as const;

export const RATINGS_COLUMNS = ['Source', 'Score', 'Out of', 'Votes', 'Link', 'As of date'] as const;
export const VIDEOS_COLUMNS = ['Type', 'Label', 'YouTube link'] as const;
export const WATCH_COLUMNS = ['Kind', 'Platform', 'Link', 'Available from'] as const;

/** Rows whose first cell starts with this marker are examples and are skipped by the parser. */
export const EXAMPLE_MARKER = 'e.g.';

const INSTRUCTIONS = [
  ['How to fill this template (one movie per file)'],
  [''],
  ['1. Movie sheet: fill the "Value" column. Fields marked * are required. The "Example" column is only a guide.'],
  ['2. Lists (languages, genres, alternate titles): separate with commas.'],
  ['3. Cast: one person per line (Alt+Enter in a cell) as "Actor Name - Character".'],
  ['4. Dates: YYYY-MM-DD, DD/MM/YYYY or "15 Jan 2027".'],
  ['5. Ratings / Videos / Watch sheets: one row per item below the header. Rows starting with "e.g." are ignored.'],
  ['6. Videos: Type is one of trailer, teaser, song, other. Link must be a YouTube video link.'],
  ['7. Watch: Kind is "theatre_tickets" (e.g. BookMyShow) or "ott" (e.g. Netflix).'],
  ['8. Re-uploading for an existing movie: empty cells keep the current value; any rows in a sheet replace that sheet\'s rows.'],
  ['9. Images and paid placements are added in the admin screen, not here.'],
];

/** Builds the downloadable CinePulze movie template. */
export function buildTemplate(): Uint8Array<ArrayBuffer> {
  const wb = utils.book_new();
  const movie = utils.aoa_to_sheet([
    ['Field', 'Value', 'Example'],
    ...MOVIE_FIELDS.map((f) => [f.required ? `${f.label} *` : f.label, '', f.example]),
  ]);
  movie['!cols'] = [{ wch: 22 }, { wch: 50 }, { wch: 45 }];
  utils.book_append_sheet(wb, movie, SHEETS.movie);

  const ratings = utils.aoa_to_sheet([[...RATINGS_COLUMNS], [`${EXAMPLE_MARKER} IMDb`, 8.1, 10, 1200, 'https://www.imdb.com/title/tt0000000/', '2027-01-20']]);
  ratings['!cols'] = [{ wch: 18 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 45 }, { wch: 12 }];
  utils.book_append_sheet(wb, ratings, SHEETS.ratings);

  const videos = utils.aoa_to_sheet([[...VIDEOS_COLUMNS], [`${EXAMPLE_MARKER} trailer`, 'Official Trailer', 'https://www.youtube.com/watch?v=XXXXXXXXXXX']]);
  videos['!cols'] = [{ wch: 14 }, { wch: 30 }, { wch: 50 }];
  utils.book_append_sheet(wb, videos, SHEETS.videos);

  const watch = utils.aoa_to_sheet([[...WATCH_COLUMNS], [`${EXAMPLE_MARKER} ott`, 'Prime Video', 'https://www.primevideo.com/detail/xxxx', '2027-03-01']]);
  watch['!cols'] = [{ wch: 18 }, { wch: 18 }, { wch: 50 }, { wch: 14 }];
  utils.book_append_sheet(wb, watch, SHEETS.watch);

  utils.book_append_sheet(wb, utils.aoa_to_sheet(INSTRUCTIONS), SHEETS.help);
  return new Uint8Array(write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
