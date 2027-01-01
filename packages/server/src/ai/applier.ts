import type { AiAction } from '@mooo/ai';
import { colonize } from '../services/colonize.js';
import { moveShip } from '../services/moveShip.js';
import { buildShip } from '../services/buildShip.js';
import { allocateCredits } from '../services/allocateCredits.js';
import { createShipDesign } from '../services/createShipDesign.js';
import { landColonists } from '../services/landColonists.js';
import { storeResearch } from '../services/storeResearch.js';
import { setPlanetSliders } from '../services/setPlanetSliders.js';
import { setEmpireFocus } from '../services/setEmpireFocus.js';
import { resolveAiTreatyOffer } from '../services/treatyNegotiation.js';
import { breakTreaty } from '../services/breakTreaty.js';
import { transferTroops } from '../services/transferTroops.js';
import type { ServiceResult } from '../services/types.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';

function reportFailure(playerId: number, action: AiAction, result: ServiceResult<unknown>): void {
  if (!result.ok) {
    console.warn(
      `[ai] player ${playerId} action ${action.type} failed (${result.status}): ${result.message}`
    );
  }
}

/**
 * Apply a single AI action by delegating to the same service functions
 * used by the HTTP API routes. Failed results are logged so a misbehaving
 * AI is visible without blocking the turn.
 */
export async function applyAiAction(
  playerId: number,
  action: AiAction
): Promise<ServiceResult<unknown> | null> {
  try {
    let result: ServiceResult<unknown>;
    return await withTransaction(pool as unknown as PoolWithTransactions, async () => {
      switch (action.type) {
        case 'setPlanetSliders':
          result = await setPlanetSliders(
            playerId,
            action.planetId,
            {
              shipResources: action.shipResources,
              defenseResources: action.defenseResources,
              industryResources: action.industryResources,
              ecoResources: action.ecoResources,
              researchResources: action.researchResources,
            },
            action.focus
          );
          break;

        case 'setEmpireFocus':
          result = await setEmpireFocus(playerId, action.empireFocus);
          break;

        case 'setResearch':
          result = await storeResearch(playerId, {
            allocation: action.allocation as Record<string, number> | undefined,
            researchFocus: action.researchFocus,
            category: action.category,
            level: action.techId ?? null,
          });
          break;

        case 'createShipDesign':
          result = await createShipDesign(
            playerId,
            action.name,
            action.hullSize,
            action.components
          );
          break;

        case 'buildShip': {
          const buildResult = await buildShip(playerId, action.starId, action.designId);
          if (buildResult.ok && action.buyWithCredits) {
            const buyResult = await allocateCredits(playerId, buildResult.data.queue_item_id);
            result = buyResult.ok ? buildResult : buyResult;
          } else {
            result = buildResult;
          }
          break;
        }

        case 'allocateCredits':
          result = await allocateCredits(playerId, action.queueItemId);
          break;

        case 'moveShip':
          result = await moveShip(
            playerId,
            action.shipId,
            action.destStarId ?? null,
            action.destPlanetId ?? null,
            undefined,
            action.detachFromFleet
          );
          break;

        case 'colonize':
          result = await colonize(playerId, action.shipId, action.planetId);
          break;

        case 'landColonists':
          result = await landColonists(playerId, action.planetId, action.shipIds);
          break;

        case 'offerTreaty':
          result = await resolveAiTreatyOffer(playerId, action.opponentId, action.treatyType, {
            attackTargets: action.attackTargets,
          });
          break;

        case 'breakTreaty':
          result = await breakTreaty(playerId, action.opponentId, action.treatyType);
          break;

        case 'transferTroops':
          result = await transferTroops(playerId, action.targetShipId, action.donorShipIds);
          break;
      }
      reportFailure(playerId, action, result);
      return result;
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[ai] player ${playerId} action ${action.type} threw: ${message}`);
    return null;
  }
}

/** Apply a batch of AI actions for a single player. */
export async function applyAiActions(playerId: number, actions: AiAction[]): Promise<void> {
  for (const action of actions) {
    await applyAiAction(playerId, action);
  }
}
