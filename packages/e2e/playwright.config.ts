import { defineConfig, devices } from '@playwright/test';
import { NUM_WORKERS, ensureRunDir } from './runtime.js';

// Create and export the unique per-run directory before workers are spawned.
ensureRunDir();

export default defineConfig({
  testDir: './tests',
  workers: NUM_WORKERS,
  retries: process.env.CI
    ? [{ count: 1 }, { count: 3, condition: /Target crashed|worker process exited unexpectedly/ }]
    : 0,
  timeout: 10_000,

  globalSetup: './tests/fixtures/setup.ts',
  globalTeardown: './tests/fixtures/teardown.ts',

  use: {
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
