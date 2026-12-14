import { expect, test } from '@playwright/test';
import { buildFixtures } from './fixtures';
import type { Page } from '@playwright/test';

/** Waits until every Astro island on the page has hydrated. */
async function hydrated(page: Page) {
  await page.waitForFunction(() => [...document.querySelectorAll('astro-island')].every((el) => !el.hasAttribute('ssr')));
}

const TITLE = `E2E Movie ${Date.now()}`;

test('admin: import, images, placement, publish, re-import', async ({ page }) => {
  const f = await buildFixtures(TITLE);
  const consoleErrors: string[] = [];
  // Expected 4xx responses (validation errors) are logged by the browser as resource errors; ignore those.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource: the server responded with a status of (4\d\d)/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  // 2. Broken file → row-level error, nothing saved
  await page.goto('/admin/movies/new');
  await hydrated(page);
  await page.locator('input[type=file]').setInputFiles(f.badPath);
  await expect(page.getByRole('alert')).toContainText('problem');
  await expect(page.getByRole('cell', { name: 'Videos' })).toBeVisible();
  await page.getByRole('button', { name: 'Upload a corrected file' }).click();

  // 1. Good file → preview → create draft → editor
  await page.locator('input[type=file]').setInputFiles(f.good);
  await expect(page.getByText('The file looks good')).toBeVisible();
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/admin\/movies\/[0-9a-f-]{36}\?imported=1/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(TITLE);
  const movieUrl = page.url().split('?')[0]!;

  // 4a. Publish without poster → error
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('A poster image is required')).toBeVisible();

  // 3. Images: oversize rejected inline; others watermarked, tagged, reordered, saved
  await page.getByRole('tab', { name: 'Images' }).click();
  await page.locator('input[type=file][accept^="image"]').setInputFiles([f.poster, f.hero, f.huge]);
  await expect(page.getByText(/huge\.png: larger than 10 MB/)).toBeVisible();
  await expect(page.locator('.thumb')).toHaveCount(2);
  await page.getByRole('button', { name: 'Save images' }).click();
  await expect(page.getByText(/Choose a tag \(Hero, Banner, Poster or Gallery\)/)).toBeVisible();
  await page.getByRole('group', { name: 'Tag for image 1' }).getByRole('button', { name: 'Poster' }).click();
  await page.getByRole('group', { name: 'Tag for image 2' }).getByRole('button', { name: 'Hero' }).click();
  await page.locator('.thumb').nth(1).getByRole('button', { name: 'Move earlier' }).click();
  await page.getByRole('button', { name: 'Save images' }).click();
  await expect(page.getByText('Images saved.')).toBeVisible({ timeout: 30_000 });

  await page.goto(movieUrl);
  await hydrated(page);
  await page.getByRole('tab', { name: 'Images' }).click();
  await expect(page.locator('.thumb')).toHaveCount(2);
  await expect(page.locator('.thumb').nth(0).getByRole('button', { name: 'Hero' })).toHaveAttribute('aria-pressed', 'true');
  const firstImg = page.locator('.thumb img').first();
  await expect(firstImg).toHaveJSProperty('complete', true);
  expect(await firstImg.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

  // 4b. Publish succeeds with a poster
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published — the movie is now live.')).toBeVisible();

  // 5. Placement ending in 3 days shows on dashboard "Expiring"
  await page.getByRole('tab', { name: 'Paid placements' }).click();
  const end = new Date(Date.now() + 3 * 86_400_000);
  const endStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
  await page.getByLabel('End date').fill(endStr);
  await page.getByRole('button', { name: 'Add placement' }).click();
  await expect(page.getByRole('cell', { name: 'Live' })).toBeVisible();
  await page.goto('/admin');
  await hydrated(page);
  await expect(page.locator('section', { hasText: 'Expiring within 7 days' }).getByRole('link', { name: TITLE })).toBeVisible();

  // 6. Manual director edit survives a re-import with a blank Director cell
  await page.goto(movieUrl);
  await hydrated(page);
  await page.getByLabel('Director', { exact: true }).fill('Manual Director');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByRole('tab', { name: 'Re-import Excel' }).click();
  await page.locator('input[type=file]').setInputFiles(f.blankPath);
  await expect(page.getByText('already exists')).toBeVisible();
  await expect(page.getByText('No changes — the file matches what is already saved.')).toBeVisible();
  await page.getByRole('button', { name: /^Update/ }).click();
  await expect(page).toHaveURL(/imported=1/);
  await page.getByRole('tab', { name: 'Details' }).click();
  await expect(page.getByLabel('Director', { exact: true })).toHaveValue('Manual Director');

  expect(consoleErrors, `browser console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
});
