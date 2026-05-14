# AGENTS.md

## Project overview

Master of Orion Online — a browser-based 4X space strategy game. The stack is an **npm workspaces monorepo** with three packages:

- `packages/shared` — `@mooo/shared`: pure TypeScript game logic, types, and config (no runtime deps)
- `packages/server` — `@mooo/server`: Fastify HTTP API + MySQL repositories
- `packages/client` — `@mooo/client`: Svelte + Vite single-page application

The PHP/Jekyll/Grunt/jQuery codebase has been fully replaced.

## Repository layout

```
packages/
  shared/   TypeScript game logic shared between server and client
  server/   Fastify server, MySQL repos, galaxy generator
  client/   Svelte + Vite frontend
docs/       Sphinx documentation source (Markdown + MyST)
assets/     Static assets (galaxy map PNGs)
```

Generated/ignored directories: `packages/*/dist/`, `docs/_api/`, `docs/_build/`.

## Key commands

```bash
npm install                      # install all workspace dependencies

npm run dev                      # start server (:3000) + client (:5173) concurrently
npm run dev -w packages/server   # Fastify only
npm run dev -w packages/client   # Vite only (proxies /api → :3000)

npm run build                    # compile shared → server → client (production)

npm run test -w packages/shared  # Vitest unit tests (game logic)
npm run test -w packages/server  # Vitest unit + integration tests

npm run docs                     # TypeDoc → Markdown, then Sphinx → HTML
```

## Database

MySQL — database name, user, and password are all `mooo`. Initialise from scratch:

```bash
mysql -u root -p < packages/server/db/schema.sql
```

The schema seeds `species` (Human), `planet_sizes`, `planet_environments`, and `star_names`. Players, stars, and planets are created at runtime by `POST /api/new_galaxy`.

**Two MySQL constructs that no longer exist:**
- `stats` column on `planets` — removed; planet stats are computed on the fly by `calculatePlanetStats()` in `@mooo/shared`.
- `user_writable_columns` table — removed; the whitelist is the typed constant `USER_WRITABLE_COLUMNS` in `packages/shared/src/config/userWritableColumns.ts`.

## API endpoints (Fastify)

All endpoints accept and return JSON. `currentPlayer` is an integer — there is no auth.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/new_galaxy` | Generate stars/planets/players, return game state for player 1 |
| `POST` | `/api/get_player_game_data` | Return full game state for `currentPlayer` |
| `POST` | `/api/store_user_input` | Persist slider/focus changes (validated against `USER_WRITABLE_COLUMNS`) |
| `POST` | `/api/next_turn` | Advance game by one turn, return updated game state |
| `GET`  | `/api/health` | Health check |

## Source files to know

### `packages/shared/src/`

| File | Purpose |
|------|---------|
| `types/planet.ts` | `Planet`, `PlanetStats`, `PlanetWithStats` interfaces |
| `types/player.ts` | `Player`, `PlayerPublic` interfaces |
| `types/star.ts` | `Star` interface |
| `types/api.ts` | Request/response types for all API endpoints |
| `config/userWritableColumns.ts` | `USER_WRITABLE_COLUMNS` whitelist + `isWritableColumn()` |
| `game/planetStats.ts` | `calculatePlanetStats()` — pure, never stored |
| `game/populationGrowth.ts` | `calculatePopulationGrowth()` — logistic model |
| `game/sliders.ts` | `ensureSliderSum`, `adjustSliders`, `autoAdjustSliders` |
| `game/turnSimulation.ts` | `applyTurnToPlanet()`, `applyTurnForPlayer()` |

### `packages/server/src/`

| File | Purpose |
|------|---------|
| `db/connection.ts` | Shared `mysql2` pool |
| `db/repositories/StarsRepo.ts` | Stars CRUD |
| `db/repositories/PlanetsRepo.ts` | Planets CRUD + `updateHomeworld` / `insertHomeworld` |
| `db/repositories/PlayersRepo.ts` | Players CRUD + `createPlayers()` from species |
| `galaxy/galaxyHelpers.ts` | Pure helper functions for galaxy generation (testable, no DB/sharp) |
| `galaxy/generator.ts` | `generateGalaxy()` — PNG probability map → stars/planets/homeworlds |
| `routes/gameStateHelper.ts` | `buildGameStateResponse()` — assembles response with inline stats |
| `routes/newGalaxy.ts` | `POST /api/new_galaxy` |
| `routes/gameData.ts` | `POST /api/get_player_game_data` |
| `routes/userInput.ts` | `POST /api/store_user_input` |
| `routes/nextTurn.ts` | `POST /api/next_turn` |

### `packages/client/src/`

| File | Purpose |
|------|---------|
| `lib/PlanetPanel.svelte` | Planet detail; calls `calculatePlanetStats()` + `autoAdjustSliders()` from `@mooo/shared` |
| `lib/GameMap.svelte` | SVG galaxy map with pan/zoom |
| `lib/PlayerInfo.svelte` | Player status bar |
| `stores/gameStore.ts` | Svelte stores + `localStorage` pending-input queue |

## Testing

Tests use [Vitest](https://vitest.dev/). No real database or network is needed.

### `packages/shared` — unit tests

Pure game-logic tests in `src/game/__tests__/`. Shared fixtures in `fixtures.ts` — use `planet()` and `player()` helpers.

### `packages/server` — unit + integration tests

- **Unit:** `src/galaxy/__tests__/galaxyHelpers.test.ts` — pure helper functions
- **Integration:** `src/__tests__/repos.integration.test.ts` and `routes.integration.test.ts`

Integration tests mock `src/db/connection.ts` with an in-memory SQLite shim (`src/__tests__/testDb.ts`). Call `createTestDb()` in `beforeEach` and assign to the shared `currentPool` reference. The shim handles the one MySQL-specific construct (`UPDATE … JOIN` in `updateHomeworld`) transparently.

## Documentation

```bash
npm run docs          # TypeDoc (→ docs/_api/) + Sphinx (→ docs/_build/html/)
npm run docs:api      # TypeDoc only
npm run docs:html     # Sphinx only (faster rebuild if source .md files changed)
```

Requires Sphinx, MyST-Parser, and Furo installed via the `sphinx-doc` Homebrew formula:
```bash
brew install sphinx-doc
/opt/homebrew/opt/sphinx-doc/libexec/bin/python3 -m pip install myst-parser furo
```

TypeDoc configs: `packages/shared/typedoc.json`, `packages/server/typedoc.json`.  
Sphinx config: `docs/conf.py`.
