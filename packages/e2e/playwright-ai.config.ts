import { defineConfig, devices } from '@playwright/test';

/**
 * Separate Playwright config for AI simulation tests.
 *
 * Runs on an isolated server (port 4000) + Vite (port 6173) with its own
 * SQLite DB (mooo-e2e-ai.db). Designed to run in parallel with standard
 * e2e tests via `npm run e2e:all`.
 *
 * Log visibility: same as playwright.config.ts.
 */
const logLevel: 'ignore' | 'pipe' = (process.env.E2E_LOG_LEVEL ?? 'ignore') as 'ignore' | 'pipe';

export default defineConfig({
  testDir: './tests',
  testMatch: /tests\/ai-.*\.spec\.ts/,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,

  use: {
    baseURL: 'http://localhost:6173',
    trace: 'on-first-retry',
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
      command: 'rm -f mooo-e2e-ai.db mooo-e2e-ai.db-wal mooo-e2e-ai.db-shm && npm run dev -w packages/server >> /tmp/mooo_debug_ai.log 2>&1',
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: false,
      timeout: 15_000,
      stdout: logLevel,
      stderr: logLevel,
      cwd: '../../',
      env: {
        SQLITE_FILE: 'mooo-e2e-ai.db',
        PORT: '4000',
        E2E: 'true',
        E2E_AI: 'true',
      },
    },
    {
      command: 'VITE_API_TARGET=http://127.0.0.1:4000 VITE_PORT=6173 npm run dev -w packages/client',
      url: 'http://localhost:6173',
      reuseExistingServer: false,
      timeout: 15_000,
      stdout: logLevel,
      stderr: logLevel,
      cwd: '../../',
    },
  ],

  outputDir: './test-results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: './playwright-report-ai' }]],
});
