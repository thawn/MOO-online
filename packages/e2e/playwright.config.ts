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
 */
export default defineConfig({
  testDir: './tests',
  // Serial — one SQLite file, one server process.
  workers: 1,
  // Retry once on CI to tolerate flaky startup timing.
  retries: process.env.CI ? 1 : 0,
  // Generous timeout: server + vite cold-start can be slow.
  timeout: 30_000,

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
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: ['--no-sandbox', '--disable-setuid-sandbox'],
          // Set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to use a system-installed
          // Chromium instead of Playwright's bundled browser. Useful in
          // sandboxed CI environments where `playwright install` is not
          // available but a system Chromium (e.g. /usr/bin/chromium) is present.
          // Leave unset for standard developer machines.
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
        },
      },
    },
  ],

  webServer: [
    {
      // Fastify API server — uses a dedicated SQLite file so e2e tests never
      // touch the developer's local mooo.db.
      command: 'npm run dev -w packages/server',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: !process.env.CI,
      // Give the server up to 15 s to be ready.
      timeout: 15_000,
      // Forward stdout so failures are visible in CI logs.
      stdout: 'pipe',
      stderr: 'pipe',
      cwd: '../../',
      env: {
        SQLITE_FILE: 'mooo-e2e.db',
        PORT: '3000',
      },
    },
    {
      // Vite dev server
      command: 'npm run dev -w packages/client',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 15_000,
      stdout: 'pipe',
      stderr: 'pipe',
      cwd: '../../',
    },
  ],

  // Where Playwright stores its report, traces, and screenshots.
  outputDir: './test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: './playwright-report' }]],
});
