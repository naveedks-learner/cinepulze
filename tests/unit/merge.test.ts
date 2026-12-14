import { describe, expect, it } from 'vitest';
import type { MovieInput } from '../../src/lib/domain/types';
import type { ParsedMovie } from '../../src/lib/excel/parse';
import { mergeImport } from '../../src/lib/excel/merge';

const existing: MovieInput = {
  title: 'Eetha', alternateTitles: [], languages: ['Kannada'], genres: ['Drama'], cast: [],
  director: 'A', synopsis: 'old',
  ratings: [
    { source: 'IMDb', score: 8, scale: 10 },
    { source: 'BookMyShow', score: 9, scale: 10 },
    { source: 'RT', score: 90, scale: 100 },
  ],
  videos: [{ type: 'trailer', label: 'Old', youtubeUrl: 'https://youtu.be/aaaaaaaaaaa' }],
  watchOptions: [],
};

function parsed(input: Partial<MovieInput>, sections: ParsedMovie['sectionsWithRows'] = new Set()): ParsedMovie {
  const present = new Set(Object.keys(input).filter((k) => !['ratings', 'videos', 'watchOptions'].includes(k))) as ParsedMovie['presentFields'];
  return { input, presentFields: present, sectionsWithRows: sections };
}

describe('mergeImport', () => {
  it('blank cell keeps existing value', () => {
    const { next, changes } = mergeImport(existing, parsed({ title: 'Eetha', languages: ['Kannada'] }));
    expect(next.director).toBe('A');
    expect(changes.find((c) => c.field === 'director')).toBeUndefined();
  });

  it('filled cell overwrites', () => {
    const { next, changes } = mergeImport(existing, parsed({ title: 'Eetha', languages: ['Kannada'], synopsis: 'new' }));
    expect(next.synopsis).toBe('new');
    expect(changes).toContainEqual({ field: 'synopsis', before: 'old', after: 'new' });
  });

  it('unchanged filled cell produces no change entry', () => {
    const { changes } = mergeImport(existing, parsed({ title: 'Eetha', languages: ['Kannada'] }));
    expect(changes).toEqual([]);
  });

  it('rows replace only when section present', () => {
    const newVideos = [{ type: 'teaser' as const, label: 'New', youtubeUrl: 'https://youtu.be/bbbbbbbbbbb' }];
    const { next, changes } = mergeImport(existing, parsed({ title: 'Eetha', languages: ['Kannada'], videos: newVideos }, new Set(['videos'])));
    expect(next.ratings).toHaveLength(3);
    expect(next.videos).toEqual(newVideos);
    expect(changes.map((c) => c.field)).toEqual(['videos']);
  });

  it('new movie lists every non-empty field', () => {
    const { next, changes } = mergeImport(null, parsed({ title: 'New', languages: ['Tamil'] }));
    expect(next).toMatchObject({ title: 'New', languages: ['Tamil'], alternateTitles: [], genres: [], cast: [], ratings: [], videos: [], watchOptions: [] });
    expect(changes).toEqual([
      { field: 'title', before: undefined, after: 'New' },
      { field: 'languages', before: undefined, after: ['Tamil'] },
    ]);
  });
});
