# AGENTS.md

## Project overview

Master of Orion Online — a browser-based 4X space strategy game. The stack is an **npm workspaces monorepo** with packages:

- `packages/shared` — `@mooo/shared`: pure TypeScript game logic, types, and config (no runtime deps)
- `packages/ai` — `@mooo/ai`: deterministic heuristic AI for computer opponents
- `packages/ai-rl` — `mooo-ai-rl`: reinforcement learning AI client (Python, PyTorch PPO, trained against heuristic AI)
- `packages/server` — `@mooo/server`: Fastify HTTP API + SQLite (default) or MySQL repositories
- `packages/client` — `@mooo/client`: Svelte 5 + Vite single-page application
- `packages/e2e` — `@mooo/e2e`: Playwright end-to-end test suite

The PHP/Jekyll/Grunt/jQuery codebase has been fully replaced.

## Single source of truth & responsibility separation

Every piece of data and logic must live in exactly one place.

### 1. `schema.sql` is the single source of truth for game data

**`packages/server/db/schema.sql`** is the single source of truth for all game configuration — species stats, planet sizes, environments, specials, star types, ship hulls/components, tech definitions, and game config constants.

**Never hardcode game data in TypeScript or Python.** The flow:

1. Define it in schema.sql (table column or seed INSERT)
2. `npm run codegen -w packages/shared` generates:
   - `src/types/generated.ts` — raw DB row types
   - `src/config/generatedConstants.ts` — constants (ENVIRONMENTS, ENVIRONMENT_TIERS, TERRAFORM_LEVEL_WORST_ENV, POPULATION_FACTORS, TECH_CATEGORIES, HULL_ORDER, galaxy config, TERRAFORM_POP_THRESHOLD)
3. Import from generated files — never duplicate

### 2. Package responsibility

| Package | Responsibility | Imports from |
|---------|---------------|--------------|
| `packages/shared` | **Single source of game mechanics.** Pure logic only. No DB, no HTTP. | Nothing |
| `packages/server` | **DB persistence + HTTP API.** Orchestrates but delegates mechanics to shared. | `@mooo/shared`, `@mooo/ai` |
| `packages/client` | **UI only.** Predictions must use shared functions to match server behavior. | `@mooo/shared` |
| `packages/ai` | **AI decisions.** Returns actions, never bypasses API. Imports helpers from shared. | `@mooo/shared` |
| `packages/ai-rl` | **Same as ai, with RL.** Training via HTTP API. Derives encoding from game config. | HTTP API + JSON config |
| `packages/e2e` | **E2E tests.** Playwright test suite against real server+client instances. | HTTP API |

### 3. Rules

- **Game mechanics → `packages/shared/src/game/`**. Never in routes or UI.
- **Types → `packages/shared/src/types/`**. Do not edit `generated.ts` by hand.
- **DB operations → `packages/server/src/db/repositories/`**. SQL must be SQLite+MySQL portable.
- **Route handlers orchestrate, not compute.** Call shared, then persist.
- **No cross-package duplication.** If it exists in two packages, merge into shared.
- **AI actions go through the service layer.** All game-mutating logic lives in `packages/server/src/services/`. Route handlers and the AI applier both call these service functions — never write DB logic in `ai/applier.ts` directly.

## Use test driven development

whenever implementing a new UI feature, write e2e tests first. For game mechanics, write unit tests first. For API routes, write integration tests first. This ensures correctness and prevents regressions.

## Repository layout

```
packages/
  shared/   TypeScript game logic shared between server and client
  ai/       Pure TS heuristic AI decision engine (scoring-based)
  ai-rl/    Python RL AI client (PyTorch, PPO, trained vs heuristic AI, HTTP server)
  server/   Fastify server, SQLite/MySQL repos, galaxy generator
    db/schema.sql  Single source of truth for all configuration
  client/   Svelte 5 + Vite frontend
  e2e/      Playwright end-to-end test suite
docs/       Sphinx documentation source (Markdown + MyST)
assets/     Static assets (star PNGs, planet images, galaxy maps)
```

