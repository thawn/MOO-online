# CI/CD

All continuous integration and delivery runs in GitHub Actions under
`.github/workflows/`. Workflows are path-filtered so documentation, E2E and
server-image changes only trigger the pipelines they affect.

## Workflow overview

| Workflow               | Triggers                                                        | Purpose                                                          |
| ---------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| `test.yml`             | Push/PR touching package source, manifests or the workflow      | Build and run Vitest suites for all packages                     |
| `e2e.yml`              | Push/PR touching packages, manifests, E2E image or the workflow | Run Playwright tests in 4 shards inside the Playwright container |
| `e2e-image.yml`        | Push to `main` altering `package-lock.json` or `e2e.Dockerfile` | Build/publish the E2E Playwright container image                 |
| `build-containers.yml` | Push to `main`, `v*` tags, PR lifecycle events                  | Build/push the production server+client container image          |
| `lint.yml`             | Push/PR touching Markdown, TS/JS/Svelte, manifests or lint cfg  | Run oxlint (`--deny-warnings`) and markdownlint                  |
| `docs.yml`             | Push/PR touching docs sources, typedoc configs or manifests     | Generate TypeDoc API reference and build Sphinx docs (`-W`)      |

## Unit and integration tests (`test.yml`)

1. `actions/checkout@v6`.
2. `actions/setup-node@v6` with Node 24 and npm download cache keyed on
   `package-lock.json`.
3. `npm ci`.
4. `npm run build` (shared → ai → server → client).
5. Vitest per package: `shared`, `ai`, `server`, `client`.

## Linting (`lint.yml`)

1. `actions/checkout@v6`.
2. `actions/setup-node@v6` with Node 24 and npm download cache keyed on
   `package-lock.json`.
3. `npm ci`.
4. `npm run lint -- --deny-warnings` (oxlint across all packages).
5. `npm run lint:md` (`markdownlint-cli2` using `.markdownlint.json` and
   `.markdownlint-cli2.jsonc`).

The same checks can be run locally with `npm run lint:all` (adds Prettier
`format:check`).

## End-to-end tests (`e2e.yml`)

- **Shards:** matrix of 4 (`--shard=1/4` … `4/4`), each on `ubuntu-24.04`
  with a 15-minute timeout and `cancel-in-progress` concurrency per PR/branch
  and shard.
- **Container:** each shard runs in
  `ghcr.io/thawn/mooo-e2e-playwright:latest` with `--user 1001 --ipc=host`.
  The image bakes in Node 24, Chromium headless shell and browser OS
  dependencies, so no per-run `playwright install --with-deps` is needed.
- **Caching:** npm download cache is restored to `/tmp/npm-cache`
  (`actions/cache@v4`, keyed on `package-lock.json`).
- **Steps per shard:** checkout → restore npm cache → `npm ci --prefer-offline
--no-audit --no-fund` → `npm run build` → `npm run test -- --shard=X/4`
  (`CI=true`).
- **Test setup:** `packages/e2e/tests/fixtures/setup.ts` starts the configured
  number of built server processes (`packages/server/dist/index.js`) on
  dynamically allocated free ports, with an isolated SQLite DB and log file per
  server in a unique temporary run directory, each serving the built client
  bundle via `CLIENT_DIST_DIR`. No Vite dev servers are started. Setup logs
  phase timings (`[e2e-setup] ...`) and warms up the client once across
  workers. Teardown kills only the spawned process groups and removes the run
  directory; no `lsof`/fixed-port cleanup is used.
- **Retries:** configured in `packages/e2e/playwright.config.ts`. In CI a test
  gets one normal retry, or up to three retries when the error matches
  `Target crashed|worker process exited unexpectedly`.
- **Artifacts:** HTML report per shard is always uploaded; traces/screenshots
  are uploaded on failure.

### Playwright image (`e2e-image.yml`)

`deploy/containerfiles/e2e.Dockerfile` builds from `node:24-bookworm-slim`,
creates UID 1001 (`pwuser`), installs only Chromium headless shell and its OS
dependencies via `playwright install --with-deps --only-shell chromium`, and
stores browsers in `/ms-playwright`.

The workflow resolves the locked Playwright version from `package-lock.json`
(`packages["node_modules/@playwright/test"].version`) and pushes:

- `ghcr.io/thawn/mooo-e2e-playwright:latest`
- `ghcr.io/thawn/mooo-e2e-playwright:<version>-node24`

It runs on pushes to `main`/`master` when `package-lock.json`,
`e2e.Dockerfile` or the workflow itself changes, and can be started manually
via `workflow_dispatch`. Buildx uses GitHub Actions cache scope
`mooo-e2e-image`.

> **Bumping Playwright:** update the lockfile, let `e2e-image.yml` publish the
> new image on `main`, then rerun E2E tests if the first run raced the image
> build. `workflow_dispatch` is only available once the workflow file exists on
> the default branch; before that, build and push the image manually with
> `docker build`/`docker push` if you need to unblock a PR.

## Production container image (`build-containers.yml`)

Publishes `ghcr.io/thawn/mooo-online` from
`deploy/containerfiles/server.Dockerfile`.

- **Tags:** PRs push `pr-<number>` (deleted by `cleanup-pr` when the PR closes),
  `main` pushes `dev`, `v*` tags push `<tag>` and `latest`.
- **Caching:** Buildx uses GitHub Actions cache scope `mooo-server`, plus the
  `ghcr.io/thawn/mooo-online:dev` registry image as a cache source; the npm
  install layer uses a BuildKit cache mount. Provenance/attestations are kept
  enabled.
- **Layer order (runtime):**
  1. base OS setup and `app` user
  2. static assets copied directly from the build context (planets, stars,
     client `galaxy_map.jpg`, server `galaxy_maps`)
  3. production `node_modules` (`npm prune --omit=dev` from a shared deps stage)
  4. workspace `package.json` manifests
  5. compiled `shared`/`ai`/`server` dist and `schema.sql`
  6. client app shell (`index.html` + hashed `assets/`)
- **Build stage:** builds workspaces selectively in dependency order
  (`shared` → `ai` → `server` → `client`) with a BuildKit npm cache mount;
  `.dockerignore` excludes docs, E2E, tests, deploy files and local artefacts.
- **PR cleanup:** closing a PR deletes its `pr-<number>` package tag via the
  GitHub API.

## Documentation (`docs.yml`)

1. Node 24 with npm cache; `npm ci`.
2. `astral-sh/setup-uv` with cache keyed on `docs/uv.lock`;
   `uv sync --directory docs`.
3. `npm run docs:api` (TypeDoc for shared, ai, server).
4. `docs/.venv/bin/sphinx-build -W -b html docs docs/_build/html` — warnings
   are errors.
5. Uploads the built HTML as the `docs-html` artifact.

## Reproducing locally

```bash
# Unit/integration tests (builds shared + ai first)
npm run test

# Lint checks (oxlint + markdownlint + Prettier)
npm run lint:all

# E2E tests: builds all packages, then runs Playwright with 4 workers
npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"

# Documentation (requires uv / Sphinx setup)
npm run docs

# Production container image
docker build -f deploy/containerfiles/server.Dockerfile -t mooo-local .

# E2E Playwright image
PW_VERSION=$(node -p "require('./package-lock.json').packages['node_modules/@playwright/test'].version")
docker build -f deploy/containerfiles/e2e.Dockerfile \
  --build-arg PLAYWRIGHT_VERSION="$PW_VERSION" \
  -t mooo-e2e-local .
```
