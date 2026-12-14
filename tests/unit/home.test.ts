import { describe, expect, it } from 'vitest';
import type { Movie, MovieImage } from '../../src/lib/domain/types';
import type { Placement } from '../../src/lib/db/placements';
import { buildHomeRows, formatCount, imageFor, primaryRating, todayIST } from '../../src/lib/home';

const TODAY = '2027-01-10';
let n = 0;
function img(movieId: string, role: MovieImage['role']): MovieImage {
  const id = `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`;
  return { id, movieId, role, keyOriginal: `movies/${movieId}/${id}-orig.webp`, keyWatermarked: `movies/${movieId}/${id}-wm.webp`, width: 1, height: 1, altText: '', sort: n };
}
function movie(id: string, over: Partial<Movie> = {}): Movie {
  return {
    id, slug: id, status: 'published', displayOrder: 0, createdAt: '', updatedAt: '', title: id, alternateTitles: [], languages: ['Kannada'],
    genres: [], cast: [], ratings: [], videos: [], watchOptions: [], images: [img(id, 'poster')], ...over,
  };
}
const place = (movieId: string, type: Placement['type'], live = true): Placement => ({
  id: `p-${movieId}-${type}`, movieId, type,
  startAt: live ? '2027-01-01T00:00:00.000Z' : '2026-12-01T00:00:00.000Z',
  endAt: live ? '2027-02-01T00:00:00.000Z' : '2026-12-31T00:00:00.000Z',
});

const theatre = { kind: 'theatre_tickets' as const, platform: 'BookMyShow', url: 'https://in.bookmyshow.com/x' };
const ott = (from?: string) => ({ kind: 'ott' as const, platform: 'Netflix', url: 'https://netflix.com/x', ...(from ? { availableFrom: from } : {}) });

describe('buildHomeRows', () => {
  it('featured placement puts the hero image in the carousel', () => {
    const m = movie('feat', { images: [img('feat', 'poster'), img('feat', 'hero')] });
    const { carousel } = buildHomeRows([m], [place('feat', 'featured_hero')], TODAY, new Date('2027-01-10T06:00:00Z'));
    expect(carousel).toHaveLength(1);
    expect(carousel[0]).toMatchObject({ href: '/movie/feat', kind: 'featured', alt: 'feat' });
    expect(carousel[0]!.imageUrl).toMatch(/^\/img\/movies\/feat\/.+-wm\.webp$/);
  });

  it('expired promoted placement is not promoted', () => {
    const m = movie('old', { releaseDate: '2027-01-01', watchOptions: [theatre] });
    const { rows } = buildHomeRows([m], [place('old', 'promoted', false)], TODAY, new Date('2027-01-10T06:00:00Z'));
    expect(rows.find((r) => r.title === 'Promoted')).toBeUndefined();
    expect(rows.flatMap((r) => r.movies).every((x) => !x.promoted)).toBe(true);
  });

  it('classifies now showing, streaming, coming soon; promoted sorts first', () => {
    const movies = [
      movie('cinema', { releaseDate: '2027-01-05', watchOptions: [theatre] }),
      movie('cinema2', { releaseDate: '2027-01-08', watchOptions: [theatre] }),
      movie('stream', { releaseDate: '2026-10-01', watchOptions: [theatre, ott('2026-12-01')] }),
      movie('soon', { releaseDate: '2027-01-11' }),
      movie('ott-later', { releaseDate: '2027-01-02', watchOptions: [theatre, ott('2027-03-01')] }),
    ];
    const { rows } = buildHomeRows(movies, [place('cinema', 'promoted')], TODAY, new Date('2027-01-10T06:00:00Z'));
    const byTitle = Object.fromEntries(rows.map((r) => [r.title, r.movies.map((m) => m.id)]));
    expect(byTitle['Promoted']).toEqual(['cinema']);
    expect(byTitle['Now Showing']).toEqual(['cinema', 'cinema2', 'ott-later']);
    expect(byTitle['Streaming Now']).toEqual(['stream']);
    expect(byTitle['Coming Soon']).toEqual(['soon']);
    expect(rows.map((r) => r.title)).toEqual(['Promoted', 'Now Showing', 'Streaming Now', 'Coming Soon']);
  });

  it('movies with no dates or links land in a catch-all row; empty rows omitted', () => {
    const { rows } = buildHomeRows([movie('plain')], [], TODAY, new Date('2027-01-10T06:00:00Z'));
    expect(rows).toEqual([{ title: 'More Movies', movies: [expect.objectContaining({ id: 'plain', promoted: false })] }]);
  });
});

describe('helpers', () => {
  it('formatCount', () => {
    expect(formatCount(53900)).toBe('53.9K');
    expect(formatCount(1500000)).toBe('1.5M');
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1000)).toBe('1K');
    expect(formatCount(1_000_000_000)).toBe('1B');
  });
  it('primaryRating prefers BookMyShow, then IMDb', () => {
    const r = primaryRating(movie('r', { ratings: [{ source: 'IMDb', score: 8, scale: 10 }, { source: 'BookMyShow', score: 9.4, scale: 10 }] }));
    expect(r?.source).toBe('BookMyShow');
    expect(primaryRating(movie('x'))).toBeUndefined();
    expect(primaryRating(movie('y', { ratings: [{ source: 'Times', score: 4, scale: 5 }] }))?.source).toBe('Times');
  });
  it('imageFor falls back between roles', () => {
    const m = movie('f', { images: [img('f', 'gallery'), img('f', 'banner')] });
    expect(imageFor(m, ['poster', 'hero', 'banner', 'gallery'])?.role).toBe('banner');
    expect(imageFor(movie('none', { images: [] }), ['poster'])).toBeUndefined();
  });
  it('todayIST uses Asia/Kolkata date', () => {
    expect(todayIST(new Date('2027-01-10T19:00:00Z'))).toBe('2027-01-11');
    expect(todayIST(new Date('2027-01-10T10:00:00Z'))).toBe('2027-01-10');
  });
});
