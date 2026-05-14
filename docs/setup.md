# Setup

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | ≥ 20 | |
| npm | ≥ 10 | workspaces support |
| MySQL | 8.x | credentials: `mooo/mooo/mooo` — optional, see SQLite below |

## Install

```bash
npm install
```

## Database

### Option A — MySQL (default)

Initialise from scratch (drops and recreates the `mooo` database):

```bash
mysql -u root -p < packages/server/db/schema.sql
```

The schema creates:

- `species` — race definitions seeded with *Human*
- `players` — created at game start by `PlayersRepo.createPlayers()`
- `stars` / `star_names` / `star_types` — galaxy map tables
- `planets` / `planet_sizes` / `planet_environments` / `planet_specials`

### Option B — SQLite (no MySQL required)

Set `DB_DRIVER=sqlite` and the server will create and seed a local `.db` file
automatically on first start. No schema script needed.

```bash
export DB_DRIVER=sqlite          # use SQLite instead of MySQL
export SQLITE_FILE=mooo.db       # optional — default is mooo.db in cwd
npm run dev
```

Or inline for a single run:

```bash
DB_DRIVER=sqlite npm run dev
```

The SQLite pool is backed by [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)
and applies the same schema and seed data as `schema.sql`. It also
transparently rewrites the one MySQL-specific `UPDATE … JOIN` construct used
by `PlanetsRepo.updateHomeworld()`.

> **Note:** The `stats` column and `user_writable_columns` table from the
> original PHP version have been removed. Planet stats are computed on the fly
> by `calculatePlanetStats()` in `@mooo/shared`, and the writable-column
> whitelist is the typed constant `USER_WRITABLE_COLUMNS`.

## Running locally

Start both servers concurrently from the repo root:

```bash
npm run dev
```

Or individually:

```bash
npm run dev -w packages/server   # Fastify on :3000
npm run dev -w packages/client   # Vite on :5173 (proxies /api → :3000)
```

## Building for production

```bash
npm run build
```

Outputs:
- `packages/shared/dist/` — compiled shared library
- `packages/server/dist/` — compiled server
- `packages/client/dist/` — Vite bundle (serve with any static host)

## Generating documentation

```bash
npm run docs
```

Requires Python with Sphinx, MyST-Parser, and Furo installed (see
[sphinx-doc](https://www.sphinx-doc.org/)), plus the workspace-level TypeDoc
devDependencies (already in `package.json`).

Output is written to `docs/_build/html/`.
