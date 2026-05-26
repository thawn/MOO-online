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
 *  - E2E_LOG_LEVEL=ignore   (default) — forward stdout/stderr to terminal
 *  - E2E_LOG_LEVEL=pipe — silence all web server output
 */
  const logLevel: 'ignore' | 'pipe' = (process.env.E2E_LOG_LEVEL ?? 'ignore') as 'ignore' | 'pipe';

export default defineConfig({
  testDir: './tests',
  // Serial execution for standard e2e tests (shared SQLite DB).
  // AI simulation tests run in parallel via a separate `npm run e2e:ai`
  // invocation on port 4000/6173.
  workers: 1,
  // Retry once on CI to tolerate flaky startup timing.
  retries: process.env.CI ? 1 : 0,
  // Short timeout for fast feedback on test failures.
  timeout: 10_000,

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
      testIgnore: /tests\/ai-.*\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: [
    {
      // Fastify API server — uses a dedicated SQLite file so e2e tests never
      // touch the developer's local mooo.db.  The command deletes any stale DB
      // first so CREATE TABLE IF NOT EXISTS picks up the latest schema.sql.
      command: 'rm -f mooo-e2e.db mooo-e2e.db-wal mooo-e2e.db-shm && npm run dev -w packages/server >> /tmp/mooo_debug.log 2>&1',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: false,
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
