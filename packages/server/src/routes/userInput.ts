import type { FastifyInstance } from 'fastify';
import { USER_WRITABLE_COLUMNS, isWritableColumn } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import type { StoreUserInputRequest, StoreUserInputResponse, UserWritableTable } from '@mooo/shared';

export async function userInputRoute(app: FastifyInstance) {
  app.post<{ Body: StoreUserInputRequest }>('/api/store_user_input', async (request, reply) => {
    const body = request.body;
    let totalUpdated = 0;
    const details: Record<string, number> = {};

    try {
      const tables = Object.keys(body) as UserWritableTable[];

      for (const table of tables) {
        if (!(table in USER_WRITABLE_COLUMNS)) continue;

        const rows = body[table];
        if (!rows) continue;

        for (const [idStr, updates] of Object.entries(rows)) {
          const id = parseInt(idStr, 10);
          if (isNaN(id)) continue;

          for (const [col, value] of Object.entries(updates)) {
            if (!isWritableColumn(table, col)) continue;

            let affected = 0;
            if (table === 'planets') {
              affected = await PlanetsRepo.updateColumn(id, col, value as string | number);
            } else if (table === 'stars') {
              affected = await StarsRepo.updateColumn(id, col, value as string);
            }

            totalUpdated += affected;
            details[`${table}.${id}.${col}`] = affected;
          }
        }
      }

      const response: StoreUserInputResponse = {
        message: `Updated ${totalUpdated} rows.`,
        data: totalUpdated,
        details,
      };
      return reply.send(response);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      return reply.status(500).send({ message });
    }
  });
}
