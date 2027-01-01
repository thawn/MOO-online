import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    pool: 'forks',
    globals: false,
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/__tests__/setup.ts'],
    exclude: ['node_modules', 'dist'],
    testTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.spec.ts',
        'src/**/__tests__/**',
        'src/**/fixtures/**',
        'src/index.ts',
        'src/config.ts',
        'src/db/connection.ts',
        'src/db/sqlitePool.ts',
        'src/galaxy/generator.ts',
        'src/routes/seedTestGalaxy.ts',
        'src/routes/seedFastTestGalaxy.ts',
        'src/routes/seedWarTestGalaxy.ts',
        'src/ai/applier.ts',
        'src/ai/strategies.ts',
      ],
    },
  },
});
