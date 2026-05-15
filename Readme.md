# Master of Orion Online

This is a Master of Orion as an online browser game. Enjoy the 4X space strategy game revived.

## Quick start

## Start dev servers

```bash
npm run dev          # root — runs server + client concurrently
```

### or individually

```bash
npm run dev -w packages/server   # Fastify on :3000
npm run dev -w packages/client   # Vite on :5173 (proxies /api → :3000)
```

Re-initialize DB (drops and recreates from scratch):

```bash
mysql -u root -p < packages/server/db/schema.sql
```

`PlanetPanel.svelte` calls `calculatePlanetStats()` from `@mooo/shared` directly for real-time projected growth — the exact same function the server uses. No more stale stats column.
