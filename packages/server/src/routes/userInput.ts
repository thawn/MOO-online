import type { FastifyInstance } from 'fastify';
import {
  USER_WRITABLE_COLUMNS,
  isWritableColumn,
  SLIDER_KEYS,
  type Sliders,
  validateLockedSliders,
  validateSliderValue,
  ensureSliderSum,
} from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import type {
  StoreUserInputRequest,
  StoreUserInputResponse,
  UserWritableTable,
} from '@mooo/shared';

const NUMERIC_SLIDER_COLUMNS = new Set<string>([
  'shipResources',
  'defenseResources',
  'industryResources',
  'ecoResources',
  'researchResources',
]);

export async function userInputRoute(app: FastifyInstance) {
  app.post<{ Body: StoreUserInputRequest }>('/api/store_user_input', async (request, reply) => {
    const body = request.body;

    if (!body || typeof body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }

    const { currentPlayer } = body;
    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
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

        for (const [idStr, updates] of Object.entries(
          rows as Record<string, Record<string, unknown>>
        )) {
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

              const candidateSliders: Sliders = {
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

              try {
                ensureSliderSum(candidateSliders);
              } catch (err) {
                const message = err instanceof Error ? err.message : 'Invalid slider allocation';
                return reply.status(400).send({
                  message: `Slider values for planet ${id} are invalid: ${message}`,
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
              affected = await PlanetsRepo.updateColumnForOwner(
                id,
                currentPlayer,
                col,
                value as string | number
              );
              if (affected === 0) {
                return reply.status(403).send({
                  message: `Planet ${id} does not belong to player ${currentPlayer}`,
                });
              }
            } else if (table === 'stars') {
              affected = await StarsRepo.updateColumn(id, col, value as string | null);
            } else if (table === 'ships') {
              // Enforce ship ownership
              affected = await ShipsRepo.updateColumnForOwner(
                id,
                currentPlayer,
                col,
                value as string | number | boolean
              );
              if (affected === 0) {
                return reply.status(403).send({
                  message: `Ship ${id} does not belong to player ${currentPlayer}`,
                });
              }
            } else if (table === 'players') {
              // Players may only update their own row
              affected = await PlayersRepo.updateColumnForOwner(
                id,
                currentPlayer,
                col,
                value as string | number
              );
              if (affected === 0) {
                return reply.status(403).send({
                  message: `Player ${id} does not belong to player ${currentPlayer}`,
                });
              }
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
