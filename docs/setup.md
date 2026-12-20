# Setup

## Prerequisites

| Tool    | Version | Notes                                                               |
| ------- | ------- | ------------------------------------------------------------------- |
| Node.js | 24      | CI and container images use Node 24 (Playwright requires ≥ 20)      |
| npm     | ≥ 10    | workspaces support                                                  |
| MySQL   | 8.x     | optional — only needed if you set `DB_DRIVER=mysql`                 |
| Python  | ≥ 3.10  | optional — only needed for RL training/inference (`packages/ai-rl`) |
| `uv`    | latest  | optional — for documentation tooling and RL Python environments     |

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
and reads `packages/server/db/schema.sql` directly at startup, translating
MySQL-specific syntax (type names and `AUTO_INCREMENT`/`INSERT IGNORE`) to
SQLite on the fly. There is no separate SQLite schema file to maintain.

### Option B — MySQL

Set `DB_DRIVER=mysql` and initialise the schema from scratch (drops and
recreates the `mooo` database):

```bash
mysql -u root -p < packages/server/db/schema.sql
DB_DRIVER=mysql npm run dev
```

`packages/server/db/schema.sql` is the source of truth for all configuration and
runtime tables, including:

- species, players, game config and schema version state
- stars / star names / star types, planets / sizes / environments / specials
- techs, player techs and research allocations
- ship hull sizes, components, designs, ships, fleets and build queues
- explored stars, battle results and diplo/treaty/tribute tables

See `packages/server/db/schema.sql` for the complete definitions and seed data.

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
- `packages/ai/dist/` — compiled heuristic AI
- `packages/server/dist/` — compiled server
- `packages/client/dist/` — Vite client bundle

The server can serve the built client bundle itself: Docker copies it to
`public/`, and locally/e2e it can be pointed at with `CLIENT_DIST_DIR`. See
[CI/CD](ci.md) for container build/deployment workflows.

## Generating documentation

```bash
uv sync --directory docs
npm run docs
```

`uv sync` installs Sphinx, MyST-Parser and Furo into `docs/.venv`; activate that
environment (or put its `bin/` on `PATH`) before running `npm run docs:html`.
Alternatively run the Sphinx binary directly, as CI does:

```bash
npm run docs:api
docs/.venv/bin/sphinx-build -W -b html docs docs/_build/html
```

Output is written to `docs/_build/html/`.
