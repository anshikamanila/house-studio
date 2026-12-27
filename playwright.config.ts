import { defineConfig, devices } from '@playwright/test';

const DEV_SPEC = 'dev-server.spec.ts';
const viewport = { width: 1440, height: 900 };

export default defineConfig({
  testDir: 'apps/studio/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  expect: { timeout: 4_000 },
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: DEV_SPEC, use: { ...devices['Desktop Chrome'], viewport } },
    { name: 'webkit', testIgnore: DEV_SPEC, use: { ...devices['Desktop Safari'], viewport } },
    { name: 'dev server', testMatch: DEV_SPEC, use: { ...devices['Desktop Chrome'], viewport, baseURL: 'http://localhost:5180' } },
  ],
  webServer: [
    { command: 'npm run preview', url: 'http://localhost:4173', reuseExistingServer: false },
    { command: 'npm run dev', url: 'http://localhost:5180', reuseExistingServer: true },
  ],
});
