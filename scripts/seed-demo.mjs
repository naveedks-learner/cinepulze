// Generates DEMO seed data: 7 published movies with generated (non-copyrighted) artwork.
// Usage: node scripts/seed-demo.mjs <outDir>
//   → <outDir>/seed.sql      (run with: npx wrangler d1 execute DB --remote --env test --file <outDir>/seed.sql)
//   → <outDir>/r2/<key>      (upload each to the MEDIA bucket under the same key)
// Re-runnable: it deletes the same fixed movie IDs first. Never run against production.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const out = process.argv[2];
if (!out) throw new Error('usage: node scripts/seed-demo.mjs <outDir>');

const NOW = new Date().toISOString();
const DAY = 86_400_000;
const iso = (offsetDays) => new Date(Date.now() + offsetDays * DAY).toISOString();
const date = (offsetDays) => iso(offsetDays).slice(0, 10);
const id = (n, kind = 0) => `d0000000-0000-4000-8${String(kind).padStart(3, '0')}-${String(n).padStart(12, '0')}`;
const SAMPLE_VIDEO = 'aqz-KE-bpKQ'; // Big Buck Bunny (Blender Foundation, CC-BY) — placeholder trailer
const BMS = 'https://in.bookmyshow.com/explore/movies-bengaluru';

