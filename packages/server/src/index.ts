import Fastify from 'fastify';
import cors from '@fastify/cors';
import staticPlugin from '@fastify/static';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { registerRoutes } from './routes/register.js';

import { pool } from './db/connection.js';
import { ensureSchema } from './db/resetDatabase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Ensure database schema matches schema.sql — only resets when schema changes.
await ensureSchema(pool as import('./db/sqlitePool.js').SqlitePool);

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });

// Serve client static files from public/ (built into container)
// __dirname is packages/server/dist/ at runtime, so ../../.. = project root (/app)
// CLIENT_DIST_DIR allows e2e tests to serve the locally built client bundle.
const publicDir = process.env.CLIENT_DIST_DIR ?? path.join(__dirname, '..', '..', '..', 'public');
await app.register(staticPlugin, {
  root: publicDir,
  prefix: '/',
  decorateReply: false,
  setHeaders: (res, pathname) => {
    if (/\.(?:css|js|png|jpg|jpeg|gif|ico|svg|woff2?|webp|webm|mp4|ttf|otf|eot)$/.test(pathname)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    if (pathname.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
});

await registerRoutes(app, { includeSeedRoutes: true, includeHealth: true });

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`Server listening on http://${config.host}:${config.port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