Generated/ignored: `packages/*/dist/`, `docs/_api/`, `docs/_build/`.

## Key commands

```bash
npm install                       # install all workspace dependencies
npm run dev                       # start server (:3000) + client (:5173)
npm run dev -w packages/server    # Fastify only
npm run dev -w packages/client    # Vite only (proxies /api → :3000)

npm run build                     # compile shared → ai → server → client **always build the whole workspace to avoid stale codegen outputs**
npm run codegen -w packages/shared  # regenerate types + constants from schema.sql

npm run test                      # full test suite (build shared+ai, test all 4 packages)
npm run test -w packages/shared   # Vitest unit tests
npm run test -w packages/server   # Vitest unit + integration tests
npm run coverage                  # full coverage across all packages
npm run lint                      # oxlint across all packages
npm run e2e                       # Playwright end-to-end tests

npm run docs                      # TypeDoc + Sphinx
```

## Database

Schema is defined in `packages/server/db/schema.sql` (SQLite+MySQL portable). SQLite is default — creates `mooo.db`. For MySQL, set `DB_DRIVER=mysql`.

Two files are **auto-generated** from schema by codegen. Do not edit by hand:
- `packages/shared/src/types/generated.ts` — by `scripts/generate-types.ts`
- `packages/shared/src/config/generatedConstants.ts` — by `scripts/generate-constants.ts`

**One removed construct:** `stats` column on `planets` — computed on-the-fly by `calculatePlanetStats()` in shared.

## API endpoints (Fastify)

