import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { makeWorkbook, validMovieSheets } from '../tests/helpers/workbook';

export const FIXTURES = join(process.cwd(), 'e2e', '.fixtures');

export async function buildFixtures(title: string) {
  mkdirSync(FIXTURES, { recursive: true });
  const s = validMovieSheets();
  s.Movie = s.Movie!.map((r) => (r[0] === 'Title *' ? ['Title *', title] : r));
  const good = join(FIXTURES, 'movie.xlsx');
  writeFileSync(good, Buffer.from(makeWorkbook(s)));

  const bad = validMovieSheets();
  bad.Movie = bad.Movie!.map((r) => (r[0] === 'Title *' ? ['Title *', title] : r));
  bad.Videos = [['Type', 'Label', 'YouTube link'], ['trailer', 'x', 'https://vimeo.com/123']];
  const badPath = join(FIXTURES, 'bad.xlsx');
  writeFileSync(badPath, Buffer.from(makeWorkbook(bad)));

  const blankDirector = validMovieSheets();
  blankDirector.Movie = blankDirector.Movie!.map((r) => (r[0] === 'Title *' ? ['Title *', title] : r[0] === 'Director' ? ['Director', ''] : r));
  const blankPath = join(FIXTURES, 'blank-director.xlsx');
  writeFileSync(blankPath, Buffer.from(makeWorkbook(blankDirector)));

  const poster = join(FIXTURES, 'poster.png');
  await sharp({ create: { width: 1000, height: 1500, channels: 3, background: '#3355aa' } }).png().toFile(poster);
  const hero = join(FIXTURES, 'hero.jpg');
  await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#aa5533' } }).jpeg().toFile(hero);
  const huge = join(FIXTURES, 'huge.png');
  writeFileSync(huge, Buffer.alloc(11 * 1024 * 1024, 1));
  return { good, badPath, blankPath, poster, hero, huge };
}
