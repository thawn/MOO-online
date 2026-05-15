import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      // Resolve @mooo/shared directly to source so tests run without a prior
      // build step — mirrors the alias in packages/client/vite.config.ts.
      '@mooo/shared': resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  test: {
    // Vitest defaults are fine; this file exists solely for the alias.
  },
});
