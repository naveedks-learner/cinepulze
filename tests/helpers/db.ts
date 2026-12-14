import { env } from 'cloudflare:workers';
import type { MovieInput } from '../../src/lib/domain/types';

export function movieInput(overrides: Partial<MovieInput> = {}): MovieInput {
  return {
    title: 'Eetha', alternateTitles: [], languages: ['Kannada'], genres: ['Drama'], cast: [{ name: 'Rashmika Mandanna', role: 'Eetha' }],
    ratings: [{ source: 'IMDb', score: 8, scale: 10 }],
    videos: [{ type: 'trailer', label: 'Trailer', youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }],
    watchOptions: [],
    ...overrides,
  };
}

export async function addImage(movieId: string, role: 'hero' | 'banner' | 'poster' | 'gallery' = 'poster'): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO images (id, movie_id, role, key_original, key_watermarked, width, height, alt_text, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
  ).bind(id, movieId, role, `movies/${movieId}/${id}-orig.webp`, `movies/${movieId}/${id}-wm.webp`, 1000, 1500, '', 0, new Date().toISOString()).run();
  return id;
}
