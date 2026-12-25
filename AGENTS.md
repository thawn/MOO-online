# AGENTS.md

## Project overview

Multiplayer Orion Online — a browser-based 4X space strategy game inspired by the [Master of Orion](https://en.wikipedia.org/wiki/Master_of_Orion) games, not a clone or remake. The stack is an **npm workspaces monorepo** with packages:

| Package           | Responsibility                                                                                               | Imports from               |
| ----------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------- |
| `packages/shared` | **Single source of game mechanics.** Pure TS logic, types, config. No DB, no HTTP.                           | Nothing                    |
| `packages/ai`     | **Heuristic AI.** Deterministic, scoring-based. Returns actions, never bypasses API.                         | `@mooo/shared`             |
| `packages/ai-rl`  | **RL AI.** Python, PyTorch PPO. Training via HTTP API.                                                       | HTTP API + JSON config     |
| `packages/server` | **DB persistence + HTTP API.** Fastify, SQLite/MySQL repos, galaxy generator. Delegates mechanics to shared. | `@mooo/shared`, `@mooo/ai` |
| `packages/client` | **UI only.** Svelte 5 + Vite. Predictions use shared functions.                                              | `@mooo/shared`             |
| `packages/e2e`    | **E2E tests.** Playwright against real server+client.                                                        | HTTP API                   |
| `docs/`           | Sphinx documentation source (Markdown + MyST)                                                                |                            |
| `assets/`         | Static assets (star PNGs, planet images, galaxy maps)                                                        |                            |

Generated/ignored: `packages/*/dist/`, `docs/_api/`, `docs/_build/`.

### Rules

- **Game mechanics → `packages/shared/src/game/`**. Never in routes or UI.
- **Types → `packages/shared/src/types/`**. Do not edit `generated.ts` by hand.
- **DB operations → `packages/server/src/db/repositories/`**. SQL must be SQLite+MySQL portable.
- **Route handlers orchestrate, not compute.** Call shared, then persist.
- **No cross-package duplication.** If it exists in two packages, merge into shared.
- **AI actions go through the service layer.** All game-mutating logic lives in `packages/server/src/services/`. Route handlers and the AI applier both call these service functions — never write DB logic in `ai/applier.ts` directly.

## Database & codegen

**`packages/server/db/schema.sql`** is the single source of truth for all game configuration — species stats, planet sizes, environments, specials, star types, ship hulls/components, tech definitions, and game config constants.

**Never hardcode game data in TypeScript or Python.** The flow:

1. Define it in schema.sql (table column or seed INSERT)
2. `npm run codegen -w packages/shared` generates:
   - `packages/shared/src/types/generated.ts` — raw DB row types (`scripts/generate-types.ts`)
   - `packages/shared/src/config/generatedConstants.ts` — constants derived from schema (ENVIRONMENTS, ENVIRONMENT_TIERS, TERRAFORM_LEVEL_WORST_ENV, POPULATION_FACTORS, TECH_CATEGORIES, HULL_ORDER, PLANET_SIZE_ORDER, galaxy config, treaty thresholds/penalties/bonuses, TERRAFORM_POP_THRESHOLD) (`scripts/generate-constants.ts`)
3. Import from generated files — never duplicate

SQLite is default (creates `mooo.db`). For MySQL, set `DB_DRIVER=mysql`. All SQL in repos must be SQLite+MySQL compatible.

**One removed construct:** `stats` column on `planets` — computed on-the-fly by `calculatePlanetStats()` in shared.

## Key commands

```bash
npm install                       # install all workspace dependencies
npm run dev                       # start server (:3000) + client (:5173)
npm run dev -w packages/server    # Fastify only
npm run dev -w packages/client    # Vite only (proxies /api → :3000)

npm run build                     # compile shared → ai → server → client **always build whole workspace to avoid stale codegen outputs**
npm run codegen -w packages/shared  # regenerate types + constants from schema.sql

npm run test                      # full test suite (build shared+ai, test all 4 packages)
npm run test -w packages/shared   # Vitest unit tests
npm run test -w packages/server   # Vitest unit + integration tests
npm run coverage                  # full coverage across all packages
npm run lint                      # oxlint across all packages
npm run lint:md                   # markdownlint across all markdown files
```

## Testing

Tests use Vitest. E2E uses Playwright. Add tests for new features and bug fixes.

**TDD approach:** For UI features, write e2e tests first. For game mechanics, unit tests first. For API routes, integration tests first.

**Do NOT use head/tail** with fewer than 40 lines, otherwise important context may be lost.

### Test locations

- **Shared unit:** `src/game/__tests__/` — use `planet()`/`player()` from `fixtures.ts`
- **Shared config/types:** `src/config/__tests__/` and `src/types/__tests__/replay.test.ts` — ship components, user writable columns, galaxy scale, planet size classes, replay validation
- **Codegen:** `scripts/__tests__/generate-types.test.ts` and `generate-constants.test.ts` — inline schemas, no DB
- **AI:** `src/__tests__/` — runAITurn, scoring, combat estimates, diplomacy/planet/ship strategies
- **Server integration:** `src/__tests__/` — in-memory SQLite via `testDb.ts`
- **Server galaxy:** `src/galaxy/__tests__/` — generator and helpers
- **Client:** `src/lib/__tests__/` — actions, confirmations, diplomacy, economy, lookups, mapView, ship categories, star interaction, waste warnings, gamemap integration
- **Client store:** `src/stores/__tests__/gameStore.test.ts`
- **RL:** `packages/ai-rl/__tests__/test_training_pipeline.py`, `test_state_encoder.py`, `test_rl_semantics.py` — pipeline smoke, config-driven encoding, reward/truncation/eval semantics

### E2E

Playwright, 4 parallel workers, each with isolated server+DB. Tests in `packages/e2e/tests/`.

- Run all: `npm run e2e`
- Single file: `npm run e2e -- tests/file.spec.ts`
- By name grep: `npm run e2e -- -g "pattern"`
- HTML report: `npm run test:report -w packages/e2e`
- **Handling large output:** Redirect to avoid token overflow:

  ```bash
  npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
  ```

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

Six GitHub Actions workflows live in `.github/workflows/`:

| Workflow               | Triggers                                                                | What it does                                                                                        |
| ---------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `test.yml`             | Push/PR touching packages, manifests or workflow                        | `npm ci` → `npm run build` → Vitest for shared, ai, server, client                                  |
| `e2e.yml`              | Push/PR touching packages, manifests, E2E image or workflow             | 4 shards in `ghcr.io/thawn/mooo-e2e-playwright:latest` → `npm ci` → `npm run build` → sharded tests |
| `e2e-image.yml`        | `main` push on `package-lock.json`/`e2e.Dockerfile`, or manual dispatch | Builds/pushes slim Node 24 + Chromium headless-shell image (`:latest` and `:<version>-node24`)      |
| `build-containers.yml` | `main` push, `v*` tags, PR lifecycle                                    | Builds/pushes `ghcr.io/thawn/mooo-online` with layered caching; cleans up `pr-*` tags on PR close   |
| `lint.yml`             | Push/PR touching Markdown, TS/JS/Svelte, manifests or lint configs      | `npm ci` → `npm run lint -- --deny-warnings` → `npm run lint:md`                                    |
| `docs.yml`             | Push/PR touching docs, typedoc configs or manifests                     | `npm ci` → `uv sync --directory docs` → `npm run docs:api` → Sphinx with `-W` (warnings as errors)  |

E2E `globalSetup` runs the built server (`packages/server/dist/index.js`) per
worker with the built client served via `CLIENT_DIST_DIR`; no Vite dev servers.
CI retries: 1 normal retry, up to 3 on `Target crashed|worker process exited
unexpectedly`. Bumping Playwright requires publishing a new E2E image on
`main` (or manually building/pushing it) before shards can pull `:latest`.

See [docs/ci.md](docs/ci.md) for full workflow details and
[docs/contributing.md](docs/contributing.md) for the Svelte state management
pattern.

## Suggest commit message

**Whenever code is changed, suggest a commit message** after the changes are done. Use the format:

```text
commit message:

[type]: Short description of reason for change (max 50 chars)

[body with detailed explanation of what was changed and why, wrapped at 72 chars.]
```

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`

## Alpha status

*_Alpha status:_ The game is in alpha, no backwards compatibility is needed.
