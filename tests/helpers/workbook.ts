import { utils, write } from 'xlsx';

/** Builds an in-memory .xlsx from { sheetName: rows[][] }. */
export function makeWorkbook(sheets: Record<string, unknown[][]>): ArrayBuffer {
  const wb = utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), name);
  }
  const out = write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
}

export const MOVIE_HEADER = ['Field', 'Value'];
export const RATINGS_HEADER = ['Source', 'Score', 'Out of', 'Votes', 'Link', 'As of date'];
export const VIDEOS_HEADER = ['Type', 'Label', 'YouTube link'];
export const WATCH_HEADER = ['Kind', 'Platform', 'Link', 'Available from'];

/** A complete, valid movie workbook; pass overrides to replace whole sheets. */
export function validMovieSheets(overrides: Record<string, unknown[][]> = {}): Record<string, unknown[][]> {
  return {
    Movie: [
      MOVIE_HEADER,
      ['Title *', 'Eetha'],
      ['Alternate titles', 'ಈತ, Eeta'],
      ['Languages *', 'Kannada, Hindi'],
      ['Release date', '2027-01-01'],
      ['Certificate', 'UA'],
      ['Runtime (minutes)', 142],
      ['Genres', 'Drama, Period'],
      ['Synopsis', 'A story.'],
      ['Director', 'Some Director'],
      ['Cast', 'Rashmika Mandanna - Eetha\nSomeone Else'],
      ['Producer', 'P'],
      ['Music director', 'M'],
      ['Production house', 'PH'],
    ],
    Ratings: [
      RATINGS_HEADER,
      ['BookMyShow', 9.4, 10, '53.9K', 'https://in.bookmyshow.com/x', ''],
      ['IMDb', 8.1, 10, 1200, 'https://www.imdb.com/title/tt1', '2026-12-01'],
    ],
    Videos: [VIDEOS_HEADER, ['trailer', 'Official trailer', 'https://youtu.be/dQw4w9WgXcQ']],
    Watch: [WATCH_HEADER, ['ott', 'Prime Video', 'https://www.primevideo.com/x', '2027-02-01']],
    ...overrides,
  };
}
