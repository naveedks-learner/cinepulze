import { defineConfig, devices } from '@playwright/test';

// Local end-to-end checks against `wrangler dev` (ENVIRONMENT=local, so x-dev-user works on localhost).
// Run: npm run e2e
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4402',
    extraHTTPHeaders: { 'x-dev-user': 'karan@example.com' },
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run build && npx wrangler d1 migrations apply DB --local && npx wrangler dev --port 4402',
    url: 'http://localhost:4402/',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
