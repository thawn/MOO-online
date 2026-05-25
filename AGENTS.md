# AGENTS.md

## Project overview

Master of Orion Online — a browser-based 4X space strategy game. The stack is an **npm workspaces monorepo** with packages:

- `packages/shared` — `@mooo/shared`: pure TypeScript game logic, types, and config (no runtime deps)
- `packages/ai` — `@mooo/ai`: deterministic heuristic AI for computer opponents
- `packages/ai-rl` — `@mooo/ai-rl`: reinforcement learning AI client (Python, self-play trained)
- `packages/server` — `@mooo/server`: Fastify HTTP API + SQLite (default) or MySQL repositories
- `packages/client` — `@mooo/client`: Svelte + Vite single-page application

The PHP/Jekyll/Grunt/jQuery codebase has been fully replaced.

## Repository layout

```
packages/
  shared/   TypeScript game logic shared between server and client
  ai/       Pure TS heuristic AI decision engine (scoring-based)
  ai-rl/    Python RL AI client (PyTorch, self-play, HTTP server)
  server/   Fastify server, SQLite/MySQL repos, galaxy generator
    db/schema.sql  Single source of truth for all configuration (MySQL-compatible DDL)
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
npm run codegen -w packages/shared  # regenerate src/types/generated.ts from schema.sql

npm run test -w packages/shared  # Vitest unit tests (game logic + codegen)
npm run test -w packages/server  # Vitest unit + integration tests

npm run docs                     # TypeDoc → Markdown, then Sphinx → HTML
```

## Database

The database is the single source of truth for game configuration (species, planet sizes, ship components, etc.) and runtime state (stars, planets, players). The schema is defined in `packages/server/db/schema.sql` and is compatible with both SQLite and MySQL.

SQLite is the default — no installation required. The server creates `mooo.db` in the working directory on first run.

To use MySQL instead, set `DB_DRIVER=mysql` (database name, user, and password are all `mooo`). Initialise from scratch:

```bash
mysql -u root -p < packages/server/db/schema.sql
```

**`packages/server/db/schema.sql` is the single source of truth** for both MySQL and SQLite. It uses portable SQL (standard types, inline constraints, single-quoted strings) so that `sqlitePool.ts` only needs minimal translation at runtime. The schema seeds: `species` (Human), `planet_sizes`, `planet_environments`, `planet_specials`, `star_types`, and `star_names`. Players, stars, and planets are created at runtime by `POST /api/new_galaxy`.

TypeScript row types (`PlanetsRow`, `PlayersRow`, `StarsRow`, etc.) are **auto-generated** from the schema by `packages/shared/scripts/generate-types.ts` (runs as a pre-build step via `npm run codegen`). Do not edit `packages/shared/src/types/generated.ts` by hand.

**One removed construct:**
- `stats` column on `planets` — removed; planet stats are computed on the fly by `calculatePlanetStats()` in `@mooo/shared`.

## API endpoints (Fastify)

All endpoints accept and return JSON. `currentPlayer` is an integer — there is no auth.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/new_galaxy` | Generate stars/planets/players, return game state for player 1 |
| `POST` | `/api/get_player_game_data` | Return full game state for `currentPlayer` |
| `POST` | `/api/store_user_input` | Persist slider/focus changes (validated against `USER_WRITABLE_COLUMNS`) |
| `POST` | `/api/next_turn` | Advance game by one turn, return updated game state |
| `GET`  | `/api/health` | Health check |

### Validation of user input

all user input should be validated. Validation functions should live in `packages/shared/`. Validation functions should be reused both in the server (in route handlers) and in the client (in form handlers) to ensure consistent validation logic and error messages.

## Source files to know

### `packages/shared/src/`

| File | Purpose |
|------|---------|
| `types/generated.ts` | **Auto-generated** raw DB row types (`PlanetsRow`, `PlayersRow`, `StarsRow`, `SpeciesRow`, `TechRow`) — do not edit by hand |
| `types/planet.ts` | `Planet` (extends `PlanetsRow`, narrows nullable columns), `PlanetStats`, `PlanetWithStats` |
| `types/player.ts` | `Player` (extends `PlayersRow`, narrows nullable columns), `PlayerPublic` |
| `types/star.ts` | `Star` (extends `StarsRow`, narrows nullable columns) |
| `types/api.ts` | Request/response types for all API endpoints |
| `config/userWritableColumns.ts` | `USER_WRITABLE_COLUMNS` whitelist + `isWritableColumn()` |
| `game/planetStats.ts` | `calculatePlanetStats()` — pure, never stored |
| `game/populationGrowth.ts` | `calculatePopulationGrowth()` — logistic model |
| `game/sliders.ts` | `ensureSliderSum`, `applySliderChange`, `transferFocus`, lock helpers |
| `game/turnSimulation.ts` | `applyTurnToPlanet()`, `applyTurnForPlayer()` |

### `packages/server/src/`

| File | Purpose |
|------|---------|
| `db/translateSchema.ts` | `translateSchema()` — MySQL→SQLite DDL translation used by `sqlitePool.ts` and the codegen script |
| `db/sqlitePool.ts` | SQLite pool shim — reads `db/schema.sql`, applies `translateSchema()`, and wraps `better-sqlite3` with a `mysql2`-compatible interface; used for local dev and tests |
| `db/connection.ts` | Shared SQLite/MySQL pool (driver chosen by `DB_DRIVER` env var) |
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

## Suggest commit message

When summarizing changes made, suggest a commit message in the format:

```[type]: Short description of the change

