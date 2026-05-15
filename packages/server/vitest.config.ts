import { defineConfig } from 'vitest/config';

export default defineConfig({
  // No alias needed: @mooo/shared is resolved via TypeScript project references
  // (packages/server/tsconfig.json → references: [../shared]), which Vitest
  // picks up through the tsconfig automatically.
});
