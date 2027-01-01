# Contributing

## Development workflow

### Prerequisites

- Node.js 24 (CI/container default; Playwright requires ≥ 20)
- `npm`
- Python 3.10+ (for RL training)
- `uv` (for docs tooling)

### Quick start

```bash
npm install          # install all workspace dependencies
npm run build        # compile all packages (shared → ai → server → client)
npm run dev          # start server (:3100) + client (:5173) concurrently
```

### Key commands

```bash
npm run dev -w packages/server    # Fastify dev server only
npm run dev -w packages/client    # Vite dev server only (proxies /api → :3100)
npm run build                     # full build (always build whole workspace)
npm run codegen -w packages/shared  # regenerate types + constants from schema.sql
npm run test                      # full test suite
npm run test -w packages/shared   # shared unit tests only
npm run test -w packages/server   # server unit + integration tests
npm run trainer -w packages/server -- --configs trainer-config.json  # AI vs AI training games
npm run lint                      # oxlint across all packages
npm run lint:md                   # markdownlint across markdown files
npm run lint:all                  # oxlint + markdownlint + prettier check
npm run e2e                       # build all packages, then run Playwright end-to-end tests
npm run e2e > .opencode/e2e.log 2>&1   # redirect e2e output to avoid token overflow
npm run docs                      # TypeDoc + Sphinx documentation build
```

## Single source of truth

**`schema.sql` is the single source of truth for all game data.** Never hardcode game data in TypeScript or Python — derive it from schema seeds.

```text
schema.sql (define) → codegen (generate) → TypeScript/Python (consume)
```

Run `npm run codegen -w packages/shared` after every schema change. The codegen generates:

- `src/types/generated.ts` — raw DB row types (auto-generated, do not edit)
- `src/config/generatedConstants.ts` — constants like ENVIRONMENTS, TECH_CATEGORIES, etc.

## Package responsibility

| Package           | Responsibility                             | Imports from               |
| ----------------- | ------------------------------------------ | -------------------------- |
| `packages/shared` | Game mechanics — pure logic, no DB/HTTP    | Nothing                    |
| `packages/server` | DB persistence + HTTP API                  | `@mooo/shared`, `@mooo/ai` |
| `packages/client` | UI only — predictions use shared functions | `@mooo/shared`             |
| `packages/ai`     | Heuristic AI decisions                     | `@mooo/shared`             |
| `packages/ai-rl`  | RL AI — training and inference             | HTTP API + JSON config     |
| `packages/e2e`    | Playwright end-to-end tests                | HTTP API                   |

### Rules

- **Game mechanics → `packages/shared/src/game/`**. Never in routes or UI.
- **Types → `packages/shared/src/types/`**. Do not edit `generated.ts` by hand.
- **DB operations → `packages/server/src/db/repositories/`**. SQL must be SQLite+MySQL portable.
- **Route handlers orchestrate, not compute.** Call shared game logic, then persist.
- **AI actions go through services.** All game-mutating logic lives in `packages/server/src/services/`. Route handlers and the AI applier both call these — never write DB logic in `ai/applier.ts` directly.

## Testing strategy

Use test-driven development whenever implementing a new feature:

- **Game mechanics** → unit tests in `packages/shared/src/game/__tests__/`
- **API routes** → integration tests in `packages/server/src/__tests__/`
- **UI features** → e2e tests in `packages/e2e/tests/`
- **AI logic** → unit tests in `packages/ai/src/__tests__/`

Use `planet()` / `player()` fixtures from `packages/shared/src/game/__tests__/fixtures.ts`.

## Svelte state management pattern

**Canonical pattern for editable props: `localX` + `effectiveX = $derived(localX ?? prop)`**

When a component receives a value from a prop that the user can edit (sliders, allocation, focus, locked), use this pattern:

```ts
/** Local edits — `null` means "use server values". */
let localSliders: Record<SliderKey, number> | null = $state(null);
let localFocus: SliderKey | null = $state(null);
let localLocked: Set<SliderKey> | null = $state(null);

// Derive from local edits OR fall back to prop (always valid, never zero-initialized)
const effectiveSliders = $derived(localSliders ?? sliderStateFromPlanet(planet));
const effectiveFocus = $derived(localFocus ?? focusFromPlanet(planet));
const effectiveLocked = $derived(localLocked ?? parseLockedSliders(planet.lockedSliders));

// Detect prop changes (e.g. next turn, planet switch) and discard stale local edits
let prevPlanetId = $state(0);
let prevTurn = $state(0);
$effect(() => {
  const currentPlanetId = planet.id;
  const currentTurn = $turn;
  if (prevPlanetId !== 0 && (currentPlanetId !== prevPlanetId || currentTurn !== prevTurn)) {
    localSliders = null;
    localFocus = null;
    localLocked = null;
  }
  prevPlanetId = currentPlanetId;
  prevTurn = currentTurn;
});
```

