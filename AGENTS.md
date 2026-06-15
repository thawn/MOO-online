# AGENTS.md

## Project overview

Master of Orion Online — a browser-based 4X space strategy game. The stack is an **npm workspaces monorepo** with packages:

- `packages/shared` — `@mooo/shared`: pure TypeScript game logic, types, and config (no runtime deps)
- `packages/ai` — `@mooo/ai`: deterministic heuristic AI for computer opponents
- `packages/ai-rl` — `@mooo/ai-rl`: reinforcement learning AI client (Python, self-play trained)
- `packages/server` — `@mooo/server`: Fastify HTTP API + SQLite (default) or MySQL repositories
- `packages/client` — `@mooo/client`: Svelte + Vite single-page application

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
  ai-rl/    Python RL AI client (PyTorch, self-play, HTTP server)
  server/   Fastify server, SQLite/MySQL repos, galaxy generator
    db/schema.sql  Single source of truth for all configuration
  client/   Svelte + Vite frontend
docs/       Sphinx documentation source (Markdown + MyST)
assets/     Static assets (galaxy map PNGs)
```

Generated/ignored: `packages/*/dist/`, `docs/_api/`, `docs/_build/`.

## Key commands

```bash
npm install                       # install all workspace dependencies
npm run dev                       # start server (:3000) + client (:5173)
npm run dev -w packages/server    # Fastify only
npm run dev -w packages/client    # Vite only (proxies /api → :3000)

npm run build                     # compile shared → ai → server → client
npm run codegen -w packages/shared  # regenerate types + constants from schema.sql

npm run test -w packages/shared   # Vitest unit tests
npm run test -w packages/server  # Vitest unit + integration tests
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

All endpoints accept/return JSON. `currentPlayer` is an integer — no auth.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/new_galaxy` | Generate stars/planets/players, return game state |
| `POST` | `/api/get_player_game_data` | Full game state for `currentPlayer` |
| `POST` | `/api/store_user_input` | Persist slider/focus changes |
| `POST` | `/api/next_turn` | Advance one turn, return updated state |
| `GET`  | `/api/health` | Health check |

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
| `config/generatedConstants.ts` | **Auto-generated** game constants — do not edit |
| `config/shipComponents.ts` | `HULL_ORDER`, ship validation, cost/HP/attack |
| `game/planetStats.ts` | `calculatePlanetStats()`, `calculateResearchOutput()`, `computeMinEcoPct()`, `effectiveMaxPop()` |
| `game/turnSimulation.ts` | `applyTurnToPlanet()`, `applyTurnForPlayer()` |
| `game/terraforming.ts` | `ENVIRONMENTS`, `canTerraform()`, `applyTerraforming()`, `estimateTerraformingTurns()` |
| `game/colonization.ts` | `getEnvironmentTier()`, `isEnvironmentColonizable()`, `parseColonizableEnv()` |
| `game/techCompletion.ts` | `computeCompletionChance()`, `processTechCompletion()` |
| `game/shipCombat.ts` | `resolveCombat()`, `resolveLocationCombat()` |
| `game/shipMovement.ts` | `starDistance()`, `advanceFTLShip()`, `computeReachableStars()` |
| `game/shipProduction.ts` | `advanceBuildQueue()`, `turnsToComplete()` |
| `game/research.ts` | `computeTechBonuses()`, `arePrerequisitesMet()`, `computeVisibleTechIds()` |
| `game/populationGrowth.ts` | `calculatePopulationGrowth()` |
| `game/sliders.ts` | `ensureSliderSum`, `applySliderChange`, `transferFocus` |
| `game/userInputValidation.ts` | `validateSliderValue()`, `validateLockedSliders()` |
| `game/visibility.ts` | `computeVisibleShips()` |

### `packages/shared/scripts/`

| File | Purpose |
|------|---------|
| `generate-types.ts` | schema.sql DDL → `types/generated.ts` |
| `generate-constants.ts` | schema.sql seed data → `config/generatedConstants.ts` |

### `packages/server/src/`

| File | Purpose |
|------|---------|
| `db/translateSchema.ts` | MySQL→SQLite DDL translation |
| `db/connection.ts` | SQLite/MySQL pool (chosen by `DB_DRIVER`) |
| `db/repositories/*.ts` | CRUD repos (SQL must be SQLite+MySQL portable) |
| `galaxy/generator.ts` | `generateGalaxy()` — PNG → stars/planets/homeworlds |
| `galaxy/galaxyHelpers.ts` | Pure galaxy generation helpers |
| `routes/newGalaxy.ts` | `POST /api/new_galaxy` |
| `routes/gameData.ts` | `POST /api/get_player_game_data` |
| `routes/userInput.ts` | `POST /api/store_user_input` |
| `routes/nextTurn.ts` | `POST /api/next_turn` |
| `ai/applier.ts` | Delegates AI actions to services — no direct DB access |
| `services/colonize.ts` | Colonize a planet (ownership, blockade, environment checks) |
| `services/moveShip.ts` | Move ship inter-star or intra-system (blockade, range checks) |
| `services/buildShip.ts` | Enqueue ship production at a star |
| `services/createShipDesign.ts` | Create and validate a new ship design |
| `services/landColonists.ts` | Land colony pods on an owned planet |
| `services/storeResearch.ts` | Set research allocation, focus, and current tech |
| `services/setPlanetSliders.ts` | Set all five resource sliders on an owned planet |
| `services/setEmpireFocus.ts` | Set empire focus for a player |
| `services/types.ts` | `ServiceResult<T>`, `ok()`, `fail()` helpers |

### `packages/client/src/`

| File | Purpose |
|------|---------|
| `lib/PlanetPanel.svelte` | Planet detail; imports prediction functions from shared |
| `lib/GameMap.svelte` | SVG galaxy map with pan/zoom |
| `lib/ShipPanel.svelte` | Ship design, build queue, movement, colonization |
| `lib/PlayerInfo.svelte` | Player status bar |
| `stores/gameStore.ts` | Svelte stores + pending-input queue |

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
- **Codegen tests:** `scripts/__tests__/generate-types.test.ts` — inline schemas, no DB
- **Server integration:** `src/__tests__/` — in-memory SQLite via `testDb.ts`
- **E2E:** `packages/e2e/tests/` — Playwright, 4 parallel workers, each with isolated server+DB
  - Run all: `npm run e2e`
  - Single file: `npm run e2e -- tests/file.spec.ts`
  - By name grep: `npm run e2e -- -g "pattern"`
  - HTML report: `npm run test:report -w packages/e2e`
  - **Handling large e2e output:** `npm run e2e` produces large output (detailed stacks for every failure). Redirect to avoid token overflow:
    ```bash
    npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
    ```
    Then:
    1. Read the last ~80 lines of `.opencode/e2e.log` for the compact failure summary
    2. Summary lines follow `[chromium] › tests/file.spec.ts:LINE:3 › test name`
    3. Grep the log for a specific test name to find its detailed error
    4. Fix the failing tests
    5. Re-run with `npm run e2e -- -g "test name 1|test name 2"`

All SQL in repos must be SQLite+MySQL compatible.

## LSP

LSP errors after code changes might be stale. **Always rebuild before fixing LSP errors.**

## Documentation

Whenever game mechanics are changed or added, update docs in `docs/` accordingly. Docs are built with Sphinx from Markdown sources, with API reference generated by TypeDoc.

```bash
npm run docs       # TypeDoc + Sphinx
npm run docs:api   # TypeDoc only
npm run docs:html  # Sphinx only (faster rebuild)
```

Requires `uv`. Sync: `cd docs && uv sync`.
