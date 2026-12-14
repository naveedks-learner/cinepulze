import { describe, expect, it } from 'vitest';
import { utils, write } from 'xlsx';
import { parseMovieWorkbook } from '../../src/lib/excel/parse';
import { buildTemplate } from '../../src/lib/excel/template';
import { MOVIE_HEADER, RATINGS_HEADER, VIDEOS_HEADER, makeWorkbook, validMovieSheets } from '../helpers/workbook';

function parse(sheets: Record<string, unknown[][]>) {
  return parseMovieWorkbook(makeWorkbook(sheets));
}

describe('parseMovieWorkbook', () => {
  it('template example is ignored', () => {
    const r = parseMovieWorkbook(buildTemplate().buffer as ArrayBuffer);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.issues).toContainEqual({ sheet: 'Movie', field: 'title', message: 'Title is required' });
  });

  it('parses a full movie', () => {
    const r = parse(validMovieSheets());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.parsed.input;
    expect(m.title).toBe('Eetha');
    expect(m.languages).toEqual(['Kannada', 'Hindi']);
    expect(m.alternateTitles).toEqual(['ಈತ', 'Eeta']);
    expect(m.runtimeMinutes).toBe(142);
    expect(m.cast).toEqual([{ name: 'Rashmika Mandanna', role: 'Eetha' }, { name: 'Someone Else' }]);
    expect(m.ratings?.[0]).toMatchObject({ source: 'BookMyShow', score: 9.4, scale: 10, voteCount: 53900 });
    expect(m.videos?.[0]?.youtubeUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); // canonicalised
    expect(m.watchOptions?.[0]).toMatchObject({ kind: 'ott', platform: 'Prime Video', availableFrom: '2027-02-01' });
    expect([...r.parsed.sectionsWithRows].sort()).toEqual(['ratings', 'videos', 'watchOptions']);
  });

  it('parses excel serial and text dates', () => {
    for (const v of [46388, '1 Jan 2027', '01/01/2027', '2027-01-01', '1 January 2027']) {
      const sheets = validMovieSheets();
      sheets.Movie = sheets.Movie!.map((row) => (row[0] === 'Release date' ? ['Release date', v] : row));
      const r = parse(sheets);
      expect(r.ok, `value ${String(v)}`).toBe(true);
      if (r.ok) expect(r.parsed.input.releaseDate).toBe('2027-01-01');
    }
  });

  it('reads serial dates from 1904-date-system workbooks (older Mac Excel) without a 4-year shift', () => {
    const sheets = validMovieSheets();
    sheets.Movie = sheets.Movie!.map((row) => (row[0] === 'Release date' ? ['Release date', 46388 - 1462] : row));
    sheets.Watch = [sheets.Watch![0]!, ['ott', 'Prime Video', 'https://www.primevideo.com/x', 46419 - 1462]];
    const wb = utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) utils.book_append_sheet(wb, utils.aoa_to_sheet(rows), name);
    wb.Workbook = { ...(wb.Workbook ?? {}), WBProps: { date1904: true } };
    const r = parseMovieWorkbook(write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.parsed.input.releaseDate).toBe('2027-01-01');
    expect(r.parsed.input.watchOptions?.[0]?.availableFrom).toBe('2027-02-01');
  });

  it('reports an unparseable date', () => {
    const sheets = validMovieSheets();
    sheets.Movie = sheets.Movie!.map((row) => (row[0] === 'Release date' ? ['Release date', 'next friday'] : row));
    const r = parse(sheets);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toContainEqual(expect.objectContaining({ sheet: 'Movie', field: 'releaseDate' }));
  });

  it('ignores blank trailing rows', () => {
    const r = parse(validMovieSheets({
      Ratings: [RATINGS_HEADER, ['IMDb', 8, 10, '', '', ''], ['RT', 90, 100, '', '', ''], [], [null, null], ['', ''], [], []],
    }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.parsed.input.ratings).toHaveLength(2);
  });

  it('trims whitespace everywhere', () => {
    const r = parse(validMovieSheets({ Movie: [MOVIE_HEADER, ['  Title * ', '  Eetha  '], ['Languages *', ' Kannada ,  Hindi ']] }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.parsed.input.title).toBe('Eetha');
      expect(r.parsed.input.languages).toEqual(['Kannada', 'Hindi']);
    }
  });

  it('reports row-level errors', () => {
    const r = parse(validMovieSheets({
      Videos: [VIDEOS_HEADER, ['trailer', 'ok', 'https://youtu.be/dQw4w9WgXcQ'], ['teaser', 'bad', 'https://vimeo.com/1']],
    }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toContainEqual(expect.objectContaining({ sheet: 'Videos', row: 3, field: 'youtubeUrl' }));
  });

  it('blank cells are not present', () => {
    const sheets = validMovieSheets();
    sheets.Movie = sheets.Movie!.map((row) => (row[0] === 'Director' ? ['Director', ''] : row));
    const r = parse(sheets);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.parsed.presentFields.has('director')).toBe(false);
      expect(r.parsed.presentFields.has('title')).toBe(true);
    }
  });

  it('section without rows is not in sectionsWithRows', () => {
    const r = parse(validMovieSheets({ Videos: [VIDEOS_HEADER] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.parsed.sectionsWithRows.has('videos')).toBe(false);
  });

  it('missing Movie sheet is reported', () => {
    const r = parse({ Other: [['x']] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]?.message).toMatch(/Movie/);
  });

  it('rejects non-xlsx bytes', () => {
    const csv = new TextEncoder().encode('Title,Eetha\n');
    const r = parseMovieWorkbook(csv.buffer as ArrayBuffer);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]?.message).toBe('Not a valid .xlsx file');
  });
});
