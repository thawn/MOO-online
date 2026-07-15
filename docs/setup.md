# Setup

## Prerequisites

| Tool    | Version | Notes                                               |
| ------- | ------- | --------------------------------------------------- |
| Node.js | ≥ 20    |                                                     |
| npm     | ≥ 10    | workspaces support                                  |
| MySQL   | 8.x     | optional — only needed if you set `DB_DRIVER=mysql` |

## Install

```bash
npm install
```

## Database

### Option A — SQLite (default, no MySQL required)

The server creates and seeds a local `.db` file automatically on first start.
No schema script or external database needed — just run:

```bash
npm run dev
```

To customise the file location:

```bash
SQLITE_FILE=custom.db npm run dev
```

The SQLite pool is backed by [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)
and reads `db/schema.sql` directly at startup, translating MySQL-specific syntax
(type names and `AUTO_INCREMENT`/`INSERT IGNORE`) to SQLite on the fly.
There is no separate SQLite schema file to maintain.

### Option B — MySQL

Set `DB_DRIVER=mysql` and initialise the schema from scratch (drops and
recreates the `mooo` database):

```bash
mysql -u root -p < packages/server/db/schema.sql
DB_DRIVER=mysql npm run dev
```

The schema creates:

- `species` — race definitions seeded with _Human_
- `players` — created at game start by `PlayersRepo.createPlayers()`
- `stars` / `star_names` / `star_types` — galaxy map tables
- `planets` / `planet_sizes` / `planet_environments` / `planet_specials`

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
