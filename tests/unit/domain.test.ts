import { describe, expect, it } from 'vitest';
import { MovieInputSchema } from '../../src/lib/domain/schemas';
import { slugify } from '../../src/lib/domain/slug';
import { parseYouTubeId, safeHttpUrl } from '../../src/lib/domain/urls';

const base = {
  title: 'Eetha', alternateTitles: [], languages: ['Kannada'], genres: [], cast: [],
  ratings: [], videos: [], watchOptions: [],
};

describe('slugify', () => {
  it('appends year and normalises', () => {
    expect(slugify('Hubballi Hunters', '2026')).toBe('hubballi-hunters-2026');
    expect(slugify('  Dune: Part Three ')).toBe('dune-part-three');
  });
  it('strips diacritics', () => {
    expect(slugify('Amélie')).toBe('amelie');
  });
  it('slugify non-latin falls back', () => {
    expect(slugify('పుష్ప')).toMatch(/^movie-[a-z0-9]{6}$/);
  });
});

describe('safeHttpUrl', () => {
  it('rejects non-http schemes', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('not a url')).toBeNull();
  });
  it('accepts https and trims', () => {
    expect(safeHttpUrl(' https://in.bookmyshow.com/x ')).toBe('https://in.bookmyshow.com/x');
  });
});

describe('parseYouTubeId', () => {
  it('handles common forms', () => {
    expect(parseYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=3')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(parseYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('rejects other hosts and bad ids', () => {
    expect(parseYouTubeId('https://evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeId('https://youtu.be/short')).toBeNull();
  });
});

describe('MovieInputSchema', () => {
  it('requires title and at least one language', () => {
    const r = MovieInputSchema.safeParse({ ...base, title: '', languages: [] });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    expect(paths).toContain('title');
    expect(paths).toContain('languages');
  });
  it('rejects bad youtube and unsafe urls', () => {
    const r = MovieInputSchema.safeParse({
      ...base,
      videos: [{ type: 'trailer', label: 'T', youtubeUrl: 'https://vimeo.com/1' }],
      watchOptions: [{ kind: 'ott', platform: 'X', url: 'javascript:alert(1)' }],
    });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    expect(paths).toContain('videos.0.youtubeUrl');
    expect(paths).toContain('watchOptions.0.url');
  });
  it('accepts a valid movie', () => {
    const r = MovieInputSchema.safeParse({
      ...base,
      releaseDate: '2027-01-01',
      ratings: [{ source: 'IMDb', score: 8.1, scale: 10, voteCount: 1200, url: 'https://imdb.com/x' }],
      videos: [{ type: 'trailer', label: 'Official trailer', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' }],
    });
    expect(r.success).toBe(true);
  });
  it('rejects impossible dates and scores above scale', () => {
    const r = MovieInputSchema.safeParse({
      ...base, releaseDate: '2027-02-30',
      ratings: [{ source: 'IMDb', score: 11, scale: 10 }],
    });
    expect(r.success).toBe(false);
  });
});
