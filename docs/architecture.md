# Architecture

## Repository layout

```
MOO-online/
├── packages/
│   ├── shared/     # @mooo/shared — pure game logic, types, config
│   ├── server/     # @mooo/server — Fastify API + SQLite/MySQL repositories
│   └── client/     # @mooo/client — Svelte + Vite frontend
├── assets/         # Static assets (galaxy map PNGs, CSS)
├── docs/           # This Sphinx documentation
└── package.json    # npm workspace root
```

## Package responsibilities

### `@mooo/shared`

Zero-dependency TypeScript library shared between server and client.

| Module | Purpose |
|--------|---------|
| `types/` | `Planet`, `Star`, `Player`, `PlanetStats`, API request/response types |
| `config/userWritableColumns` | Typed whitelist replacing the old `user_writable_columns` DB table |
| `game/planetStats` | `calculatePlanetStats()` — pure function, never stored |
| `game/populationGrowth` | Logistic population growth model |
| `game/sliders` | Slider validation and auto-adjustment |
| `game/turnSimulation` | `applyTurnToPlanet()` / `applyTurnForPlayer()` — one turn of game rules |

### `@mooo/server`

Fastify HTTP server. Depends on `@mooo/shared` for game logic and types.

| Layer | Path | Purpose |
|-------|------|---------|
| Routes | `src/routes/` | `POST /api/*` endpoints |
| Repositories | `src/db/repositories/` | CRUD via SQLite (default) or MySQL |
| Galaxy generator | `src/galaxy/` | Procedural star/planet generation |
| DB connection | `src/db/connection.ts` | Shared pool — SQLite or MySQL, chosen by `DB_DRIVER` |

#### API endpoints

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/new_galaxy` | Generate a new galaxy, create players |
| `POST` | `/api/get_player_game_data` | Fetch full game state for a player |
| `POST` | `/api/store_user_input` | Persist player slider/focus changes |
| `POST` | `/api/next_turn` | Advance the game by one turn |
| `GET`  | `/api/health` | Health check |

### `@mooo/client`

Svelte + Vite single-page application. Imports `@mooo/shared` directly so the
same `calculatePlanetStats()` function powers both the server turn simulation
and the client's real-time projected stats.

| Component | Purpose |
|-----------|---------|
| `App.svelte` | Root component, routing |
| `lib/GameMap.svelte` | SVG galaxy map with pan/zoom |
| `lib/PlanetPanel.svelte` | Planet detail panel; calls `calculatePlanetStats()`, `applySliderChange()`, and `transferFocus()` directly |
| `lib/PlayerInfo.svelte` | Player status bar |
| `stores/gameStore.ts` | Svelte writable stores + `localStorage` pending-input queue |

## Data flow

```
Client (Svelte)
  │  POST /api/store_user_input   (slider changes buffered in localStorage)
  │  POST /api/next_turn          (advance turn, returns new game state)
  │  POST /api/get_player_game_data
  ▼
Fastify routes
  │  buildGameStateResponse()     (assembles response, calls calculatePlanetStats inline)
  │  applyTurnForPlayer()         (from @mooo/shared)
  ▼
Repositories
  │  StarsRepo / PlanetsRepo / PlayersRepo
  ▼
SQLite (default, mooo.db) or MySQL (DB_DRIVER=mysql)
```

## Key design decisions

### Stats computed on the fly

`calculatePlanetStats()` is called at response-assembly time and never stored
in the database. This keeps the schema simple and the logic canonical in one
place, shared between client and server.

### `user_writable_columns` as a typed constant

The PHP `user_writable_columns` table has been replaced with the
`USER_WRITABLE_COLUMNS` constant in `@mooo/shared`. The server's
`store_user_input` route validates incoming column names against this whitelist
using `isWritableColumn()`.

### No authentication

`currentPlayer` is an integer passed by the client. There is no session or
auth layer — this is a local-network multiplayer game.

### Galaxy generation

`generateGalaxy()` reads a PNG probability map (`assets/images/galaxy_maps/`),
samples pixel RGB values to weight star placement, then persists stars, planets,
and players to the database. All pure helper functions are in `galaxyHelpers.ts`
and are fully unit-tested without DB or file dependencies.
