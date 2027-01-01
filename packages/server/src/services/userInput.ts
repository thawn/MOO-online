import {
  SLIDER_KEYS,
  isWritableColumn,
  isGovernorAssignment,
  isGovernorType,
  validateLockedSliders,
  validateSliderValue,
  normalizeSliderValue,
  ensureSliderSum,
  STAR_SOVEREIGN_COLUMNS,
  type Sliders,
  type UserWritableTable,
  USER_WRITABLE_COLUMNS,
} from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { pool } from '../db/connection.js';
import {
  rollbackTransaction,
  withTransaction,
  type PoolWithTransactions,
} from '../db/transaction.js';
import { fail, ok } from './types.js';
import {
  applyGovernorAssignments,
  captureEffectivePlanetAllocations,
} from './applyGovernorAssignments.js';
import { playerHasStarPresence, playerOwnsPlanetAtStar } from './starAccess.js';
import type { ServiceResult } from './types.js';

function failTx(status: number, message: string): never {
  return rollbackTransaction(fail(status, message));
}

const NUMERIC_SLIDER_COLUMNS = new Set<string>(SLIDER_KEYS);
const DEFENSE_TARGET_COLUMNS = new Set<string>([
  'governor_defense_target',
  'empire_governor_defense_target',
]);

function bodyHasGovernorInput(body: Record<string, unknown>): boolean {
  const planetRows = body.planets;
  if (planetRows && typeof planetRows === 'object') {
    for (const updates of Object.values(planetRows as Record<string, Record<string, unknown>>)) {
      if (updates && ('governor' in updates || 'governor_defense_target' in updates)) return true;
    }
  }
  const starRows = body.stars;
  if (starRows && typeof starRows === 'object') {
    for (const updates of Object.values(starRows as Record<string, Record<string, unknown>>)) {
      if (updates && ('governor' in updates || 'governor_defense_target' in updates)) return true;
    }
  }
  const playerRows = body.players;
  if (playerRows && typeof playerRows === 'object') {
    for (const updates of Object.values(playerRows as Record<string, Record<string, unknown>>)) {
      if (
        updates &&
        ('empire_governor' in updates || 'empire_governor_defense_target' in updates)
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function storeUserInput(
  currentPlayer: number,
  body: Record<string, unknown>
): Promise<ServiceResult<{ totalUpdated: number; details: Record<string, number> }>> {
  let totalUpdated = 0;
  const details: Record<string, number> = {};
  const tables = Object.keys(body) as UserWritableTable[];
  const actingPlayer = await PlayersRepo.getById(currentPlayer);
  let governorAssignmentChanged = false;
  const frozenAllocations = bodyHasGovernorInput(body)
    ? await captureEffectivePlanetAllocations(currentPlayer)
    : undefined;

  const result = await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    const writes: Array<{
      table: UserWritableTable;
      id: number;
      col: string;
      value: string | number | boolean | null;
    }> = [];

    // Validation pass: reject the complete request before any write is issued.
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
          for (const key of SLIDER_KEYS) {
            if (key in updateRecord && typeof updateRecord[key] === 'number') {
              updateRecord[key] = normalizeSliderValue(updateRecord[key] as number);
            }
          }
        }

        const writableUpdates = Object.entries(updateRecord).filter(([col]) =>
          isWritableColumn(table, col)
        );
        if (writableUpdates.length === 0) continue;

        if (table === 'planets') {
          const existingPlanet = await PlanetsRepo.getById(id);
          if (!existingPlanet) return failTx(404, `Planet ${id} not found`);
          if (existingPlanet.owner_id !== currentPlayer) {
            return failTx(403, `Planet ${id} does not belong to player ${currentPlayer}`);
          }
          if (SLIDER_KEYS.some((key) => key in updateRecord)) {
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
                if (err) return failTx(400, err);
                candidateSliders[key] = value as number;
              }
            }
            try {
              ensureSliderSum(candidateSliders);
            } catch (err) {
              const message = err instanceof Error ? err.message : 'Invalid slider allocation';
              return failTx(400, `Slider values for planet ${id} are invalid: ${message}`);
            }
          }
        } else if (table === 'ships') {
          const ship = await ShipsRepo.getById(id);
          if (!ship || ship.owner_id !== currentPlayer) {
            return failTx(403, `Ship ${id} does not belong to player ${currentPlayer}`);
          }
        } else if (table === 'players') {
          const player = await PlayersRepo.getById(id);
          if (!player || id !== currentPlayer) {
            return failTx(403, `Player ${id} does not belong to player ${currentPlayer}`);
          }
        }

        const hasGovernorUpdate =
          (table === 'planets' &&
            ('governor' in updateRecord || 'governor_defense_target' in updateRecord)) ||
          (table === 'stars' &&
            ('governor' in updateRecord || 'governor_defense_target' in updateRecord)) ||
          (table === 'players' &&
            ('empire_governor' in updateRecord ||
              'empire_governor_defense_target' in updateRecord));
        if (hasGovernorUpdate) {
          governorAssignmentChanged = true;
        }
        if (table === 'stars') {
          const editsSovereignField = writableUpdates.some(([col]) =>
            (STAR_SOVEREIGN_COLUMNS as readonly string[]).includes(col)
          );
          if (editsSovereignField) {
            if (!(await playerOwnsPlanetAtStar(currentPlayer, id))) {
              return failTx(403, `Player ${currentPlayer} does not own a planet in star ${id}`);
            }
          } else if (!(await playerHasStarPresence(currentPlayer, id))) {
            return failTx(403, `Player ${currentPlayer} has no presence at star ${id}`);
          }
        }

        for (const [col, value] of writableUpdates) {
          if (col === 'governor') {
            if (!isGovernorAssignment(value as string)) {
              return failTx(400, `Invalid governor assignment: ${String(value)}`);
            }
            if (isGovernorType(value as string) && (actingPlayer?.governors_enabled ?? 0) <= 0) {
              return failTx(403, 'Administrative Governors (Sociology level 6) required');
            }
          }
          if (col === 'empire_governor') {
            if (!isGovernorAssignment(value as string) || value === 'inherit') {
              return failTx(400, `Invalid empire governor assignment: ${String(value)}`);
            }
            if (isGovernorType(value as string) && (actingPlayer?.governors_enabled ?? 0) <= 0) {
              return failTx(403, 'Administrative Governors (Sociology level 6) required');
            }
          }
          if (DEFENSE_TARGET_COLUMNS.has(col)) {
            const target = value;
            if (
              typeof target !== 'number' ||
              !Number.isInteger(target) ||
              target < 0 ||
              target > 100000
            ) {
              return failTx(400, `Invalid defense target: ${String(value)}`);
            }
            if ((actingPlayer?.governors_enabled ?? 0) <= 0) {
              return failTx(403, 'Administrative Governors (Sociology level 6) required');
            }
          }
          if (NUMERIC_SLIDER_COLUMNS.has(col)) {
            const err = validateSliderValue(col, value);
            if (err) return failTx(400, err);
          }
          if (col === 'lockedSliders') {
            const err = validateLockedSliders(value);
            if (err) return failTx(400, err);
          }
          writes.push({
            table,
            id,
            col,
            value: value as string | number | boolean | null,
          });
        }
      }
    }

    for (const { table, id, col, value } of writes) {
      let affected = 0;
      if (table === 'planets') {
        affected = await PlanetsRepo.updateColumnForOwner(
          id,
          currentPlayer,
          col,
          value as string | number
        );
      } else if (table === 'stars') {
        affected = await StarsRepo.updateColumn(id, col, value as string | null);
      } else if (table === 'ships') {
        affected = await ShipsRepo.updateColumnForOwner(
          id,
          currentPlayer,
          col,
          value as string | number | boolean
        );
      } else if (table === 'players') {
        affected = await PlayersRepo.updateColumnForOwner(
          id,
          currentPlayer,
          col,
          value as string | number
        );
      }
      if (affected === 0 && table !== 'stars') {
        return failTx(
          403,
          `${table.slice(0, -1)} ${id} does not belong to player ${currentPlayer}`
        );
      }
      totalUpdated += affected;
      details[`${table}.${id}.${col}`] = affected;
    }

    if (governorAssignmentChanged) {
      await applyGovernorAssignments(currentPlayer, frozenAllocations);
    }

    return ok({ totalUpdated, details });
  });

  return result;
}
