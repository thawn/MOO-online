import {
  SLIDER_KEYS,
  isWritableColumn,
  validateLockedSliders,
  validateSliderValue,
  ensureSliderSum,
  type Sliders,
  type UserWritableTable,
  USER_WRITABLE_COLUMNS,
} from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

const NUMERIC_SLIDER_COLUMNS = new Set<string>(SLIDER_KEYS);

export async function storeUserInput(
  currentPlayer: number,
  body: Record<string, unknown>
): Promise<ServiceResult<{ totalUpdated: number; details: Record<string, number> }>> {
  let totalUpdated = 0;
  const details: Record<string, number> = {};
  const tables = Object.keys(body) as UserWritableTable[];

  const result = await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const table of tables) {
      if (!(table in USER_WRITABLE_COLUMNS)) continue;

      const rows = body[table];
      if (!rows || typeof rows !== 'object') continue;

      for (const [idStr, updates] of Object.entries(
        rows as Record<string, Record<string, unknown>>
      )) {
        const id = parseInt(idStr, 10);
        if (Number.isNaN(id)) continue;
        const updateRecord = updates as Record<string, unknown>;

        if (table === 'planets') {
          const hasSliderUpdate = SLIDER_KEYS.some((k) => k in updateRecord);
          if (hasSliderUpdate) {
            const existingPlanet = await PlanetsRepo.getById(id);
            if (!existingPlanet) return fail(404, `Planet ${id} not found`);
            if (existingPlanet.owner_id !== currentPlayer) {
              return fail(403, `Planet ${id} does not belong to player ${currentPlayer}`);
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
                if (err) return fail(400, err);
                candidateSliders[key] = value as number;
              }
            }

            try {
              ensureSliderSum(candidateSliders);
            } catch (err) {
              const message = err instanceof Error ? err.message : 'Invalid slider allocation';
              return fail(400, `Slider values for planet ${id} are invalid: ${message}`);
            }
          }
        }

        for (const [col, value] of Object.entries(updateRecord)) {
          if (!isWritableColumn(table, col)) continue;

          if (NUMERIC_SLIDER_COLUMNS.has(col)) {
            const err = validateSliderValue(col, value);
            if (err) return fail(400, err);
          }

          if (col === 'lockedSliders') {
            const err = validateLockedSliders(value);
            if (err) return fail(400, err);
          }

          let affected = 0;
          if (table === 'planets') {
            affected = await PlanetsRepo.updateColumnForOwner(
              id,
              currentPlayer,
              col,
              value as string | number
            );
            if (affected === 0) {
              return fail(403, `Planet ${id} does not belong to player ${currentPlayer}`);
            }
          } else if (table === 'stars') {
            affected = await StarsRepo.updateColumn(id, col, value as string | null);
          } else if (table === 'ships') {
            affected = await ShipsRepo.updateColumnForOwner(
              id,
              currentPlayer,
              col,
              value as string | number | boolean
            );
            if (affected === 0) {
              return fail(403, `Ship ${id} does not belong to player ${currentPlayer}`);
            }
          } else if (table === 'players') {
            affected = await PlayersRepo.updateColumnForOwner(
              id,
              currentPlayer,
              col,
              value as string | number
            );
            if (affected === 0) {
              return fail(403, `Player ${id} does not belong to player ${currentPlayer}`);
            }
          }

          totalUpdated += affected;
          details[`${table}.${id}.${col}`] = affected;
        }
      }
    }

    return ok({ totalUpdated, details });
  });

  return result;
}
