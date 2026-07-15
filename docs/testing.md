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

## Test inventory

### `packages/shared` — game logic unit tests and codegen integration tests

All tests use [Vitest](https://vitest.dev/) with no DB or network dependencies.

#### Game logic tests

| File                                             | Subject                                                                                                                                        | Tests |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `src/game/__tests__/blockade.test.ts`            | `isStarBlockadedBy`, `isPlayerBlockadedAtStar`, `getBlockadingPlayerIds`                                                                       | 15    |
| `src/game/__tests__/colonization.test.ts`        | `isEnvironmentColonizable`, `parseColonizableEnv`, environment tier checks                                                                     | 13    |
| `src/game/__tests__/credits.test.ts`             | `computeCreditGeneration`, `computeTotalUpkeep`, `computeEmergencyFunding`, `computeAutoTradeGoodsStars`, `computePpBreakdown`, trade goods PP | 53    |
| `src/game/__tests__/fleet.test.ts`               | `autoFleetName`                                                                                                                                | 6     |
| `src/game/__tests__/groundCombat.test.ts`        | `resolveGroundCombat`, `computePlanetTroops`, `computeFleetTroops`                                                                             | 17    |
| `src/game/__tests__/interception.test.ts`        | `canIntercept`, `isWithinInterceptRange`, `resolveInterception`, transit position                                                              | 10    |
| `src/game/__tests__/planetStats.test.ts`         | `calculatePlanetStats()`, GDP, research, defense, stats computation                                                                            | 42    |
| `src/game/__tests__/populationGrowth.test.ts`    | `calculatePopulationGrowth()` logistic growth model                                                                                            | 13    |
| `src/game/__tests__/research.test.ts`            | `computeTechBonuses`, `arePrerequisitesMet`, `computeVisibleTechIds`                                                                           | 36    |
| `src/game/__tests__/resolveTechEffects.test.ts`  | `resolveTechEffects()` placeholder token resolution                                                                                            | 9     |
| `src/game/__tests__/resourceWaste.test.ts`       | `detectResourceWaste()` wasted GDP/PP/research detection                                                                                       | 15    |
| `src/game/__tests__/shipCombat.test.ts`          | `resolveCombat`, `resolveLocationCombat`, surrender, planetary defense, detailed battle reports                                                | 44    |
| `src/game/__tests__/shipMovement.test.ts`        | `starDistance`, `advanceFTLShip`, `computeReachableStars`, transit redirect, ETA                                                               | 25    |
| `src/game/__tests__/shipProduction.test.ts`      | `advanceBuildQueue`, repeat chains, `turnsToComplete`, trade goods                                                                             | 40    |
| `src/game/__tests__/shipRepair.test.ts`          | `applyShipRepairs()` PP-based ship repair                                                                                                      | 14    |
| `src/game/__tests__/sliders.test.ts`             | `ensureSliderSum`, `applySliderChange`, `transferFocus`, locked sliders, research allocation                                                   | 42    |
| `src/game/__tests__/techCompletion.test.ts`      | `computeCompletionChance`, `processTechCompletion`                                                                                             | 38    |
| `src/game/__tests__/terraforming.test.ts`        | `canTerraform`, `applyTerraforming`, `estimateTerraformingTurns`, environment tiers                                                            | 36    |
| `src/game/__tests__/turnSimulation.test.ts`      | `applyTurnToPlanet`, `applyTurnForPlayer`, full turn simulation                                                                                | 74    |
| `src/game/__tests__/userInputValidation.test.ts` | `validateSliderValue`, `validateLockedSliders`                                                                                                 | 15    |
| `src/game/__tests__/visibility.test.ts`          | `computeVisibleShips`, `canDetectStar`, detection/spotting ranges                                                                              | 20    |

#### Config tests

| File                                               | Subject                                                             | Tests |
| -------------------------------------------------- | ------------------------------------------------------------------- | ----- |
| `src/config/__tests__/galaxyScale.test.ts`         | `GALAXY_SCALE`, `formatKpc()`                                       | 8     |
| `src/config/__tests__/planetSizeClasses.test.ts`   | `PLANET_SIZE_CLASS`, `getPlanetSizeClass()`                         | 4     |
| `src/config/__tests__/shipComponents.test.ts`      | `computeShipCost`, `computeShipAttack`, `computeShipHP`, validation | 40    |
| `src/config/__tests__/userWritableColumns.test.ts` | `isWritableColumn()`, `USER_WRITABLE_COLUMNS`                       | 9     |

#### Codegen tests

| File                                       | Subject                            | Tests |
| ------------------------------------------ | ---------------------------------- | ----- |
| `scripts/__tests__/generate-types.test.ts` | `generateTypes()` codegen pipeline | 21    |

The codegen tests exercise `generateTypes()` against both the real `schema.sql` and
arbitrary inline schemas. A single `beforeAll` call seeds a temporary SQLite file
and runs the full `@rmp135/sql-ts` pipeline once; all assertions in the suite
share that result. Tests cover: auto-gen banner, emitted/excluded table names,
expected columns and nullability, custom `emitTables` filtering, and output
formatting invariants.

### `packages/ai` — heuristic AI unit tests

| File                                 | Subject                                                                 | Tests |
| ------------------------------------ | ----------------------------------------------------------------------- | ----- |
| `src/__tests__/index.test.ts`        | `runAITurn()` orchestration, action application                         | 32    |
| `src/__tests__/scoring.test.ts`      | Distance, ownership, reachability, threat detection, blockade awareness | 35    |
| `src/__tests__/shipPriority.test.ts` | Ship target prioritization, build queue decisions                       | 8     |

### `packages/server` — unit and integration tests

All tests use [Vitest](https://vitest.dev/). Integration tests use an in-memory
SQLite pool via `testDb.ts`.

#### Galaxy tests

| File                                                 | Subject                                                                             | Tests |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------- | ----- |
| `src/galaxy/__tests__/galaxyHelpers.test.ts`         | `getRandomPlanetProps`, `buildDomains`, probability weights, `assignRandomSpecials` | 41    |
| `src/galaxy/__tests__/generator.integration.test.ts` | `generateGalaxy()` end-to-end with PNG input                                        | 4     |

#### Repository integration tests

| File                                      | Subject                                                   | Tests |
| ----------------------------------------- | --------------------------------------------------------- | ----- |
| `src/__tests__/repos.integration.test.ts` | `StarsRepo`, `PlanetsRepo`, `PlayersRepo` CRUD operations | 32    |

#### Route integration tests

| File                                                         | Subject                                                                   | Tests |
| ------------------------------------------------------------ | ------------------------------------------------------------------------- | ----- |
| `src/__tests__/routes.integration.test.ts`                   | Core routes: new galaxy, game data, user input, next turn                 | 27    |
| `src/__tests__/routes.battle-visibility.integration.test.ts` | Battle result visibility for relevant players                             | 6     |
| `src/__tests__/routes.blockade.integration.test.ts`          | Blockade toggle, FTL blockade prevention, colonization blockade           | 12    |
| `src/__tests__/routes.combat-arena.integration.test.ts`      | Combat arena setup and usage                                              | 5     |
| `src/__tests__/routes.credit.integration.test.ts`            | Credit generation, ship upkeep, allocate credits, scrap ship, trade goods | 17    |
| `src/__tests__/routes.fleet.integration.test.ts`             | Fleet combine, merge, rename, disband, assign, remove                     | 24    |
| `src/__tests__/routes.planetary-defense.integration.test.ts` | Defense installations, regeneration, planet troop production              | 7     |
| `src/__tests__/routes.research.integration.test.ts`          | Tech research, allocation, completion                                     | 7     |
| `src/__tests__/routes.schemamigration.integration.test.ts`   | Schema version tracking and migration                                     | 4     |
| `src/__tests__/routes.ships.integration.test.ts`             | Ship build, move, cancel transit, combine, disband, intercept             | 68    |
| `src/__tests__/routes.troop.integration.test.ts`             | Land troops, ground combat, invasion outcomes                             | 7     |

### `packages/client` — unit/component tests

| File                                        | Subject                                                               | Tests |
| ------------------------------------------- | --------------------------------------------------------------------- | ----- |
| `stores/__tests__/gameStore.test.ts`        | Game state store, pending input queueing, selected-planet persistence | 25    |
| `lib/__tests__/gamemap.integration.test.ts` | GameMap component rendering, star/planet interaction                  | 11    |
| `lib/__tests__/mapView.test.ts`             | Pan/zoom math helpers, coordinate transforms, drag behavior           | 53    |
| `lib/__tests__/planetSync.test.ts`          | Selected-planet sync across state updates                             | 6     |

### `packages/e2e` — Playwright end-to-end tests

The e2e suite uses Playwright with 4 parallel workers, each spawning an
isolated server + DB instance. Run with `npm run e2e`. For large output:

```bash
npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
```

| Category               | Test files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API smoke & validation | `api.spec.ts`, `api-new-galaxy-validation.spec.ts`, `api-user-input.spec.ts`, `api-move-ship.spec.ts`, `api-cancel-transit.spec.ts`, `api-build-queue.spec.ts`, `api-fleet.spec.ts`                                                                                                                                                                                                                                                                                                                    |
| Game mechanics         | `game-combat.spec.ts`, `game-defense-regen.spec.ts`, `game-fog-of-war.spec.ts`, `game-land-colonists.spec.ts`, `game-pollution.spec.ts`, `game-ship-lifecycle.spec.ts`                                                                                                                                                                                                                                                                                                                                 |
| Economy & credits      | `credit-extended.spec.ts`, `credits-buy.spec.ts`, `emergency-funding.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Expansion              | `colony-terraforming.spec.ts`, `invasion.spec.ts`, `research.spec.ts`, `research-output.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                       |
| AI                     | `ai-vs-ai.spec.ts`, `combat-arena.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| UI                     | `ui.spec.ts`, `ui-battle-modal.spec.ts`, `ui-detected-ships-key.spec.ts`, `ui-fleet-combine.spec.ts`, `ui-infinite-range.spec.ts`, `ui-invasion.spec.ts`, `ui-invasion-multi-planet.spec.ts`, `ui-misc.spec.ts`, `ui-opponent-battle-visibility.spec.ts`, `ui-planets-modal.spec.ts`, `ui-production.spec.ts`, `ui-production-warn.spec.ts`, `ui-selected-star-highlight.spec.ts`, `ui-ship-target-select.spec.ts`, `ui-ship-tooltip.spec.ts`, `ui-victory-screen.spec.ts`, `ui-waste-warning.spec.ts` |
| Combat                 | `battle-intercept.spec.ts`, `ships.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Focus                  | `eco-focus.spec.ts`, `system-focus.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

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
