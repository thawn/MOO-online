# Master of Orion Online

This is Master of Orion as an online browser game. Enjoy the 4X space strategy game revived.

## Quick start

```bash
npm install
```

See [docs/setup.md](docs/setup.md) for prerequisites and database options, and
[docs/ci.md](docs/ci.md) for CI workflows and container builds.

## Start dev servers

```bash
npm run dev          # root — runs server + client concurrently
```

### or individually

```bash
npm run dev -w packages/server   # Fastify on :3000
npm run dev -w packages/client   # Vite on :5173 (proxies /api → :3000)
```
