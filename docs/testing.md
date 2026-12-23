# Testing

## Running tests

```bash
# Full test suite (builds shared+ai, tests all 4 packages)
npm run test

# All shared game-logic unit tests
npm run test -w packages/shared

# All server unit + integration tests
npm run test -w packages/server

# All client unit/component tests
npm run test -w packages/client

# Coverage across all packages
npm run coverage

# Watch mode (re-runs on save)
npm run test:watch -w packages/shared
npm run test:watch -w packages/server
npm run test:watch -w packages/client
```

E2E tests require a full build; `npm run e2e` runs `npm run build` first. See
[CI/CD](ci.md) for the sharded CI container setup.

## Test suites by package

All tests use [Vitest](https://vitest.dev/) unless noted otherwise. Tests do not
require external services or network access; database-backed tests use SQLite
in-memory or temporary files.

| Package           | Location                                                             | Covers                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | `src/game/__tests__/`, `src/config/__tests__/`, `scripts/__tests__/` | Pure game mechanics (planet stats, growth, terraforming, research, combat, movement, diplomacy, trade, waste, fleet), config helpers, and codegen                 |
| `packages/ai`     | `src/__tests__/`                                                     | `runAITurn()` orchestration, planet/research/ship/diplomacy strategies, AI config/difficulties, treaty thresholds, scoring, combat estimates, ship priority       |
| `packages/server` | `src/galaxy/__tests__/`, `src/__tests__/`                            | Galaxy generator/helpers, repository CRUD, route integration, turn pipeline, AI config/trainer, treaties/diplomacy, combat, deployment, trade, migrations         |
| `packages/client` | `src/lib/__tests__/`, `src/stores/__tests__/`                        | Store/pending-input logic, GameMap interaction, map/pan/zoom math, action helpers, menus, lookups, ship/economy/waste/diplomacy helpers, settings/control helpers |
| `packages/e2e`    | `tests/*.spec.ts`                                                    | Playwright end-to-end API and UI flows against 4 isolated built servers with per-worker SQLite databases                                                          |

### `packages/shared` — game logic, config and codegen

Most tests are focused unit suites under `src/game/__tests__/` (one or more
files per mechanic module, e.g. `planetStats`, `turnSimulation`, `sliders`,
`shipCombat`, `diplomacy`, `trade`, `groundCombat`, `visibility`). Config tests
cover `GALAXY_SCALE`, planet size classes, ship components and writable columns.

Codegen tests (`scripts/__tests__/`) exercise `generateTypes()` and constant
generation against both the real `schema.sql` and inline schemas. A `beforeAll`
seeds a temporary SQLite file and runs the `@rmp135/sql-ts` pipeline once for
the suite; assertions cover generated/excluded table names, columns and
nullability, `emitTables` filtering, and output formatting.

### `packages/ai` — heuristic AI unit tests

Suites cover `runAITurn()` orchestration and action application, scoring
helpers, planet strategy allocation, research, ship strategy/priority,
diplomacy decisions, AI configuration, difficulty presets, offensive behavior,
and treaty thresholds.

### `packages/server` — unit and integration tests

Integration tests use an in-memory SQLite pool via `testDb.ts`. Galaxy tests
cover pure helpers and `generateGalaxy()` end-to-end with PNG input.
Repository tests cover CRUD for core repos. Route/service integration tests
cover new galaxy (including per-player control options), game state, user input,
next turn, ships, fleets, combat, blockades, interception, credits/trade,
research, diplomacy/treaties/tribute, deployment/troops, victory checks, schema
migration, export/import, AI config resolution, and trainer runs.

All tests use [Vitest](https://vitest.dev/). Route tests generally use Fastify's
`app.inject()` for full HTTP request/response cycles without binding a port.
`generateGalaxy` is mocked in route tests so they seed the DB directly without
needing a PNG file or `sharp`.

### `packages/client` — unit/component tests

Client tests live in `src/lib/__tests__/` and `src/stores/__tests__/`. They
cover Svelte store/pending-input queueing and selected-planet persistence, the
GameMap component integration, pan/zoom/view math, gesture handlers, action
helpers (movement/navigation/waste/colonization/confirmations), ship menus and
categories, lookups/formatting/economy, settings/difficulty-control and
diplomacy helpers.

### `packages/e2e` — Playwright end-to-end tests

The e2e suite uses Playwright with 4 parallel workers. `npm run e2e` builds all
packages first; `globalSetup` then starts four isolated server processes
(`packages/server/dist/index.js`) with per-worker SQLite databases. Each server
also serves the built client bundle via `CLIENT_DIST_DIR` — no Vite dev servers
are started. Setup logs phase timings (`[e2e-setup] ...`) and warms up the
client once across all workers. For large output:

```bash
npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
```

The suite is organized by `*.spec.ts` files under `packages/e2e/tests/` covering
API validation/smoke flows, game mechanics, economy/credits, expansion/research,
AI games, combat, fleets/deployment, diplomacy/treaties/tributes, and UI
interactions/modals. In CI the suite is split into 4 shards running inside the
prebuilt Playwright container; see [CI/CD](ci.md) for workflow, container image
and caching details.

## Integration test strategy

When `DB_DRIVER=sqlite` (default), the server uses the `better-sqlite3`-backed
pool in `src/db/sqlitePool.ts`. In server tests, `createSqlitePool` is used via
`src/__tests__/testDb.ts` to provide a fresh in-memory SQLite pool with the full
schema and seed data applied.

`packages/shared/src/schema.ts` contains `translateSchema()` — the single function
responsible for MySQL→SQLite DDL translation (strips DB management statements,
rewrites `AUTO_INCREMENT`/`INSERT IGNORE INTO`). It is used by:

- `src/db/sqlitePool.ts` — applies translation at startup for local dev and tests
- `packages/shared/scripts/generate-types.ts` — uses the shared schema utility when seeding the temporary DB for type codegen
- `packages/shared/scripts/__tests__/generate-constants.test.ts` — verifies column-name parsing and terraform mapping derivation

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
