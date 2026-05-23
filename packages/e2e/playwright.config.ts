import { defineConfig, devices } from '@playwright/test';

/**
 * E2E test configuration for MOO-online.
 *
 * Isolation strategy:
 *  - workers: 1 — serial execution to avoid concurrent writes to the shared
 *    mooo.db SQLite file.
 *  - Each test suite that mutates state calls POST /api/new_galaxy in
 *    beforeEach to get a clean, known game state.
 *  - A dedicated test DB path (E2E_DB_PATH env var) is used so that e2e runs
 *    never corrupt a developer's local mooo.db.
 *
 * Web server log visibility:
 *  - E2E_LOG_LEVEL=pipe   (default) — forward stdout/stderr to terminal
 *  - E2E_LOG_LEVEL=ignore — silence all web server output
 */
const logLevel: 'pipe' | 'ignore' = (process.env.E2E_LOG_LEVEL ?? 'pipe') as 'pipe' | 'ignore';

export default defineConfig({
  testDir: './tests',
  // Serial — one SQLite file, one server process.
  workers: 1,
  // Retry once on CI to tolerate flaky startup timing.
  retries: process.env.CI ? 1 : 0,
  // Generous timeout: server + vite cold-start can be slow.
  timeout: 30_000,
  // Remove stale E2E SQLite DB before test run so schema changes take effect.
  globalSetup: ['./global-setup.ts'],

  use: {
    baseURL: 'http://localhost:5173',
    // Capture traces on first retry so failures are diagnosable.
    trace: 'on-first-retry',
    // Keep screenshots on failure.
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: [
    {
      // Fastify API server — uses a dedicated SQLite file so e2e tests never
      // touch the developer's local mooo.db.
      command: 'npm run dev -w packages/server',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: true,
      // Give the server up to 15 s to be ready.
      timeout: 15_000,
      stdout: logLevel,
      stderr: logLevel,
      cwd: '../../',
      env: {
        SQLITE_FILE: 'mooo-e2e.db',
        PORT: '3000',
        E2E: 'true',
      },
    },
    {
      // Vite dev server
      command: 'npm run dev -w packages/client',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 15_000,
      stdout: logLevel,
      stderr: logLevel,
      cwd: '../../',
    },
  ],

  // Where Playwright stores its report, traces, and screenshots.
  outputDir: './test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: './playwright-report' }]],
});