[optional body with more details, if needed]
```

Where `type` is one of:
- `feat`: A new feature
- `fix`: A bug fix
- `docs`: Documentation only changes
- `refactor`: A code change that neither fixes a bug nor adds a feature
- `test`: Adding missing tests or correcting existing tests
- `chore`: Changes to the build process or auxiliary tools and libraries such as documentation generation

## Testing

Tests use [Vitest](https://vitest.dev/). No real database or network is needed.

Whenever implementing a new feature or fixing a bug, add tests to cover the new code and prevent regressions. Tests should live in `__tests__/` directories next to the code they cover for unit and integration tests and in `packages/e2e/tests/` for end-to-end tests.

### `packages/shared` — unit tests

Pure game-logic tests in `src/game/__tests__/`. Shared fixtures in `fixtures.ts` — use `planet()` and `player()` helpers.

Codegen integration tests in `scripts/__tests__/generate-types.test.ts` — exercise `generateTypes()` against the real `schema.sql` and against inline schemas; no DB server or network required.

### `packages/server` — unit + integration tests

- **Unit:** `src/galaxy/__tests__/galaxyHelpers.test.ts` — pure helper functions, no DB required
- **Integration:** `src/__tests__/repos.integration.test.ts` — repo layer against in-memory SQLite
- **Integration:** `src/__tests__/routes.integration.test.ts` — full Fastify app with mocked `generateGalaxy`

Integration tests replace `src/db/connection.ts` with an in-memory SQLite shim (`src/__tests__/testDb.ts`):

```typescript
// In beforeEach:
currentPool = createTestDb();   // reassign the shared pool reference used by all repos
app = await buildApp();
```

When mocking `generateGalaxy` in route tests, return the first player's ID so that `newGalaxy.ts` can pass it to `buildGameStateResponse`:

```typescript
vi.mocked(generateGalaxy).mockImplementation(async () => {
  const players = await PlayersRepo.createPlayers(2);
  // ... seed stars and planets using players[0].id / players[1].id as owner_id ...
  return players[0].id;
});
```

All SQL in repos must be compatible with both SQLite and MySQL (no `UPDATE … JOIN`, no MySQL-only syntax).

### `packages/e2e` — end-to-end tests

End-to-end tests use [Playwright](https://playwright.dev/) and are located in `packages/e2e/tests/`. They require both the Fastify server and the Vite dev server to be running; Playwright starts them automatically via `webServer` config.

**Run E2E tests:**
```bash
npm run e2e            # from repo root — runs all Playwright tests
npm run test -w packages/e2e  # equivalent
```

**Key configuration (`playwright.config.ts`):**
- `workers: 1` — serial execution (single shared SQLite file)
- Uses a dedicated DB: `SQLITE_FILE=mooo-e2e.db` (never touches `mooo.db`)
- Server: Fastify on port 3000; Vite on port 5173
- `reuseExistingServer: true` — reuses running servers if already up

**Test files:**

| File                  | Coverage                                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `tests/api.spec.ts`   | Pure HTTP API tests (health, new_galaxy, game_data, store_user_input, next_turn)                                           |
| `tests/ships.spec.ts` | Ship API + UI tests (design creation, build queue, move, colonize, land colonists, cancel dispatch, UI ship panel)         |
| `tests/ui.spec.ts`    | Browser smoke tests (app shell, galaxy generation, star/planet selection, End Turn, slider display, next-turn projections) |

**Isolation strategy:** Each test suite calls `POST /api/new_galaxy` in `beforeEach` to reset to a clean game state. No test assumes state from a previous test.

## LSP

LSP errors after code changes might be caused by stale LSP. **Always rebuild the code before fixing LSP errors**.

## Documentation

```bash
npm run docs          # TypeDoc (→ docs/_api/) + Sphinx (→ docs/_build/html/)
npm run docs:api      # TypeDoc only
npm run docs:html     # Sphinx only (faster rebuild if source .md files changed)
```

Requires `uv` to manage the Python docs environment. Install from
https://astral.sh/uv or your package manager (`brew install uv`).

Sync the docs venv:

```bash
cd docs && uv sync
```

TypeDoc configs: `packages/shared/typedoc.json`, `packages/server/typedoc.json`.  
Sphinx config: `docs/conf.py`.
