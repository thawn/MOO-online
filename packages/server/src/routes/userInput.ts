import type { FastifyInstance } from 'fastify';
import { USER_WRITABLE_COLUMNS, isWritableColumn, SLIDER_KEYS } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import type { StoreUserInputRequest, StoreUserInputResponse, UserWritableTable } from '@mooo/shared';

const VALID_SLIDER_KEYS = new Set<string>(SLIDER_KEYS);

const NUMERIC_SLIDER_COLUMNS = new Set<string>([
  'shipResources',
  'defenseResources',
  'industryResources',
  'ecoResources',
  'researchResources',
]);

/**
 * Validate the value of the lockedSliders column.
 * Returns an error message if invalid, or null if valid.
 */
function validateLockedSliders(value: unknown): string | null {
  if (typeof value !== 'string') return 'lockedSliders must be a string';
  if (value === '') return null;
  for (const token of value.split(',')) {
    const key = token.trim();
    if (!VALID_SLIDER_KEYS.has(key)) {
      return `lockedSliders contains invalid key: "${key}"`;
    }
  }
  return null;
}

/**
 * Validate a numeric slider value: must be a finite number in [0, 100].
 * Returns an error message if invalid, or null if valid.
 */
function validateSliderValue(col: string, value: unknown): string | null {
  if (typeof value !== 'number' || !isFinite(value)) {
    return `${col} must be a finite number`;
  }
  if (value < 0 || value > 100) {
    return `${col} must be between 0 and 100 (got ${value})`;
  }
  return null;
}

export async function userInputRoute(app: FastifyInstance) {
  app.post<{ Body: StoreUserInputRequest }>('/api/store_user_input', async (request, reply) => {
    const body = request.body;

    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }

    const { currentPlayer } = body;
    if (!currentPlayer || typeof currentPlayer !== 'number') {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    let totalUpdated = 0;
    const details: Record<string, number> = {};

    try {
      const tables = Object.keys(body) as UserWritableTable[];

      for (const table of tables) {
        if (!(table in USER_WRITABLE_COLUMNS)) continue;

        const rows = body[table];
        if (!rows || typeof rows !== 'object') continue;

        for (const [idStr, updates] of Object.entries(rows as Record<string, Record<string, unknown>>)) {
          const id = parseInt(idStr, 10);
          if (isNaN(id)) continue;

          const updateRecord = updates as Record<string, unknown>;

          // Validate resulting slider sum for planet updates (even partial slider payloads).
          if (table === 'planets') {
            const hasSliderUpdate = SLIDER_KEYS.some((k) => k in updateRecord);
            if (hasSliderUpdate) {
              const existingPlanet = await PlanetsRepo.getById(id);
              if (!existingPlanet) {
                return reply.status(404).send({ message: `Planet ${id} not found` });
              }
              if (existingPlanet.owner_id !== currentPlayer) {
                return reply.status(403).send({
                  message: `Planet ${id} does not belong to player ${currentPlayer}`,
                });
              }

              const candidateSliders: Record<string, number> = {
                shipResources: existingPlanet.shipResources,
                defenseResources: existingPlanet.defenseResources,
                industryResources: existingPlanet.industryResources,
                ecoResources: existingPlanet.ecoResources,
                researchResources: existingPlanet.researchResources,
              };

              for (const key of SLIDER_KEYS) {
                if (key in updateRecord) {
                  const value = updateRecord[key];
                  const err = validateSliderValue(key, value);
                  if (err) return reply.status(400).send({ message: err });
                  candidateSliders[key] = value as number;
                }
              }

              const sum = SLIDER_KEYS.reduce((acc, key) => acc + candidateSliders[key], 0);
              if (Math.abs(sum - 100) > 0.01) {
                return reply.status(400).send({
                  message: `Slider values for planet ${id} must sum to 100 (got ${sum.toFixed(4)})`,
                });
              }
            }
          }

          for (const [col, value] of Object.entries(updateRecord)) {
            if (!isWritableColumn(table, col)) continue;

            // Validate slider values
            if (NUMERIC_SLIDER_COLUMNS.has(col)) {
              const err = validateSliderValue(col, value);
              if (err) return reply.status(400).send({ message: err });
            }

            if (col === 'lockedSliders') {
              const err = validateLockedSliders(value);
              if (err) return reply.status(400).send({ message: err });
            }

            let affected = 0;
            if (table === 'planets') {
              // Enforce planet ownership: only the owning player may update their planets
              affected = await PlanetsRepo.updateColumnForOwner(id, currentPlayer, col, value as string | number);
              if (affected === 0) {
                return reply.status(403).send({
                  message: `Planet ${id} does not belong to player ${currentPlayer}`,
                });
              }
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
