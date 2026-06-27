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
