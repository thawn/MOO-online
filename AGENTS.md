# AGENTS.md

## Project overview

Master of Orion Online — a browser-based 4X space strategy game. Jekyll static site generator (templates/layouts) combined with PHP backend (`play.php`) and a MySQL database. Grunt orchestrates the build pipeline.

## Source vs build directories

- **Edit source files in `_src/`** — never edit `build/` directly; it is a Grunt-generated staging area that gets wiped on `grunt clean`.
- `assets/` (repo root) holds hand-authored CSS/JS; Grunt copies it into `build/assets/`.
- Jekyll runs inside `build/`, not `_src/`.

## Key commands

```bash
npm install              # install Grunt and plugins first

grunt                    # full production build: clean → copy → concat → uglify → cssmin → processhtml
grunt dev                # dev build + jekyll --watch (no minification, replaces _config.yml destination for macOS)
grunt assembledev        # copy _src and assets to build/ without running Jekyll (fast incremental)
grunt build              # production build + jekyll build (outputs to /Library/Webserver/Documents on macOS)
grunt watch              # watch _src/**/*.{js,css,html,php} and run assembledev on change
```

`grunt build` / `grunt dev` both run `replace:mac`, which rewrites `_config.yml`'s `destination` from `_site` to `/Library/Webserver/Documents`. This is macOS Apache's document root — the project is designed to be served locally from there, not `_site`.

## Build pipeline details

1. `clean` — deletes `build/`
2. `copy:src` — copies `_src/**/*` → `build/`
3. `copy:assets` — copies `assets/**/*` → `build/assets/`
4. `concat` — bundles jQuery + Bootstrap + `assets/js/custom.js` → `build/assets/js/jquery_bootstrap_custom.js`; also bundles Bootstrap CSS + `assets/css/custom.css`
5. `uglify` / `cssmin` — minifies the concatenated bundles
6. `processhtml` — rewrites `_includes/js.html` and `_includes/head.html` to reference minified assets (strips CDN `<script>` tags in dev HTML comments)
7. `replace:mac` — patches `_config.yml` destination
8. `exec:build` / `exec:dev` — runs `jekyll build` or `jekyll build --watch` inside `build/`

## PHP backend

`play.php` is the sole API endpoint. It accepts `GET ?action=<name>` and `POST data=<json>`. Actions:
- `new_galaxy` — creates stars, planets, players (falls through to `get_player_game_data`)
- `get_player_game_data` — requires `data.currentPlayer`
- `store_user_input` — bulk update via `Database_Connector::store_user_input()`
- `next_turn` — advances game state, requires `data.currentPlayer` to return results

`debug.php` is a browser-based integration test harness; it exercises all actions against a live database and displays results inline.

## Database

MySQL database name, user, and password are all `mooo` (see `_src/_data/database.sql`). Initialize with:

```bash
mysql -u root -p < _src/_data/database.sql
```

`Database_Connector.php` expects credentials hardcoded or via config — check that file before deploying. The `user_writable_columns` table controls which planet/star columns `store_user_input` will accept writes for (security whitelist).

## Jekyll quirks

- Jekyll runs inside `build/`, not the repo root — `jekyll` commands must be run from `build/` (Grunt handles this via `exec` tasks).
- `_config.yml` in `_src/` uses `destination: "_site"`. After `replace:mac`, `build/_config.yml` uses `/Library/Webserver/Documents`.
- The `jekyll-picture-tag` plugin is listed in `_config.yml` but the `.rb` file lives in `_src/_plugins/` — it gets copied to `build/_plugins/` by Grunt.
- Front matter with `navorder` and `uid` fields drives navbar generation (see `_includes/navbar.html`).

## No tests via npm

`npm test` is a stub that exits 1. All testing is manual via `debug.php` in the browser against a live database.

## Assets not to confuse

- `assets/js/custom.js` — hand-authored game JS (edit this)
- `assets/js/SVGPanZoom.js` — third-party pan/zoom library (do not edit)
- `build/` — generated, ignored by git