const MOVIES = [
  {
    slug: 'avengers-doomsday', title: 'Avengers: Doomsday', alt: ['Avengers 5'], languages: ['English', 'Hindi', 'Tamil', 'Telugu'],
    release: date(4), cert: 'UA', runtime: 165, genres: ['Action', 'Sci-Fi', 'Adventure'],
    synopsis: 'Earth\'s mightiest heroes reunite against Victor von Doom, whose plan threatens every reality at once.',
    director: 'Russo Brothers', cast: [{ name: 'Robert Downey Jr.', role: 'Victor von Doom' }, { name: 'Chris Hemsworth', role: 'Thor' }],
    producer: 'Kevin Feige', music: 'Alan Silvestri', house: 'Marvel Studios',
    ratings: [], watch: [{ kind: 'theatre_tickets', platform: 'BookMyShow', url: BMS, from: date(4) }],
    colors: ['#0b3d1e', '#0a0a0a'], promoted: true, featured: true,
  },
  {
    slug: 'eetha', title: 'Eetha', alt: ['ಈತ'], languages: ['Kannada', 'Hindi'],
    release: date(-16), cert: 'UA', runtime: 152, genres: ['Drama', 'Period'],
    synopsis: 'A spirited village performer in 1950s Karnataka fights to keep her family\'s travelling theatre alive.',
    director: 'Rishab Rao', cast: [{ name: 'Rashmika Mandanna', role: 'Eetha' }, { name: 'Achyuth Kumar' }],
    producer: 'Hombale Demo', music: 'B. Ajaneesh Loknath', house: 'CinePulze Demo Studios',
    ratings: [{ source: 'BookMyShow', score: 9.4, scale: 10, votes: 53900, url: BMS }, { source: 'IMDb', score: 8.3, scale: 10, votes: 12400, url: 'https://www.imdb.com/' }],
    watch: [{ kind: 'theatre_tickets', platform: 'BookMyShow', url: BMS }],
    colors: ['#7a1f12', '#e0a526'], featured: true, gallery: 2,
  },
  {
    slug: 'hubballi-hunters', title: 'Hubballi Hunters', alt: ['ಹುಬ್ಬಳ್ಳಿ ಹಂಟರ್ಸ್'], languages: ['Kannada'],
    release: date(-9), cert: 'U', runtime: 138, genres: ['Comedy', 'Action'],
    synopsis: 'Four friends from Hubballi stumble into a treasure hunt that the whole city soon wants a piece of.',
    director: 'Tharun Kishore', cast: [{ name: 'Rakshit Shetty' }, { name: 'Raj B. Shetty' }],
    producer: 'Paramvah Demo', music: 'Charan Raj', house: 'CinePulze Demo Studios',
    ratings: [{ source: 'BookMyShow', score: 9.5, scale: 10, votes: 1300, url: BMS }],
    watch: [{ kind: 'theatre_tickets', platform: 'BookMyShow', url: BMS }],
    colors: ['#1d3f8f', '#f2c418'], promoted: true,
  },
  {
    slug: 'dune-part-three', title: 'Dune: Part Three', alt: ['Dune Messiah'], languages: ['English'],
    release: date(4), cert: 'UA', runtime: 170, genres: ['Sci-Fi', 'Epic'],
    synopsis: 'Years after the holy war, Paul Atreides must face the empire he built — and the prophecy he could not escape.',
    director: 'Denis Villeneuve', cast: [{ name: 'Timothée Chalamet', role: 'Paul Atreides' }, { name: 'Zendaya', role: 'Chani' }],
    producer: 'Mary Parent', music: 'Hans Zimmer', house: 'Legendary Pictures',
    ratings: [], watch: [{ kind: 'theatre_tickets', platform: 'BookMyShow', url: BMS, from: date(4) }],
    colors: ['#c98a3c', '#f4e3c3'], featured: true,
  },
  {
    slug: 'ramayana', title: 'Ramayana', alt: ['रामायण', 'Ramayana Part 1'], languages: ['Hindi', 'Kannada', 'Tamil', 'Telugu'],
    release: date(-45), cert: 'U', runtime: 175, genres: ['Mythology', 'Epic', 'Drama'],
    synopsis: 'The timeless tale of Rama, Sita and Ravana, retold on an epic scale.',
    director: 'Nitesh Tiwari', cast: [{ name: 'Ranbir Kapoor', role: 'Rama' }, { name: 'Yash', role: 'Ravana' }, { name: 'Sai Pallavi', role: 'Sita' }],
    producer: 'Namit Malhotra', music: 'A. R. Rahman & Hans Zimmer', house: 'Prime Focus Studios',
    ratings: [{ source: 'BookMyShow', score: 9.1, scale: 10, votes: 608000, url: BMS }, { source: 'Rotten Tomatoes', score: 88, scale: 100, url: 'https://www.rottentomatoes.com/' }],
    watch: [{ kind: 'theatre_tickets', platform: 'BookMyShow', url: BMS }, { kind: 'ott', platform: 'Netflix', url: 'https://www.netflix.com/', from: date(20) }],
    colors: ['#5a1407', '#f08a24'], featured: true, gallery: 2,
  },
  {
    slug: 'malenadu-diaries', title: 'Malenadu Diaries', alt: ['ಮಲೆನಾಡು ಡೈರೀಸ್'], languages: ['Kannada'],
    release: date(-90), cert: 'U', runtime: 128, genres: ['Romance', 'Drama'],
    synopsis: 'Monsoon letters between a schoolteacher in Sakleshpur and a stranger who answers them. (Demo title.)',
    director: 'Demo Director', cast: [{ name: 'Demo Actor One' }, { name: 'Demo Actor Two' }],
    producer: 'Demo Producer', music: 'Demo Composer', house: 'CinePulze Demo Studios',
    ratings: [{ source: 'IMDb', score: 7.9, scale: 10, votes: 4200, url: 'https://www.imdb.com/' }],
    watch: [{ kind: 'ott', platform: 'Prime Video', url: 'https://www.primevideo.com/', from: date(-30) }],
    colors: ['#0f4d3a', '#9ad1a3'],
  },
  {
    slug: 'kaveri-express', title: 'Kaveri Express', alt: ['ಕಾವೇರಿ ಎಕ್ಸ್‌ಪ್ರೆಸ್'], languages: ['Kannada', 'Tamil'],
    release: date(25), cert: 'UA', runtime: 141, genres: ['Thriller'],
    synopsis: 'One night train from Mysuru to Chennai, eleven passengers and one missing briefcase. (Demo title.)',
    director: 'Demo Director', cast: [{ name: 'Demo Actor Three' }],
    producer: 'Demo Producer', music: 'Demo Composer', house: 'CinePulze Demo Studios',
    ratings: [], watch: [],
    colors: ['#1a1a2e', '#e94560'],
  },
];

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function wrap(title, max) {
  const words = title.split(' ');
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (cur && (cur + ' ' + w).length > max) lines.push(w);
    else lines[lines.length - 1] = cur ? `${cur} ${w}` : w;
  }
  return lines;
}

