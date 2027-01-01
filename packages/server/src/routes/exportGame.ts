import type { FastifyInstance } from 'fastify';
import { REPLAY_VERSION } from '@mooo/shared';
import { buildGameSnapshot, importGameSnapshot } from '../services/exportGame.js';
import { sendServiceResult } from './helpers.js';

export const REPLAY_SCHEMA_VERSION = REPLAY_VERSION;

export async function exportGameRoute(app: FastifyInstance) {
  app.get('/api/export_game', async (_request, reply) => {
    return reply.send(await buildGameSnapshot());
  });

  app.post('/api/import_game', async (request, reply) => {
    const result = await importGameSnapshot(request.body);
    return sendServiceResult(reply, result, () => ({ ok: true }));
  });
}
