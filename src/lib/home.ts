import { isLive, type Placement } from './db/placements';
import type { ImageRole, Movie, MovieImage, RatingInput } from './domain/types';

export type CarouselSlide = { imageUrl: string; href: string; alt: string; kind: 'featured' | 'sponsored'; external?: boolean };
export type CardMovie = Movie & { promoted: boolean };
export type HomeRow = { title: string; movies: CardMovie[] };

export const imageUrl = (img: MovieImage) => `/img/${img.keyWatermarked}`;

/** First image matching the earliest role in `roles` (images are already sorted). */
export function imageFor(m: Movie, roles: ImageRole[]): MovieImage | undefined {
  for (const r of roles) {
    const found = m.images.find((i) => i.role === r);
    if (found) return found;
  }
  return undefined;
}

/** Calendar date in India (YYYY-MM-DD). */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function formatCount(n: number): string {
  const units: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, s] of units) {
    if (n >= v) return `${(Math.round((n / v) * 10) / 10).toString()}${s}`;
  }
  return String(n);
}

const RATING_PRIORITY = ['bookmyshow', 'imdb', 'rotten tomatoes', 'critics'];

export function primaryRating(m: Movie): RatingInput | undefined {
  for (const p of RATING_PRIORITY) {
    const r = m.ratings.find((x) => x.source.toLowerCase() === p);
    if (r) return r;
  }
  return m.ratings[0];
}

export function formatScore(r: RatingInput): string {
  const score = Number.isInteger(r.score) ? r.score : Math.round(r.score * 10) / 10;
  return r.scale === 100 ? `${score}%` : `${score}/${r.scale}`;
}

function ottAvailable(m: Movie, today: string): boolean {
  return m.watchOptions.some((w) => w.kind === 'ott' && (!w.availableFrom || w.availableFrom <= today));
}

/**
 * Home page model: carousel slides from live featured placements, and rows:
 * Promoted · Now Showing · Streaming Now · Coming Soon · More Movies (empty rows omitted).
 * Within each row promoted movies come first, then display order, then newest release.
 */
export function buildHomeRows(movies: Movie[], live: Placement[], today: string, now: Date = new Date()): { carousel: CarouselSlide[]; rows: HomeRow[] } {
  const current = live.filter((p) => isLive(p, now));
  const promotedIds = new Set(current.filter((p) => p.type === 'promoted').map((p) => p.movieId));
  const featuredIds = new Set(current.filter((p) => p.type === 'featured_hero').map((p) => p.movieId));

  const cards: CardMovie[] = movies.map((m) => ({ ...m, promoted: promotedIds.has(m.id) }));
  const sort = (xs: CardMovie[]) =>
    [...xs].sort((a, b) =>
      Number(b.promoted) - Number(a.promoted) ||
      b.displayOrder - a.displayOrder ||
      (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '') ||
      a.title.localeCompare(b.title));

  const carousel: CarouselSlide[] = sort(cards.filter((m) => featuredIds.has(m.id))).flatMap((m) => {
    const hero = imageFor(m, ['hero']);
    return hero ? [{ imageUrl: imageUrl(hero), href: `/movie/${m.slug}`, alt: m.title, kind: 'featured' as const }] : [];
  });

  const streaming: CardMovie[] = [];
  const nowShowing: CardMovie[] = [];
  const comingSoon: CardMovie[] = [];
  const other: CardMovie[] = [];
  for (const m of cards) {
    if (ottAvailable(m, today)) streaming.push(m);
    else if (m.releaseDate && m.releaseDate > today) comingSoon.push(m);
    else if (m.releaseDate && m.watchOptions.some((w) => w.kind === 'theatre_tickets')) nowShowing.push(m);
    else other.push(m);
  }

  const rows: HomeRow[] = [
    { title: 'Promoted', movies: sort(cards.filter((m) => m.promoted)) },
    { title: 'Now Showing', movies: sort(nowShowing) },
    { title: 'Streaming Now', movies: sort(streaming) },
    { title: 'Coming Soon', movies: [...comingSoon].sort((a, b) => Number(b.promoted) - Number(a.promoted) || (a.releaseDate ?? '').localeCompare(b.releaseDate ?? '')) },
    { title: 'More Movies', movies: sort(other) },
  ];
  return { carousel, rows: rows.filter((r) => r.movies.length > 0) };
}
