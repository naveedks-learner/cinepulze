import { expect, request as pwRequest, test, type APIRequestContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { buildFixtures } from './fixtures';

const BASE = 'http://localhost:4402';
const STAMP = Date.now();
const TITLE = `Public E2E ${STAMP}`;
const DRAFT = `Draft E2E ${STAMP}`;
let slug = '';
let draftSlug = '';

async function admin(): Promise<APIRequestContext> {
  return pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { 'x-dev-user': 'karan@example.com', Origin: BASE } });
}

async function importMovie(api: APIRequestContext, title: string, file: string): Promise<{ id: string; slug: string }> {
  const buf = readFileSync(file);
  const res = await api.post('/api/admin/import?mode=commit', {
    multipart: { file: { name: 'movie.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf }, createNew: '1' },
  });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

test.beforeAll(async () => {
  const api = await admin();
  const f = await buildFixtures(TITLE);
  const m = await importMovie(api, TITLE, f.good);
  slug = m.slug;
  for (const [path, role, w, h, mime] of [[f.poster, 'poster', 1000, 1500, 'image/png'], [f.hero, 'hero', 1920, 1080, 'image/jpeg']] as const) {
    const bytes = readFileSync(path);
    const res = await api.post(`/api/admin/movies/${m.id}/images`, {
      multipart: {
        meta: JSON.stringify([{ role, alt: `${role} alt`, sort: 0, width: w, height: h }]),
        original_0: { name: 'a', mimeType: mime, buffer: bytes },
        watermarked_0: { name: 'a', mimeType: mime, buffer: bytes },
      },
    });
    expect(res.status(), await res.text()).toBe(201);
  }
  expect((await api.post(`/api/admin/movies/${m.id}/status`, { data: { status: 'published' } })).status()).toBe(200);
  const start = new Date(Date.now() - 3600_000).toISOString();
  const end = new Date(Date.now() + 7 * 86_400_000).toISOString();
  for (const type of ['promoted', 'featured_hero']) {
    const res = await api.post('/api/admin/placements', { data: { movieId: m.id, type, startAt: start, endAt: end } });
    expect(res.status(), await res.text()).toBe(201);
  }
  const fd = await buildFixtures(DRAFT);
  draftSlug = (await importMovie(api, DRAFT, fd.good)).slug;
});

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test.use({ extraHTTPHeaders: {} }); // public pages: no admin identity

test('home shows carousel, promoted ribbon and rating strip', async ({ page }) => {
  const errors = trackErrors(page);
  const res = await page.goto('/');
  expect(res?.headers()['cache-control']).toContain('s-maxage=60');
  await expect(page.locator(`.carousel a[href="/movie/${slug}"]`)).toHaveCount(1);
  const card = page.locator(`section[aria-labelledby="row-promoted"] a.card[href="/movie/${slug}"]`);
  await expect(card.locator('.ribbon')).toHaveText('PROMOTED');
  await expect(card.locator('.strip')).toContainText('9.4/10');
  await expect(card.locator('.strip')).toContainText('53.9K+ votes');
  await expect(page.locator('header img[alt="CinePulze"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('movie page renders details, click-to-play video, safe external links', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto(`/movie/${slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.locator('button[data-yt-id="dQw4w9WgXcQ"]')).toHaveCount(1);
  for (const a of await page.locator('a[target="_blank"]').all()) await expect(a).toHaveAttribute('rel', /noopener noreferrer/);
  await expect(page.getByText('Prime Video')).toBeVisible();
  const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() ?? '{}');
  expect(ld).toMatchObject({ '@type': 'Movie', name: TITLE });
  await page.locator('button[data-yt-id]').first().click();
  await expect(page.locator('iframe[src^="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toHaveCount(1);
  expect(errors.filter((e) => !/youtube|ytimg|googlevideo/i.test(e))).toEqual([]);
});

test('draft movie is 404 to the public', async ({ page }) => {
  const res = await page.goto(`/movie/${draftSlug}`);
  expect(res?.status()).toBe(404);
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});

test('admin pages cannot be reached anonymously through path-normalisation tricks', async () => {
  const anon = await pwRequest.newContext({ extraHTTPHeaders: {} });
  for (const p of ['/admin', '//admin', '/%2561dmin', '/%252561dmin', '//admin/movies/x', '/api//admin/template', '/x/../admin']) {
    const res = await anon.get(`${BASE}${p}`, { maxRedirects: 0 });
    const body = await res.text();
    expect(body, p).not.toContain(DRAFT);
    expect([403, 404], `${p} → ${res.status()}`).toContain(res.status());
  }
  await anon.dispose();
});

test('search and listing filters', async ({ page }) => {
  await page.goto(`/search?q=${encodeURIComponent(`E2E ${STAMP}`)}`);
  await expect(page.locator(`a.card[href="/movie/${slug}"]`)).toHaveCount(1);
  await expect(page.locator(`a.card[href="/movie/${draftSlug}"]`)).toHaveCount(0);
  await page.goto('/movies?lang=Kannada');
  await expect(page.locator(`a.card[href="/movie/${slug}"]`)).toHaveCount(1);
  await page.goto('/movies?lang=Tamil');
  await expect(page.locator(`a.card[href="/movie/${slug}"]`)).toHaveCount(0);
  await page.goto('/search?q=%22%3B%20DROP%20TABLE%20movies%3B%20--');
  await expect(page.getByText('No movies found')).toBeVisible();
});

test('admin preview shows a draft to a logged-in admin only', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-dev-user': 'karan@example.com' } });
  const p = await ctx.newPage();
  const res = await p.goto(`/movie/${draftSlug}?preview=1`);
  expect(res?.status()).toBe(200);
  expect(res?.headers()['cache-control']).toBe('no-store');
  await expect(p.getByText('Preview — this page is not public yet')).toBeVisible();
  await ctx.close();
});

for (const width of [360, 1440]) {
  test(`no horizontal page scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', `/movie/${slug}`, '/movies', '/search?q=e2e']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });
}
