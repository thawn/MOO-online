# Contributing

## Development workflow

### Prerequisites

- Node.js 20+
- `npm`
- Python 3.10+ (for RL training)
- `uv` (for docs tooling)

### Quick start

```bash
npm install          # install all workspace dependencies
npm run build        # compile all packages (shared → ai → server → client)
npm run dev          # start server (:3000) + client (:5173) concurrently
```

### Key commands

```bash
npm run dev -w packages/server    # Fastify dev server only
npm run dev -w packages/client    # Vite dev server only (proxies /api → :3000)
npm run build                     # full build (always build whole workspace)
npm run codegen -w packages/shared  # regenerate types + constants from schema.sql
npm run test                      # full test suite
npm run test -w packages/shared   # shared unit tests only
npm run test -w packages/server   # server unit + integration tests
npm run lint                      # oxlint across all packages
npm run e2e                       # Playwright end-to-end tests
npm run e2e > .opencode/e2e.log 2>&1   # redirect e2e output to avoid token overflow
npm run docs                      # TypeDoc + Sphinx documentation build
```

## Single source of truth

**`schema.sql` is the single source of truth for all game data.** Never hardcode game data in TypeScript or Python — derive it from schema seeds.

```
schema.sql (define) → codegen (generate) → TypeScript/Python (consume)
```

Run `npm run codegen -w packages/shared` after every schema change. The codegen generates:
- `src/types/generated.ts` — raw DB row types (auto-generated, do not edit)
- `src/config/generatedConstants.ts` — constants like ENVIRONMENTS, TECH_CATEGORIES, etc.

## Package responsibility

| Package | Responsibility | Imports from |
|---------|---------------|--------------|
| `packages/shared` | Game mechanics — pure logic, no DB/HTTP | Nothing |
| `packages/server` | DB persistence + HTTP API | `@mooo/shared`, `@mooo/ai` |
| `packages/client` | UI only — predictions use shared functions | `@mooo/shared` |
| `packages/ai` | Heuristic AI decisions | `@mooo/shared` |
| `packages/ai-rl` | RL AI — training and inference | HTTP API + JSON config |
| `packages/e2e` | Playwright end-to-end tests | HTTP API |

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

**Files using this pattern:** `PlanetPanel.svelte`, `ResearchModal.svelte`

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
7. Document in AGENTS.md's API endpoint table.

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

```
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

The RL agent (`packages/ai-rl/`) is a Python package that communicates with the game server over HTTP. For training:

```bash
cd packages/ai-rl
# Set up environment
uv sync
# Run training (spawns game server subprocesses)
python src/train.py
# Evaluate against heuristic AI
python src/eval.py
```

The RL agent exposes a Flask server (`ml_server.py`) at `localhost:8080`. The game server's `RlStrategy` posts game state to `POST /api/ai_turn` and receives actions back.
