import type { AiAction } from '@mooo/ai';
import { colonize } from '../services/colonize.js';
import { moveShip } from '../services/moveShip.js';
import { buildShip } from '../services/buildShip.js';
import { createShipDesign } from '../services/createShipDesign.js';
import { landColonists } from '../services/landColonists.js';
import { storeResearch } from '../services/storeResearch.js';
import { setPlanetSliders } from '../services/setPlanetSliders.js';
import { setEmpireFocus } from '../services/setEmpireFocus.js';
import { offerTreaty } from '../services/offerTreaty.js';
import { breakTreaty } from '../services/breakTreaty.js';

/**
 * Apply a single AI action by delegating to the same service functions
 * used by the HTTP API routes. Failures are silently ignored so a
 * misbehaving AI never blocks a turn.
 */
export async function applyAiAction(playerId: number, action: AiAction): Promise<void> {
  try {
    switch (action.type) {
      case 'setPlanetSliders':
        await setPlanetSliders(playerId, action.planetId, {
          shipResources: action.shipResources,
          defenseResources: action.defenseResources,
          industryResources: action.industryResources,
          ecoResources: action.ecoResources,
          researchResources: action.researchResources,
        });
        break;

      case 'setEmpireFocus':
        await setEmpireFocus(playerId, action.empireFocus);
        break;

      case 'setResearch':
        await storeResearch(playerId, {
          allocation: action.allocation as Record<string, number> | undefined,
          researchFocus: action.researchFocus,
          category: action.category,
          level: action.techId ?? null,
        });
        break;

      case 'createShipDesign':
        await createShipDesign(playerId, action.name, action.hullSize, action.components);
        break;

      case 'buildShip':
        await buildShip(playerId, action.starId, action.designId);
        break;

      case 'moveShip':
        await moveShip(
          playerId,
          action.shipId,
          action.destStarId ?? null,
          action.destPlanetId ?? null
        );
        break;

      case 'colonize':
        await colonize(playerId, action.shipId, action.planetId);
        break;

      case 'landColonists':
        await landColonists(playerId, action.planetId, action.shipIds);
        break;

      case 'offerTreaty':
        await offerTreaty(playerId, action.opponentId, action.treatyType);
        break;

      case 'breakTreaty':
        await breakTreaty(playerId, action.opponentId);
        break;
    }
  } catch {
    // Silently swallow unexpected errors so AI failures never block a turn.
  }
}

/** Apply a batch of AI actions for a single player. */
export async function applyAiActions(playerId: number, actions: AiAction[]): Promise<void> {
  for (const action of actions) {
    await applyAiAction(playerId, action);
  }
}