function artSvg(m, w, h, variant) {
  const [c1, c2] = m.colors;
  const big = variant === 'poster' ? 120 : variant === 'hero' ? 150 : 90;
  const lines = wrap(m.title.toUpperCase(), variant === 'poster' ? 10 : 18);
  const startY = (variant === 'poster' ? h * 0.62 : h * 0.55) - ((lines.length - 1) * big) / 2;
  const sub = `${m.languages.join(' · ')}  |  ${m.genres.join(' · ')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="${variant === 'poster' ? 0 : 1}" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <radialGradient id="r" cx="0.5" cy="0.35" r="0.6"><stop offset="0" stop-color="#fff" stop-opacity="0.25"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <rect width="100%" height="100%" fill="url(#r)"/>
  ${variant === 'gallery' ? `<circle cx="${w * 0.75}" cy="${h * 0.3}" r="${h * 0.22}" fill="#fff" opacity="0.12"/>` : ''}
  ${lines.map((l, i) => `<text x="50%" y="${startY + i * big}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="${big}" fill="#fff" stroke="#000" stroke-opacity="0.35" stroke-width="3">${esc(l)}</text>`).join('\n  ')}
  <text x="50%" y="${startY + lines.length * big + 10}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${Math.round(big * 0.3)}" fill="#fff" opacity="0.9">${esc(sub)}</text>
  <text x="50%" y="${h - 40}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="26" fill="#fff" opacity="0.6">DEMO ARTWORK · CINEPULZE</text>
</svg>`;
}

async function makeImage(m, variant, w, h) {
  const orig = await sharp(Buffer.from(artSvg(m, w, h, variant))).webp({ quality: 85 }).toBuffer();
  // Same layout as src/lib/images/layout.ts watermarkLayout: 12% width (min 60), 2.5% margin, 0.9 opacity.
  const lw = Math.max(60, Math.round(w * 0.12));
  const margin = Math.round(w * 0.025);
  const mark = await sharp('public/logo-mark.png').resize({ width: lw }).ensureAlpha().png().toBuffer();
  const faded = await sharp(mark).composite([{ input: Buffer.from([255, 255, 255, 230]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: 'dest-in' }]).png().toBuffer();
  const wm = await sharp(orig).composite([{ input: faded, left: margin, top: margin }]).webp({ quality: 85 }).toBuffer();
  return { orig, wm };
}

function put(key, buf) {
  const p = join(out, 'r2', key);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
}

const sql = [];
const ids = MOVIES.map((_, i) => id(i + 1));
const inList = ids.map(q).join(',');
sql.push(`DELETE FROM movies_fts WHERE movie_id IN (${inList});`, `DELETE FROM titles_trgm WHERE movie_id IN (${inList});`);
for (const t of ['placements', 'images', 'ratings', 'videos', 'watch_options', 'field_sources']) sql.push(`DELETE FROM ${t} WHERE movie_id IN (${inList});`);
sql.push(`DELETE FROM movies WHERE id IN (${inList});`);

let k = 0;
for (const [i, m] of MOVIES.entries()) {
  const mid = ids[i];
  sql.push(`INSERT INTO movies (id, slug, title, alternate_titles, languages, release_date, certificate, runtime_minutes, genres, synopsis, director, cast_members, producer, music_director, production_house, status, display_order, created_at, updated_at, published_at) VALUES (${[
    mid, m.slug, m.title, JSON.stringify(m.alt), JSON.stringify(m.languages), m.release, m.cert, m.runtime, JSON.stringify(m.genres), m.synopsis,
    m.director, JSON.stringify(m.cast), m.producer, m.music, m.house, 'published', 0, NOW, NOW, NOW,
  ].map(q).join(',')});`);
  m.ratings.forEach((r, s) => sql.push(`INSERT INTO ratings (id, movie_id, source, score, scale, vote_count, url, as_of_date, sort) VALUES (${[id(++k, 1), mid, r.source, r.score, r.scale, r.votes ?? null, r.url, date(0), s].map(q).join(',')});`));
  sql.push(`INSERT INTO videos (id, movie_id, type, label, youtube_id, sort) VALUES (${[id(++k, 2), mid, 'trailer', 'Sample trailer (placeholder)', SAMPLE_VIDEO, 0].map(q).join(',')});`);
  m.watch.forEach((w, s) => sql.push(`INSERT INTO watch_options (id, movie_id, kind, platform, url, available_from, sort) VALUES (${[id(++k, 3), mid, w.kind, w.platform, w.url, w.from ?? null, s].map(q).join(',')});`));

  const imgs = [['poster', 1000, 1500], ['hero', 1920, 1080], ...Array.from({ length: m.gallery ?? 0 }, () => ['gallery', 1600, 900])];
  for (const [s, [role, w, h]] of imgs.entries()) {
    const iid = id(++k, 4);
    const { orig, wm } = await makeImage(m, role, w, h);
    const ko = `movies/${mid}/${iid}-orig.webp`;
    const kw = `movies/${mid}/${iid}-wm.webp`;
    put(ko, orig);
    put(kw, wm);
    sql.push(`INSERT INTO images (id, movie_id, role, key_original, key_watermarked, width, height, alt_text, sort, created_at) VALUES (${[iid, mid, role, ko, kw, w, h, `${m.title} ${role}`, s, NOW].map(q).join(',')});`);
  }

  if (m.promoted) sql.push(`INSERT INTO placements (id, movie_id, type, start_at, end_at, notes, created_by, created_at) VALUES (${[id(++k, 5), mid, 'promoted', iso(-1), iso(60), 'Demo seed', 'seed@cinepulze', NOW].map(q).join(',')});`);
  if (m.featured) sql.push(`INSERT INTO placements (id, movie_id, type, start_at, end_at, notes, created_by, created_at) VALUES (${[id(++k, 5), mid, 'featured_hero', iso(-1), iso(60), 'Demo seed', 'seed@cinepulze', NOW].map(q).join(',')});`);

  // Mirrors src/lib/search.ts reindexMovie for a published movie.
  const people = [m.director, m.producer, m.music, m.house, ...m.cast.flatMap((c) => [c.name, c.role])].filter(Boolean).join(' ');
  sql.push(`INSERT INTO movies_fts (movie_id, title, alternate_titles, people, genres, languages, synopsis) VALUES (${[mid, m.title, m.alt.join(' '), people, m.genres.join(' '), m.languages.join(' '), m.synopsis].map(q).join(',')});`);
  sql.push(`INSERT INTO titles_trgm (movie_id, titles) VALUES (${[mid, [m.title, ...m.alt].join(' | ')].map(q).join(',')});`);
}
sql.push(`INSERT INTO audit_log (id, actor_email, action, entity, entity_id, summary, created_at) VALUES (${[id(++k, 6), 'seed@cinepulze', 'seed', 'movie', '-', `Seeded ${MOVIES.length} demo movies`, NOW].map(q).join(',')});`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'seed.sql'), sql.join('\n') + '\n');
console.log(`wrote ${sql.length} statements and ${k} rows; images under ${join(out, 'r2')}`);
