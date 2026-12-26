import { computeShipAttack, treatyAllowsCombat } from '@mooo/shared';
import type { Planet, Ship, ShipComponent, ShipDesign } from '@mooo/shared';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { breakTreatyWithOpponent } from './treatyEnforcement.js';
import { fail } from './types.js';
import type { ServiceResult } from './types.js';

/**
 * Return the defender's armed ships that block landing on `planet`: ships at
 * the planet's star or orbiting the target planet itself.
 */
export function getArmedDefenderShipsAtStar(
  allShips: Ship[],
  designsById: Map<number, ShipDesign>,
  componentConfigs: ShipComponent[],
  planet: Planet,
  defenderId: number
): Ship[] {
  return allShips.filter((s) => {
    if (s.owner_id !== defenderId) return false;
    if (s.location_type === 'transit') return false;
    if (s.location_type === 'planet' && s.location_id !== planet.id) return false;
    if (s.location_type === 'star' && s.location_id !== planet.star_id) return false;
    if (s.location_type !== 'planet' && s.location_type !== 'star') return false;
    const design = designsById.get(s.design_id);
    return design != null && computeShipAttack(design.components, componentConfigs) > 0;
  });
}

export function hasArmedDefenderAtStar(
  allShips: Ship[],
  designsById: Map<number, ShipDesign>,
  componentConfigs: ShipComponent[],
  planet: Planet,
  defenderId: number
): boolean {
  return (
    getArmedDefenderShipsAtStar(allShips, designsById, componentConfigs, planet, defenderId)
      .length > 0
  );
}

export async function enforceCombatTreaty(
  currentPlayer: number,
  opponentId: number,
  ignoreTreaty: boolean | undefined,
  actionDescription: string
): Promise<ServiceResult<undefined>> {
  const treaty = await TreatiesRepo.getPlayerTreaty(currentPlayer, opponentId);
  if (!treaty || treatyAllowsCombat(treaty.treatyType)) {
    return { ok: true, data: undefined };
  }

  if (!ignoreTreaty) {
    return fail(
      403,
      `Cannot ${actionDescription} while a non-aggression pact is active with the target. Authorize the action to break the pact.`
    );
  }

  await breakTreatyWithOpponent(currentPlayer, opponentId);
  return { ok: true, data: undefined };
}