All endpoints accept/return JSON. `currentPlayer` is an integer — no auth. CORS is enabled via `@fastify/cors` with `origin: true`.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/new_galaxy` | Generate stars/planets/players, return game state |
| `POST` | `/api/get_player_game_data` | Full game state for `currentPlayer` |
| `POST` | `/api/store_user_input` | Persist slider/focus changes |
| `POST` | `/api/next_turn` | Advance one turn, return updated state |
| `GET`  | `/api/health` | Health check |

### Gameplay action endpoints

| Method | Path                      | Description                                                            |
| ------ | ------------------------- | ---------------------------------------------------------------------- |
| `POST` | `/api/build_ship`         | Enqueue a ship for production at a star system                         |
| `POST` | `/api/move_ship`          | Issue a movement order (inter-star or to planet orbit)                 |
| `POST` | `/api/create_ship_design` | Create a new custom ship design for a player                           |
| `POST` | `/api/delete_ship_design` | Delete a player's custom ship design                                   |
| `POST` | `/api/colonize`           | Colonize an unowned planet with a colony ship                          |
| `POST` | `/api/land_colonists`     | Land colony pods from ships onto an owned planet                       |
| `POST` | `/api/land_troops`        | Move troop ships into orbit of an enemy planet (prepares for invasion) |
| `POST` | `/api/store_research`     | Set research allocation, target techs, focus                           |
| `POST` | `/api/intercept`          | Intercept an enemy ship during FTL transit                             |
| `POST` | `/api/toggle_blockade`    | Activate/deactivate a blockade on a star system                        |

### Build queue endpoints

| Method | Path                           | Description                                  |
| ------ | ------------------------------ | -------------------------------------------- |
| `POST` | `/api/remove_build_queue_item` | Cancel a specific build queue item           |
| `POST` | `/api/reorder_build_queue`     | Reorder items in a star system's build queue |

### Ship transit endpoints

| Method | Path                          | Description                                           |
| ------ | ----------------------------- | ----------------------------------------------------- |
| `POST` | `/api/cancel_ship_transit`    | Cancel FTL transit, return ship to origin star        |
| `POST` | `/api/cancel_dispatched_ship` | Cancel a ship dispatched this turn (before next_turn) |

### Fleet management endpoints

| Method | Path                     | Description                            |
| ------ | ------------------------ | -------------------------------------- |
| `POST` | `/api/combine_ships`     | Create a new fleet from a set of ships |
| `POST` | `/api/disband_fleet`     | Disband a fleet, freeing ships         |
| `POST` | `/api/remove_from_fleet` | Remove a single ship from its fleet    |
| `POST` | `/api/fleet_rename`      | Rename an existing fleet               |
| `POST` | `/api/assign_to_fleet`   | Assign ships to an existing fleet      |
| `POST` | `/api/merge_fleets`      | Merge one fleet into another           |

### Battle/results endpoints

| Method | Path                 | Description                           |
| ------ | -------------------- | ------------------------------------- |
| `POST` | `/api/clear_battles` | Clear all battle results for a player |
| `POST` | `/api/clear_battle`  | Clear a single battle result by ID    |

### Game save/load endpoints

| Method | Path               | Description                                               |
| ------ | ------------------ | --------------------------------------------------------- |
| `GET`  | `/api/export_game` | Export full game state as a JSON snapshot                 |
| `POST` | `/api/import_game` | Import a game state snapshot (restores full runtime data) |

### Testing endpoints

| Method | Path                    | Description                                             |
| ------ | ----------------------- | ------------------------------------------------------- |
| `POST` | `/api/seed_test_galaxy` | Seed a deterministic test galaxy (only when `E2E=true`) |

Validation functions live in `packages/shared/` and are reused in both server and client.

## Source files to know

### `packages/shared/src/`

| File | Purpose |
|------|---------|
| `types/generated.ts` | **Auto-generated** DB row types — do not edit |
| `types/planet.ts` | `Planet`, `PlanetStats`, `PlanetWithStats` |
| `types/player.ts` | `Player`, `PlayerPublic` |
| `types/star.ts` | `Star` |
| `types/tech.ts` | `Tech`, `TechCategory`, `TECH_CATEGORIES`, `CATEGORY_CONFIG` |
| `types/ship.ts` | `Ship`, `ShipDesign`, `ShipBuildQueueItem`, `Fleet`, `BattleResult`, `GroundBattleResult`, `BattleReport` |
| `types/api.ts` | Request/response types for all API endpoints, `GameStateResponse`, `ApiResearchState` |
| `types/replay.ts` | `GameSnapshot`, `ReplayFile` — game save/load serialization |
| `config/generatedConstants.ts` | **Auto-generated** game constants — do not edit |
| `config/shipComponents.ts` | `HULL_ORDER`, ship validation, cost/HP/attack |
| `config/userWritableColumns.ts` | `USER_WRITABLE_COLUMNS` — columns the client may write per table |
| `config/galaxyScale.ts` | `GALAXY_SCALE`, `formatKpc()` |
| `config/planetSizeClasses.ts` | `PLANET_SIZE_CLASS`, `getPlanetSizeClass()` — CSS class mapping for planet sizes |
| `game/planetStats.ts` | `calculatePlanetStats()`, `calculateResearchOutput()`, `computeMinEcoPct()`, `effectiveMaxPop()` |
| `game/turnSimulation.ts` | `applyTurnToPlanet()`, `applyTurnForPlayer()` |
| `game/terraforming.ts` | `ENVIRONMENTS`, `canTerraform()`, `applyTerraforming()`, `estimateTerraformingTurns()` |
| `game/colonization.ts` | `getEnvironmentTier()`, `isEnvironmentColonizable()`, `parseColonizableEnv()` |
| `game/techCompletion.ts` | `computeCompletionChance()`, `processTechCompletion()` |
| `game/shipCombat.ts` | `resolveCombat()`, `resolveLocationCombat()` |
| `game/shipMovement.ts` | `starDistance()`, `advanceFTLShip()`, `computeReachableStars()` |
| `game/shipProduction.ts` | `advanceBuildQueue()`, `turnsToComplete()` |
| `game/shipRepair.ts` | `applyShipRepairs()` — restore damaged ships using production points |
| `game/research.ts` | `computeTechBonuses()`, `arePrerequisitesMet()`, `computeVisibleTechIds()` |
| `game/populationGrowth.ts` | `calculatePopulationGrowth()` |
| `game/sliders.ts` | `ensureSliderSum`, `applySliderChange`, `transferFocus` |
| `game/userInputValidation.ts` | `validateSliderValue()`, `validateLockedSliders()` |
| `game/visibility.ts` | `computeVisibleShips()` |
| `game/blockade.ts` | `isStarBlockadedBy()`, `getBlockadingPlayerIds()`, `isPlayerBlockadedAtStar()` |
| `game/fleet.ts` | `autoFleetName()`, `removeFromFleet()` |
| `game/groundCombat.ts` | `resolveGroundCombat()`, `computePlanetTroops()`, `computeFleetTroops()` |
| `game/interception.ts` | `canIntercept()`, `isWithinInterceptRange()`, `resolveInterception()` |
| `game/resourceWaste.ts` | `detectResourceWaste()` — detects wasted GDP/PP/research across the empire |
| `game/resolveTechEffects.ts` | `resolveTechEffects()` — resolves placeholder tokens in tech effect strings |
| `game/shipGrouping.ts` | `groupShipsByFleet()`, `buildShipMenuEntries()`, `canAllShipsMove()` |

### `packages/shared/scripts/`

| File | Purpose |
|------|---------|
| `generate-types.ts` | schema.sql DDL → `types/generated.ts` |
| `generate-constants.ts` | schema.sql seed data → `config/generatedConstants.ts` |
| `__tests__/generate-types.test.ts` | Tests for type generation script |

### `packages/server/src/`

| File | Purpose |
|------|---------|
| `index.ts` | Server entry point — Fastify app setup, route registration, CORS |
| `config.ts` | Server configuration (port, host, DB driver, SQLite file) |
| `db/translateSchema.ts` | MySQL→SQLite DDL translation |
| `db/connection.ts` | SQLite/MySQL pool (chosen by `DB_DRIVER`) |
| `db/resetDatabase.ts` | `resetDb()` — drop all tables and recreate from schema.sql |
| `db/sqlitePool.ts` | SQLite pool adapter compatible with mysql2/promise interface |
| `db/repositories/*.ts` | CRUD repos (13 repos; SQL must be SQLite+MySQL portable) |
| `galaxy/generator.ts` | `generateGalaxy()` — PNG → stars/planets/homeworlds |
| `galaxy/galaxyHelpers.ts` | Pure galaxy generation helpers |
| `galaxy/combatArena.ts` | `generateCombatArena()` — single-star combat arena for testing |
| `routes/gameStateHelper.ts` | `buildGameStateResponse()` — constructs full API response from DB |
| `routes/newGalaxy.ts` | `POST /api/new_galaxy` |
| `routes/gameData.ts` | `POST /api/get_player_game_data` |
| `routes/userInput.ts` | `POST /api/store_user_input` |
| `routes/nextTurn.ts` | `POST /api/next_turn` |
| `routes/buildShip.ts` | `POST /api/build_ship` |
| `routes/moveShip.ts` | `POST /api/move_ship` |
| `routes/colonize.ts` | `POST /api/colonize` |
| `routes/createShipDesign.ts` | `POST /api/create_ship_design` |
| `routes/deleteShipDesign.ts` | `POST /api/delete_ship_design` |
| `routes/landColonists.ts` | `POST /api/land_colonists` |
| `routes/landTroops.ts` | `POST /api/land_troops` |
| `routes/storeResearch.ts` | `POST /api/store_research` |
| `routes/intercept.ts` | `POST /api/intercept` |
| `routes/toggleBlockade.ts` | `POST /api/toggle_blockade` |
| `routes/removeBuildQueueItem.ts` | `POST /api/remove_build_queue_item` |
| `routes/reorderBuildQueue.ts` | `POST /api/reorder_build_queue` |
| `routes/cancelShipTransit.ts` | `POST /api/cancel_ship_transit` |
| `routes/cancelDispatchedShip.ts` | `POST /api/cancel_dispatched_ship` |
| `routes/combineShips.ts` | `POST /api/combine_ships` |
| `routes/disbandFleet.ts` | `POST /api/disband_fleet` |
| `routes/removeFromFleet.ts` | `POST /api/remove_from_fleet` |
| `routes/fleetRename.ts` | `POST /api/fleet_rename` |
| `routes/assignToFleet.ts` | `POST /api/assign_to_fleet` |
| `routes/mergeFleets.ts` | `POST /api/merge_fleets` |
| `routes/clearBattles.ts` | `POST /api/clear_battles`, `POST /api/clear_battle` |
| `routes/exportGame.ts` | `GET /api/export_game`, `POST /api/import_game` |
| `routes/seedTestGalaxy.ts` | `POST /api/seed_test_galaxy` (only when `E2E=true`) |
| `ai/applier.ts` | Delegates AI actions to services — no direct DB access |
| `ai/strategies.ts` | `AiStrategy` interface, `HeuristicStrategy`, `RlStrategy` |
| `services/colonize.ts` | Colonize a planet (ownership, blockade, environment checks) |
| `services/moveShip.ts` | Move ship inter-star or intra-system (blockade, range checks) |
| `services/buildShip.ts` | Enqueue ship production at a star |
| `services/createShipDesign.ts` | Create and validate a new ship design |
| `services/landColonists.ts` | Land colony pods on an owned planet |
| `services/storeResearch.ts` | Set research allocation, focus, and current tech |
| `services/setPlanetSliders.ts` | Set all five resource sliders on an owned planet |
| `services/setEmpireFocus.ts` | Set empire focus for a player |
| `services/checkVictory.ts` | `checkVictory()` — elimination/victory detection based on planet ownership |
| `services/types.ts` | `ServiceResult<T>`, `ok()`, `fail()` helpers |

### `packages/client/src/`

| File | Purpose |
|------|---------|
| `App.svelte` | Root component — main UI orchestrator: header, map, sidebar, modals, state wiring, end-turn flow |
| `main.ts` | Entry point — `mount(App)` Svelte 5 bootstrap |
| `api/client.ts` | HTTP client wrapping all REST endpoints via `fetch`+`JSON` |
| `lib/PlanetPanel.svelte` | Planet detail; imports prediction functions from shared |
| `lib/GameMap.svelte` | SVG galaxy map with pan/zoom |
| `lib/ShipPanel.svelte` | Ship design, build queue, movement, colonization |
| `lib/StarPanel.svelte` | Star system detail panel |
| `lib/PlayerInfo.svelte` | Player status bar |
| `lib/BattleModal.svelte` | Single battle result modal |
| `lib/BattleReportsModal.svelte` | List of battle reports modal |
| `lib/DetectedShipModal.svelte` | Enemy ship detail popup |
| `lib/PlanetsModal.svelte` | Planet overview modal |
| `lib/PlayersModal.svelte` | Player list/status modal |
| `lib/ResearchModal.svelte` | Research progress and category allocation modal |
| `lib/ShipDesignModal.svelte` | Ship design CRUD modal |
| `lib/ShipRow.svelte` | Individual ship row in ship lists |
| `lib/TechTreeModal.svelte` | Tech tree visualization modal |
| `lib/ReplayOverlay.svelte` | Replay controls overlay |
| `lib/VictoryScreen.svelte` | Victory/defeat end-of-game overlay |
| `lib/Toast.svelte` | Toast notification component |
| `lib/mapView.ts` | Pan/zoom state machine for SVG galaxy map |
| `lib/planetSync.ts` | `syncSelectedPlanet()` — keeps selected planet in sync after store updates |
| `stores/gameStore.ts` | Svelte stores + pending-input queue (localStorage persistence) |

### `packages/ai/src/`

| File                  | Purpose                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `index.ts`            | `runAITurn()` — orchestrates planet, research, and ship strategies                          |
| `types.ts`            | `AiGameState` interface, `AiAction` discriminated union types                               |
| `scoring.ts`          | Evaluation helpers: distance, ownership, reachability, threat detection, blockade awareness |
| `planetStrategy.ts`   | Per-planet slider allocation via grid search optimization                                   |
| `researchStrategy.ts` | Tech scoring and research allocation by category                                            |
| `shipStrategy.ts`     | Ship design creation, build queue management, movement, colonization, invasion targeting    |

### `packages/ai-rl/src/`

| File                | Purpose                                                                             |
| ------------------- | ----------------------------------------------------------------------------------- |
| `config.py`         | Hyperparameters: model architecture, PPO training config, environment settings      |
| `state_encoder.py`  | Encodes `AiGameState` JSON into fixed-size numpy tensors                            |
| `model.py`          | PyTorch `SliderModel`: Transformer encoder with per-planet slider head + value head |
| `action_decoder.py` | Decodes model output logits to `SetPlanetSliders` actions                           |
| `reward.py`         | Shaped reward: empire growth, expansion, research bonuses, pollution penalties      |
| `game_env.py`       | Gymnasium-compatible environment wrapping the game server HTTP API                  |
| `train.py`          | PPO training loop with parallel game server subprocesses                            |
| `eval.py`           | Evaluation script: runs games against heuristic AI, reports win rate                |
| `ml_server.py`      | Flask HTTP server exposing `POST /api/ai_turn` for RL inference                     |

## Suggest commit message

**Whenever code is changed, suggest a commit message** after the changes are done. Use the format:

```
commit message:

[type]: Short description of reason for change (max 50 chars)

[body with detailed explanation of what was changed and why, wrapped at 72 chars.]
```

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`

## Testing

Tests use Vitest. E2E tests use Playwright. Add tests for new features and bug fixes.
**Do NOT use head/tail** with fewer than 40 lines, otherwise important context may be lost.

- **Shared unit tests:** `src/game/__tests__/` — use `planet()`/`player()` from `fixtures.ts`
- **Shared config tests:** `src/config/__tests__/` — ship components, user writable columns, galaxy scale, planet size classes
- **Codegen tests:** `scripts/__tests__/generate-types.test.ts` — inline schemas, no DB
- **AI tests:** `src/__tests__/` — runAITurn, scoring, ship priority
- **Server integration:** `src/__tests__/` — in-memory SQLite via `testDb.ts`
- **Server galaxy tests:** `src/galaxy/__tests__/` — generator and helpers
- **Client tests:** `src/lib/__tests__/` — mapView, planetSync, gamemap integration
- **Client store tests:** `src/stores/__tests__/gameStore.test.ts`
- **RL tests:** `packages/ai-rl/__tests__/test_training_pipeline.py` — training pipeline smoke test
- **E2E:** `packages/e2e/tests/` — Playwright, 4 parallel workers, each with isolated server+DB
  - Run all: `npm run e2e`
  - Single file: `npm run e2e -- tests/file.spec.ts`
  - By name grep: `npm run e2e -- -g "pattern"`
  - HTML report: `npm run test:report -w packages/e2e`
  - **Handling large e2e output:** `npm run e2e` produces large output (detailed stacks for every failure). Redirect to avoid token overflow:
    ```bash
    npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
    ```

All SQL in repos must be SQLite+MySQL compatible.

## LSP

LSP errors after code changes might be stale. **Always rebuild before fixing LSP errors.**

## Documentation

Whenever game mechanics are changed or added, update docs in `docs/` accordingly. Docs are built with Sphinx from Markdown sources, with API reference generated by TypeDoc.

```bash
npm run docs       # TypeDoc + Sphinx
npm run docs:api   # TypeDoc only (shared, ai, server)
npm run docs:html  # Sphinx only (faster rebuild)
```

Requires `uv`. Sync: `cd docs && uv sync`.

## CI/CD

Three GitHub Actions workflows, all triggered on `push` to `main`/`master` and on `pull_request`:

| Workflow   | What it does                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------- |
| `test.yml` | `npm ci` → `npm run build` → Vitest for shared, ai, server, client                                 |
| `e2e.yml`  | `npm ci` → Playwright browser install → `npm run build` → `npm run e2e` (4 workers, 1 retry)       |
| `docs.yml` | `npm ci` → `uv sync --directory docs` → `npm run docs:api` → Sphinx with `-W` (warnings as errors) |

See [docs/contributing.md](docs/contributing.md) for the Svelte state management pattern.
