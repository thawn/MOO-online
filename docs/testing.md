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

### `packages/shared` — game logic unit tests

All tests use [Vitest](https://vitest.dev/) with no DB or network dependencies.

| File | Subject | Tests |
|------|---------|-------|
| `planetStats.test.ts` | `calculatePlanetStats()` | 18 |
| `populationGrowth.test.ts` | `calculatePopulationGrowth()` | 13 |
| `sliders.test.ts` | `ensureSliderSum`, `applySliderChange`, `transferFocus`, locked-slider helpers | 18 |
| `turnSimulation.test.ts` | `applyTurnToPlanet`, `applyTurnForPlayer` | 20 |

### `packages/server` — unit and integration tests

| File | Subject | Tests |
|------|---------|-------|
| `galaxy/galaxyHelpers.test.ts` | Pure galaxy generation helpers | 30 |
| `repos.integration.test.ts` | `StarsRepo`, `PlanetsRepo`, `PlayersRepo` | 26 |
| `routes.integration.test.ts` | All Fastify routes end-to-end | 14 |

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

`src/db/sqlitePool.ts` is the single source of truth for:

- The SQLite-compatible schema DDL
- Seed data (species, planet sizes, environments, star names, etc.)
- MySQL→SQLite SQL translation (schema compatibility rewrites and backtick stripping)

`src/__tests__/testDb.ts` is a thin re-export of `createSqlitePool` from that
module — calling `createTestDb(':memory:')` gives a fresh in-memory pool with
the full schema and seed data applied.

The same `createSqlitePool` is used in production when `DB_DRIVER=sqlite`, so
the translation logic is tested by the integration suite automatically.

The shim implements `pool.execute()` and `pool.getConnection()` with the same
return shape as `mysql2/promise`.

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
