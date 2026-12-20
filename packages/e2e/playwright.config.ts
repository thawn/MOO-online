import { defineConfig, devices } from '@playwright/test';

const NUM_SERVERS = 4;
const _API_BASE = 4000;
const VITE_BASE = 4074;

export default defineConfig({
  testDir: './tests',
  workers: NUM_SERVERS,
  retries: process.env.CI
    ? [{ count: 1 }, { count: 3, condition: /Target crashed|worker process exited unexpectedly/ }]
    : 0,
  timeout: 10_000,

  globalSetup: './tests/fixtures/setup.ts',
  globalTeardown: './tests/fixtures/teardown.ts',

  use: {
    baseURL: `http://127.0.0.1:${VITE_BASE}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  outputDir: './test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: './playwright-report' }]],
});