Handler pattern — initialize `localX` from `effectiveX` on first edit, then mutate `localX`:

```ts
function handleSliderChange(key: SliderKey, newValue: number) {
  if (localSliders === null) localSliders = { ...effectiveSliders };
  localSliders = applySliderChange(localSliders, key, newValue, effectiveFocus, effectiveLocked);
  // ... persist
}
```

**Why this pattern:**

- `$derived` evaluates eagerly during render, before `$effect` runs — zero-initialized `$state` causes `ensureSliderSum` crashes
- `effectiveX` always has a valid value (from prop) regardless of `localX` being null
- All template references and `$derived` computations use `effectiveX`
- `$effect` tracks identity changes (planet id, turn, prop reference) to clear stale edits
- **Never** initialize `$state` from a prop and then sync in `$effect` — this causes Svelte warnings and race conditions

**Files using this pattern:** `ResearchModal.svelte`

`PlanetPanel.svelte` instead derives its editable values from the reactive pending-planet
updates in `stores/pendingInput.ts`, so multiple panels for the same planet stay synchronized.

### Client view models and store boundaries

- `stores/gameState.ts` stores only the displayed server response and guards commits by request token and source.
- `stores/pendingInput.ts` owns queued edits and their `localStorage` reconciliation.
- `stores/localViewState.ts` owns local UI state such as selected planets and battle read markers.
- `stores/replayState.ts` owns replay position and playback state.
- `lib/viewModel/gameContext.ts` builds the canonical effective allocations, tech bonuses and projected planets once.
- `lib/viewModel/*.ts` are pure selectors consumed by components for finance, research, production, selection and fleets.
- `lib/app/gameController.ts` serializes mutations, reloads the full game response after success, and ignores stale requests.
- `lib/app/replayController.ts` sequences replay snapshot loads and separates automatic playback from explicit user pause.

Presentational components render selector output and emit intents; they must not calculate game rules
or patch game state. Add a pure selector or controller function instead.

## Adding a new game mechanic

1. Add data/schema in `packages/server/db/schema.sql` (new column or seed INSERT).
2. Run `npm run codegen -w packages/shared` to regenerate types/constants.
3. Implement the logic as a pure function in `packages/shared/src/game/`.
4. Write unit tests in `packages/shared/src/game/__tests__/`.
5. If the mechanic requires a new API endpoint, add:
   - Validation in `packages/shared/src/game/` (reused by client)
   - A service function in `packages/server/src/services/`
   - A route in `packages/server/src/routes/`
   - A request/response type in `packages/shared/src/types/api.ts`
   - A client wrapper in `packages/client/src/api/client.ts`
6. If the mechanic affects turn simulation, integrate in `applyTurnForPlayer()`.
7. Update `docs/mechanics.md` with the new mechanic.

## Adding a new server API endpoint

1. Define request/response types in `packages/shared/src/types/api.ts`.
2. Create a service function in `packages/server/src/services/`.
3. Create a route handler in `packages/server/src/routes/` — validate input, call service, return result.
4. Add wrapper in `packages/client/src/api/client.ts`.
5. Add API types to `buildGameStateResponse()` if the new data needs to appear in the game state.
6. Write an integration test in `packages/server/src/__tests__/`.
7. Document in the API endpoints section of this guide (`docs/contributing.md`).

## Adding a new client component

1. Create `packages/client/src/lib/ComponentName.svelte`.
2. Use the `localX`/`effectiveX` pattern for any editable props (see Svelte state management section).
3. If the component needs game data, import from `@mooo/shared` — never duplicate game logic.
4. Wire into `App.svelte` or the relevant parent component.
5. Write an e2e test in `packages/e2e/tests/` covering the user interaction flow.

## Schema changes

Any change to `packages/server/db/schema.sql` must be followed by:

```bash
npm run codegen -w packages/shared
npm run build
npm run test
```

The codegen regenerates `types/generated.ts` and `config/generatedConstants.ts`. The build type-checks the new types. The test run validates integration.

## Linting and type checking

```bash
npm run lint         # oxlint across all packages
npm run lint:md      # markdownlint across markdown files
npm run lint:all     # oxlint + markdownlint + prettier check
npm run build        # TypeScript compilation (catches type errors)
```

