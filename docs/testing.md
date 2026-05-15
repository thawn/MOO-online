# Testing

## Running tests

```bash
# All shared game-logic unit tests
npm run test -w packages/shared

# All server unit + integration tests
npm run test -w packages/server

# All client unit/component tests
npm run test -w packages/client

# Watch mode (re-runs on save)
npm run test:watch -w packages/shared
npm run test:watch -w packages/server
npm run test:watch -w packages/client
```

## Test inventory

### `packages/shared` — game logic unit tests and codegen integration tests

All tests use [Vitest](https://vitest.dev/) with no DB or network dependencies.

| File | Subject | Tests |
|------|---------|-------|
| `src/game/__tests__/planetStats.test.ts` | `calculatePlanetStats()` | 24 |
| `src/game/__tests__/populationGrowth.test.ts` | `calculatePopulationGrowth()` | 13 |
| `src/game/__tests__/sliders.test.ts` | `ensureSliderSum`, `applySliderChange`, `transferFocus`, locked-slider helpers | 39 |
| `src/game/__tests__/turnSimulation.test.ts` | `applyTurnToPlanet`, `applyTurnForPlayer` | 20 |
| `scripts/__tests__/generate-types.test.ts` | `generateTypes()` codegen pipeline | 16 |

The codegen tests exercise `generateTypes()` against both the real `schema.sql` and
arbitrary inline schemas. A single `beforeAll` call seeds a temporary SQLite file
and runs the full `@rmp135/sql-ts` pipeline once; all assertions in the suite
share that result. Tests cover: auto-gen banner, emitted/excluded table names,
expected columns and nullability, custom `emitTables` filtering, and output
formatting invariants.

### `packages/server` — unit and integration tests

| File | Subject | Tests |
|------|---------|-------|
| `src/galaxy/__tests__/galaxyHelpers.test.ts` | Pure galaxy generation helpers | 33 |
| `src/__tests__/repos.integration.test.ts` | `StarsRepo`, `PlanetsRepo`, `PlayersRepo` | 28 |
| `src/__tests__/routes.integration.test.ts` | All Fastify routes end-to-end | 19 |

### `packages/client` — unit/component tests

| File | Subject |
|------|---------|
| `stores/gameStore.test.ts` | Game state store, pending input queueing, selected-planet persistence |
| `lib/mapView.test.ts` | Pan/zoom math helpers (`applyDrag`, `applyZoom`, coordinate transforms) |
| `lib/planetSync.test.ts` | Selected-planet sync helper |

## Integration test strategy

The MySQL pool (`src/db/connection.ts`) is replaced at test time with an
in-memory SQLite shim using
[better-sqlite3](https://github.com/WiseLibs/better-sqlite3).

`src/db/translateSchema.ts` contains `translateSchema()` — the single function
responsible for MySQL→SQLite DDL translation (strips DB management statements,
rewrites `AUTO_INCREMENT`/`INSERT IGNORE INTO`). It is used by:

- `src/db/sqlitePool.ts` — applies translation at startup for local dev and tests
- `packages/shared/scripts/generate-types.ts` — applies translation when seeding the temporary DB for type codegen

`src/db/sqlitePool.ts` wraps `better-sqlite3` with a `mysql2/promise`-compatible
interface (`pool.execute()` / `pool.getConnection()`). `src/__tests__/testDb.ts`
is a thin re-export of `createSqlitePool` — calling `createTestDb(':memory:')`
gives a fresh in-memory pool with the full schema and seed data applied.

The same `createSqlitePool` is used in production when `DB_DRIVER=sqlite`, so
the translation logic is exercised by the integration suite automatically.

Route tests use Fastify's `app.inject()` for full HTTP request/response cycles
without binding to a port. `generateGalaxy` is mocked with `vi.mock` so route
tests seed the DB directly and never need a PNG file or `sharp`.

## Adding new tests

Shared game-logic tests live in
`packages/shared/src/game/__tests__/` and import fixtures from
`fixtures.ts` — use `planet()` and `player()` helpers to override only the
fields relevant to the test.

Server integration tests should call `createTestDb()` in `beforeEach` and
assign its result to the shared `currentPool` reference so the `vi.mock`
redirect picks it up automatically.