## Documentation

```bash
npm run docs         # TypeDoc + Sphinx
npm run docs:api     # TypeDoc only
npm run docs:html    # Sphinx only (faster rebuild)
```

When game mechanics change, update `docs/mechanics.md`. When API or architecture changes, update `docs/architecture.md`.

## Commit message format

```text
type: short description (max 50 chars)

Body wrapped at 72 chars with detailed explanation of what changed and why.
```

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`

## Database

SQLite is the default — creates `mooo.db` in the server directory. For MySQL:

```bash
DB_DRIVER=mysql npm run dev -w packages/server
```

All SQL in `packages/server/src/db/repositories/` must be SQLite+MySQL portable. Use standard SQL where possible, avoid driver-specific extensions.

## RL agent development

The RL agent (`packages/ai-rl/`) is a Python package that communicates with the game server over HTTP. Use `uv run` with the package scripts:

```bash
cd packages/ai-rl
uv sync
# Run training (spawns its own game-server subprocesses on ports 4000+)
uv run mooo-rl-train
# Evaluate a checkpoint against the heuristic AI (game server must be running)
uv run mooo-rl-eval --model models/<checkpoint>.pt --games 10
```

The RL agent exposes a Flask server (`ml_server.py`) at `localhost:8080` (override
with `AI_RL_PORT`; optional model via `RL_MODEL_CHECKPOINT`):

```bash
cd packages/ai-rl && uv sync && uv run mooo-rl-serve
```

The game server's `RlStrategy` posts game state to `POST /api/ai_turn` and
receives actions back. Set `AI_RL_URL` to override the RL server URL. The RL
server currently returns only `setPlanetSliders` actions. Supported
`AI_STRATEGY` values are `heuristic` (default), `rl`, and `mixed` (even players
heuristic, odd players RL).

## API endpoints (Fastify)

All endpoints accept/return JSON. `currentPlayer` is an integer — no auth. CORS is enabled via `@fastify/cors` with `origin: true`.

| Method | Path                        | Description                                       |
| ------ | --------------------------- | ------------------------------------------------- |
| `POST` | `/api/new_galaxy`           | Generate stars/planets/players, return game state |
| `POST` | `/api/get_player_game_data` | Full game state for `currentPlayer`               |
| `POST` | `/api/store_user_input`     | Persist slider/focus changes                      |
| `POST` | `/api/next_turn`            | Advance one turn, return updated state            |
| `GET`  | `/api/health`               | Health check                                      |

### Gameplay action endpoints

| Method | Path                                 | Description                                                            |
| ------ | ------------------------------------ | ---------------------------------------------------------------------- |
| `POST` | `/api/build_ship`                    | Enqueue a ship for production at a star system                         |
| `POST` | `/api/move_ship`                     | Issue a movement order (inter-star or to planet orbit)                 |
| `POST` | `/api/create_ship_design`            | Create a new custom ship design for a player                           |
| `POST` | `/api/delete_ship_design`            | Delete a player's custom ship design                                   |
| `POST` | `/api/colonize`                      | Colonize an unowned planet with a colony ship                          |
| `POST` | `/api/land_colonists`                | Land colony pods from ships onto an owned planet                       |
| `POST` | `/api/land_troops`                   | Move troop ships into orbit of an enemy planet (prepares for invasion) |
| `POST` | `/api/transfer_troops`               | Refill an interstellar troop ship from in-system transports            |
| `POST` | `/api/transfer_all_troops`           | Refill eligible interstellar troop ships at a star in one batch        |
| `POST` | `/api/store_research`                | Set research allocation, target techs, focus                           |
| `POST` | `/api/intercept`                     | Intercept an enemy ship during FTL transit                             |
| `POST` | `/api/toggle_blockade`               | Activate/deactivate a blockade on a star system                        |
| `POST` | `/api/set_attack_targets`            | Set attack target selection for ships and planetary defense            |
| `POST` | `/api/toggle_defend_only`            | Toggle defend-only/stand-down mode for ships                           |
| `POST` | `/api/set_deployment_target`         | Set a ship's deployment target star                                    |
| `POST` | `/api/change_all_deployment_targets` | Change deployment targets for multiple ships                           |
| `POST` | `/api/allocate_credits`              | Allocate credits to ships/production                                   |
| `POST` | `/api/build_trade_goods`             | Build trade goods at a star                                            |
| `POST` | `/api/scrap_ship`                    | Scrap a ship for credits/PP                                            |

### Build queue endpoints

| Method | Path                           | Description                                  |
| ------ | ------------------------------ | -------------------------------------------- |
| `POST` | `/api/remove_build_queue_item` | Cancel a specific build queue item           |
| `POST` | `/api/reorder_build_queue`     | Reorder items in a star system's build queue |
| `POST` | `/api/repeat_queue_item`       | Toggle/set repeat mode on a build queue item |

### Ship transit endpoints

| Method | Path                          | Description                                           |
| ------ | ----------------------------- | ----------------------------------------------------- |
| `POST` | `/api/cancel_ship_transit`    | Cancel FTL transit, return ship to origin star        |
| `POST` | `/api/cancel_dispatched_ship` | Cancel a ship dispatched this turn (before next_turn) |
| `POST` | `/api/cancel_orbit`           | Cancel a ship's planet-orbit order                    |
| `POST` | `/api/cancel_sends`           | Cancel queued sends (e.g. colonist/troop transfers)   |

### Fleet management endpoints

| Method | Path                     | Description                            |
| ------ | ------------------------ | -------------------------------------- |
| `POST` | `/api/combine_ships`     | Create a new fleet from a set of ships |
| `POST` | `/api/disband_fleet`     | Disband a fleet, freeing ships         |
| `POST` | `/api/remove_from_fleet` | Remove a single ship from its fleet    |
| `POST` | `/api/fleet_rename`      | Rename an existing fleet               |
| `POST` | `/api/assign_to_fleet`   | Assign ships to an existing fleet      |
| `POST` | `/api/merge_fleets`      | Merge one fleet into another           |

### Credits, trade and diplomacy endpoints

| Method | Path                               | Description                                                       |
| ------ | ---------------------------------- | ----------------------------------------------------------------- |
| POST   | `/api/send_gift`                   | Gift credits, technologies, and/or planets without a treaty       |
| POST   | `/api/trade_tech`                  | Propose/execute a tech trade                                      |
| POST   | `/api/offer_treaty`                | Offer any treaty type with optional sweeteners                    |
| POST   | `/api/break_treaty`                | Break an explicit active treaty/agreement type                    |
| POST   | `/api/treaty_negotiation_context`  | Get player transferable assets for the diplomacy offer card       |
| POST   | `/api/accept_treaty_counter_offer` | Accept an AI counter-offer deterministically                      |
| POST   | `/api/resolve_treaty_offer`        | Accept, decline, acknowledge, or counter a paused AI treaty offer |
| POST   | `/api/offer_tribute`               | Offer a multi-turn tribute agreement                              |
| POST   | `/api/break_tribute`               | Break an active tribute agreement                                 |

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

| Method | Path                         | Description                                             |
| ------ | ---------------------------- | ------------------------------------------------------- |
| `POST` | `/api/seed_test_galaxy`      | Seed a deterministic test galaxy (only when `E2E=true`) |
| `POST` | `/api/seed_fast_test_galaxy` | Seed a small fast-test galaxy (only when `E2E=true`)    |
| `POST` | `/api/seed_war_test_galaxy`  | Seed a war-test galaxy (only when `E2E=true`)           |

Validation functions live in `packages/shared/` and are reused in both server and client.

## Source files to know

### `packages/shared/src/`

| File                                                                  | Purpose                                                                                                   |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `types/generated.ts`                                                  | **Auto-generated** DB row types — do not edit                                                             |
| `types/planet.ts`                                                     | `Planet`, `PlanetStats`, `PlanetWithStats`                                                                |
| `types/player.ts`                                                     | `Player`, `PlayerPublic`                                                                                  |
| `types/star.ts`                                                       | `Star`                                                                                                    |
| `types/tech.ts`                                                       | `Tech`, `TechCategory`, `CATEGORY_CONFIG`                                                                 |
| `types/ship.ts`                                                       | `Ship`, `ShipDesign`, `ShipBuildQueueItem`, `Fleet`, `BattleResult`, `GroundBattleResult`, `BattleReport` |
| `types/api.ts`                                                        | Request/response types for all API endpoints, `GameStateResponse`, `ApiResearchState`                     |
| `types/replay.ts` (plus shared replay validation/version enforcement) | `GameSnapshot`, `ReplayFile` — game save/load serialization                                               |
| `config/generatedConstants.ts`                                        | **Auto-generated** game constants — do not edit                                                           |
| `config/shipComponents.ts`                                            | ship validation, cost/HP/attack, troop capacity helpers                                                   |
| `config/userWritableColumns.ts`                                       | `USER_WRITABLE_COLUMNS` — columns the client may write per table                                          |
| `config/galaxyScale.ts`                                               | `formatKpc()`                                                                                             |
| `config/planetSizeClasses.ts`                                         | `PLANET_SIZE_CLASS`, `getPlanetSizeClass()` — CSS class mapping derived from generated planet sizes       |
| `game/planetStats.ts`                                                 | `calculatePlanetStats()`, `calculateResearchOutput()`, `computeMinEcoPct()`, `effectiveMaxPop()`          |
| `game/turnSimulation.ts`                                              | `applyTurnToPlanet()`, `applyTurnForPlayer()`                                                             |
| `game/terraforming.ts`                                                | `ENVIRONMENTS`, `canTerraform()`, `applyTerraforming()`, `estimateTerraformingTurns()`                    |
| `game/colonization.ts`                                                | `getEnvironmentTier()`, `isEnvironmentColonizable()`, `parseColonizableEnv()`                             |
| `game/techCompletion.ts`                                              | `computeCompletionChance()`, `processCategoryLevelCompletion()`                                           |
| `game/planetaryDefense.ts`                                            | `computeDefenseStats()`, `resolveLocationCombatWithDefense()`, best component helpers                     |
| `game/shipCombat.ts`                                                  | `resolveCombatDetailed()`, `resolveLocationCombatDetailed()`                                              |
| `game/shipMovement.ts`                                                | `starDistance()`, `advanceFTLShip()`, `computeReachableStars()`                                           |
| `game/shipProduction.ts`                                              | `advanceBuildQueue()`                                                                                     |
| `game/shipRepair.ts`                                                  | `applyShipRepairs()` — restore damaged ships using production points                                      |
| `game/research.ts`                                                    | `computeTechBonuses()`, `arePrerequisitesMet()`, `computeVisibleTechIds()`                                |
| `game/populationGrowth.ts`                                            | `calculatePopulationGrowth()`                                                                             |
| `game/sliders.ts`                                                     | `ensureSliderSum`, `applySliderChange`, `transferFocus`                                                   |
| `game/userInputValidation.ts`                                         | `validateSliderValue()`, `validateLockedSliders()`                                                        |
| `game/visibility.ts`                                                  | `computeVisibleShips()`                                                                                   |
| `game/blockade.ts`                                                    | `getBlockadingPlayerIds()`, `isPlayerBlockadedAtStar()`                                                   |
| `game/fleet.ts`                                                       | `autoFleetName()`, `removeFromFleet()`                                                                    |
| `game/groundCombat.ts`                                                | `resolveGroundCombat()`, `computeFleetTroops()`, troop defaults                                           |
| `game/interception.ts`                                                | `canIntercept()`, `isWithinInterceptRange()`, `resolveInterception()`                                     |
| `game/resourceWaste.ts`                                               | `detectResourceWaste()` — detects wasted GDP/PP/research across the empire                                |
| `game/resolveTechEffects.ts`                                          | `resolveTechEffects()` — resolves placeholder tokens in tech effect strings                               |
| `game/shipGrouping.ts`                                                | `groupShipsByFleet()`, `buildShipMenuEntries()`, `canAllShipsMove()`                                      |

### `packages/shared/scripts/`

| File                               | Purpose                                                                                       |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `generate-types.ts`                | schema.sql DDL → `types/generated.ts` (includes runtime tables)                               |
| `generate-constants.ts`            | schema.sql seed rows → `config/generatedConstants.ts`                                         |
| `src/schema.ts`                    | Pure schema SQL utilities (preamble stripping, statement splitting, MySQL→SQLite translation) |
| `generate-constants.ts`            | schema.sql seed data → `config/generatedConstants.ts`                                         |
| `__tests__/generate-types.test.ts` | Tests for type generation script                                                              |

### `packages/server/src/`

| File                                          | Purpose                                                                                                              |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                                    | Server entry point — Fastify app setup, route registration, CORS                                                     |
| `config.ts`                                   | Server configuration (port, host, DB driver, SQLite file)                                                            |
| `db/connection.ts`                            | SQLite/MySQL pool (chosen by `DB_DRIVER`)                                                                            |
| `db/resetDatabase.ts`                         | `resetDb()` — drop all tables and recreate from schema.sql                                                           |
| `db/sqlitePool.ts`                            | SQLite pool adapter compatible with mysql2/promise interface                                                         |
| `db/repositories/*.ts`                        | CRUD repos (16 repos; SQL must be SQLite+MySQL portable)                                                             |
| `galaxy/generator.ts`                         | `generateGalaxy()` — PNG → stars/planets/homeworlds                                                                  |
| `galaxy/galaxyHelpers.ts`                     | Pure galaxy generation helpers                                                                                       |
| `galaxy/combatArena.ts`                       | `generateCombatArena()` — single-star combat arena for testing                                                       |
| `services/gameState.ts`                       | `buildGameStateResponse()` — constructs full API response from DB                                                    |
| `routes/newGalaxy.ts`                         | `POST /api/new_galaxy`                                                                                               |
| `routes/gameData.ts`                          | `POST /api/get_player_game_data`                                                                                     |
| `routes/userInput.ts`                         | `POST /api/store_user_input`                                                                                         |
| `routes/nextTurn.ts`                          | `POST /api/next_turn`                                                                                                |
| `routes/buildShip.ts`                         | `POST /api/build_ship`                                                                                               |
| `routes/moveShip.ts`                          | `POST /api/move_ship`                                                                                                |
| `routes/colonize.ts`                          | `POST /api/colonize`                                                                                                 |
| `routes/createShipDesign.ts`                  | `POST /api/create_ship_design`                                                                                       |
| `routes/deleteShipDesign.ts`                  | `POST /api/delete_ship_design`                                                                                       |
| `routes/landColonists.ts`                     | `POST /api/land_colonists`                                                                                           |
| `routes/landTroops.ts`                        | `POST /api/land_troops`                                                                                              |
| `routes/transferTroops.ts`                    | `POST /api/transfer_troops`                                                                                          |
| `routes/storeResearch.ts`                     | `POST /api/store_research`                                                                                           |
| `routes/intercept.ts`                         | `POST /api/intercept`                                                                                                |
| `routes/toggleBlockade.ts`                    | `POST /api/toggle_blockade`                                                                                          |
| `routes/removeBuildQueueItem.ts`              | `POST /api/remove_build_queue_item`                                                                                  |
| `routes/reorderBuildQueue.ts`                 | `POST /api/reorder_build_queue`                                                                                      |
| `routes/cancelShipTransit.ts`                 | `POST /api/cancel_ship_transit`                                                                                      |
| `routes/cancelDispatchedShip.ts`              | `POST /api/cancel_dispatched_ship`                                                                                   |
| `routes/cancelOrbit.ts`                       | `POST /api/cancel_orbit`                                                                                             |
| `routes/cancelSends.ts`                       | `POST /api/cancel_sends`                                                                                             |
| `routes/scrapShip.ts`                         | `POST /api/scrap_ship`                                                                                               |
| `routes/repeatQueueItem.ts`                   | `POST /api/repeat_queue_item`                                                                                        |
| `routes/allocateCredits.ts`                   | `POST /api/allocate_credits`                                                                                         |
| `routes/buildTradeGoods.ts`                   | `POST /api/build_trade_goods`                                                                                        |
| `routes/setAttackTargets.ts`                  | `POST /api/set_attack_targets`                                                                                       |
| `routes/toggleStandDown.ts`                   | `POST /api/toggle_defend_only`                                                                                       |
| `routes/setDeploymentTarget.ts`               | `POST /api/set_deployment_target`                                                                                    |
| `routes/changeAllDeploymentTargets.ts`        | `POST /api/change_all_deployment_targets`                                                                            |
| `routes/offerTreaty.ts`                       | `POST /api/offer_treaty`                                                                                             |
| `routes/breakTreaty.ts`                       | `POST /api/break_treaty`                                                                                             |
| `routes/resolveTreatyOffer.ts`                | `POST /api/resolve_treaty_offer` — resolves a paused AI offer and resumes next-turn processing                       |
| `routes/offerTribute.ts`                      | `POST /api/offer_tribute`                                                                                            |
| `routes/breakTribute.ts`                      | `POST /api/break_tribute`                                                                                            |
| `routes/sendGift.ts`                          | `POST /api/send_gift`                                                                                                |
| `routes/treatyNegotiation.ts`                 | `POST /api/treaty_negotiation_context`, `POST /api/accept_treaty_counter_offer`                                      |
| `routes/tradeTech.ts`                         | `POST /api/trade_tech`                                                                                               |
| `routes/combineShips.ts`                      | `POST /api/combine_ships`                                                                                            |
| `routes/disbandFleet.ts`                      | `POST /api/disband_fleet`                                                                                            |
| `routes/removeFromFleet.ts`                   | `POST /api/remove_from_fleet`                                                                                        |
| `routes/fleetRename.ts`                       | `POST /api/fleet_rename`                                                                                             |
| `routes/assignToFleet.ts`                     | `POST /api/assign_to_fleet`                                                                                          |
| `routes/mergeFleets.ts`                       | `POST /api/merge_fleets`                                                                                             |
| `routes/clearBattles.ts`                      | `POST /api/clear_battles`, `POST /api/clear_battle`                                                                  |
| `routes/exportGame.ts`                        | `GET /api/export_game`, `POST /api/import_game`                                                                      |
| `routes/seedTestGalaxy.ts`                    | `POST /api/seed_test_galaxy` (only when `E2E=true`)                                                                  |
| `ai/applier.ts`                               | Delegates AI actions to services — no direct DB access                                                               |
| `ai/strategies.ts`                            | `AiStrategy` interface, `HeuristicStrategy`, `RlStrategy`                                                            |
| `ai/config.ts`                                | Loads `AI_CONFIG` / `AI_CONFIG_FILE` / `AI_DIFFICULTY` and resolves per-player difficulty                            |
| `trainer/`                                    | Headless all-AI trainer CLI, runner, metrics, and result types                                                       |
| `services/colonize.ts`                        | Colonize a planet (ownership, blockade, environment checks)                                                          |
| `services/moveShip.ts`                        | Move ship inter-star or intra-system (blockade, range checks)                                                        |
| `services/buildShip.ts`                       | Enqueue ship production at a star                                                                                    |
| `services/createShipDesign.ts`                | Create and validate a new ship design                                                                                |
| `services/landColonists.ts`                   | Land colony pods on an owned planet                                                                                  |
| `services/storeResearch.ts`                   | Set research allocation, focus, and current tech                                                                     |
| `services/setPlanetSliders.ts`                | Set all five resource sliders on an owned planet                                                                     |
| `services/setEmpireFocus.ts`                  | Set empire focus for a player                                                                                        |
| `services/checkVictory.ts`                    | `checkVictory()` — conquest (last player with planets) and diplomacy (all surviving opponents allied) victory checks |
| `services/types.ts`                           | `ServiceResult<T>`, `ok()`, `fail()` helpers                                                                         |
| `services/transferTroops.ts`                  | Troop transfer between ships and land-troop preparation                                                              |
| `services/diplomacyGuards.ts` / `treaties.ts` | Diplomatic state and treaty enforcement helpers                                                                      |
| `services/nextTurn/`                          | Turn pipeline: planet simulation, ship production, AI turns, trade, combat                                           |

### `packages/client/src/`

| File                              | Purpose                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `App.svelte`                      | Root component — main UI orchestrator: header, map, sidebar, modals, state wiring, end-turn flow |
| `main.ts`                         | Entry point — `mount(App)` Svelte 5 bootstrap                                                    |
| `api/client.ts`                   | HTTP client wrapping all REST endpoints via `fetch`+`JSON`                                       |
| `lib/PlanetPanel.svelte`          | Planet detail; imports prediction functions from shared                                          |
| `lib/GameMap.svelte`              | SVG galaxy map with pan/zoom                                                                     |
| `lib/ShipPanel.svelte`            | Ship design, build queue, movement, colonization                                                 |
| `lib/PlayerInfo.svelte`           | Player status bar                                                                                |
| `lib/BattleModal.svelte`          | Single battle result modal                                                                       |
| `lib/BattleReportsModal.svelte`   | List of battle reports modal                                                                     |
| `lib/DetectedShipModal.svelte`    | Enemy ship detail popup                                                                          |
| `lib/PlanetsModal.svelte`         | Planet overview modal                                                                            |
| `lib/ResearchModal.svelte`        | Research progress and category allocation modal                                                  |
| `lib/ShipDesignModal.svelte`      | Ship design CRUD modal                                                                           |
| `lib/ShipRow.svelte`              | Individual ship row in ship lists                                                                |
| `lib/TechTreeModal.svelte`        | Tech tree visualization modal                                                                    |
| `lib/ReplayOverlay.svelte`        | Replay controls overlay                                                                          |
| `lib/VictoryScreen.svelte`        | Victory/defeat end-of-game overlay                                                               |
| `lib/Toast.svelte`                | Toast notification component                                                                     |
| `lib/DiplomacyModal.svelte`       | Diplomacy actions: treaties, tribute, credit/tech transfers                                      |
| `lib/PlayersModal.svelte`         | Player list/status and diplomatic standing modal                                                 |
| `lib/FleetSection.svelte`         | Fleet composition and management section                                                         |
| `lib/ProductionSection.svelte`    | Build queue and ship production section                                                          |
| `lib/StarSidebar.svelte`          | Star selection sidebar and star details                                                          |
| `lib/TransitSection.svelte`       | Ships in FTL transit list                                                                        |
| `lib/SettingsModal.svelte`        | Game/settings modal and galaxy creation                                                          |
| `lib/WasteModal.svelte`           | Resource waste warning modal                                                                     |
| `lib/InterceptModal.svelte`       | FTL interception target selection modal                                                          |
| `lib/ConfirmModal.svelte`         | Generic confirmation modal                                                                       |
| `lib/TargetSelectionModal.svelte` | Reusable multi-target selection modal                                                            |
| `lib/ShipPickerMenu.svelte`       | Ship selection menu                                                                              |
| `lib/TreatyBreakToast.svelte`     | Treaty-break notification toast                                                                  |
| `stores/shipMoveState.ts`         | Ship movement selection state                                                                    |
| `lib/mapView.ts`                  | Pan/zoom state machine for SVG galaxy map                                                        |
| `stores/gameState.ts`             | Server game-state storage, request guards, derived game queries                                  |
| `stores/pendingInput.ts`          | Pending-input queue and `localStorage` persistence                                               |
| `stores/localViewState.ts`        | Selected planets and battle read state                                                           |
| `stores/replayState.ts`           | Replay snapshots, playback and view state                                                        |
| `lib/viewModel/*.ts`              | Pure client selectors for allocations, economy, research, production, selection and fleets       |
| `lib/app/gameController.ts`       | Serialized mutation, full-reload and replay-aware state commits                                  |
| `lib/app/replayController.ts`     | Replay navigation sequencing and pause semantics                                                 |
| `lib/app/session.ts`              | Session adapter composing UI state, selectors and actions                                        |

### `packages/ai/src/`

| File                              | Purpose                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| `index.ts`                        | `runAITurn()` — orchestrates planet, research, ship, and diplomacy strategies            |
| `types.ts`                        | `AiGameState` interface, `AiAction` discriminated union types                            |
| `config.ts`                       | Typed `AiConfig`, defaults, and partial-config resolution                                |
| `difficulty.ts`                   | `easy` / `medium` / `hard` / `impossible` difficulty presets                             |
| `treaties.ts`                     | Treaty-aware attack thresholds, war declarations, and break targets                      |
| `planningContext.ts`              | Per-turn context: state indexes, campaign cache, threat level, projected ship inventory  |
| `scoring.ts`                      | Barrel for state-view, expansion-scoring, and military-scoring helpers                   |
| `stateView.ts` / `military.ts`    | Shared state lookups, threat/fleet scoring, and capability predicates                    |
| `planetStrategy.ts`               | Per-planet slider allocation via grid search optimization                                |
| `researchStrategy.ts`             | Tech scoring and research allocation by category                                         |
| `shipStrategy.ts`                 | Ship design creation, build queue management, movement, colonization, invasion targeting |
| `diplomacyStrategy.ts`            | Treaty offers/breaks, tribute, trade, and tech/credit sharing                            |
| `combatEstimate.ts`               | Invasion feasibility and threat-level estimation helpers                                 |
| `allocation.ts` / `gridSearch.ts` | Slider allocation optimization helpers                                                   |
| `ship/`                           | Ship strategy submodules (movement, production, invasion, etc.)                          |

### `packages/ai-rl/src/`

| File                | Purpose                                                                             |
| ------------------- | ----------------------------------------------------------------------------------- |
| `config.py`         | Hyperparameters, generated slider/planet ordering, PPO settings                     |
| `observation.py`    | Shared observation DTO, feature names/dimensions, validation                        |
| `state_encoder.py`  | Encodes the observation DTO into fixed-size numpy tensors                           |
| `model.py`          | PyTorch `SliderModel`: Transformer encoder with per-planet slider head + value head |
| `action_decoder.py` | Categorical slider-key sampling/log-probs and shared index decoding                 |
| `reward.py`         | Non-overlapping component growth minus one pollution penalty                        |
| `game_env.py`       | Gymnasium-compatible environment wrapping the game server HTTP API                  |
| `train.py`          | PPO training loop with parallel game server subprocesses                            |
| `eval.py`           | Evaluation script: runs games against heuristic AI, reports win rate                |
| `ml_server.py`      | Flask HTTP server exposing `POST /api/ai_turn` for RL inference                     |
