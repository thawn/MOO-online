import { computeVisibleShips } from '@mooo/shared';
import type { BattleResult, GroundBattleResult, Planet, Player, Ship } from '@mooo/shared';
import { DiplomaticStatesRepo } from '../../../db/repositories/DiplomaticStatesRepo.js';
import { enrichShips } from '../../shipView.js';
import type { SharedConfig } from '../types.js';

export async function applyDetectionContact(
  players: Player[],
  allPlanets: Planet[],
  shipsAfterMovement: Ship[],
  sharedConfig: SharedConfig,
  combatPairsByPlayer: Map<number, Set<number>>
): Promise<void> {
  const designsById = new Map(sharedConfig.allDesigns.map((d) => [d.id, d]));
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const shipsWithDesign = enrichShips(shipsAfterMovement, designsById, planetsById);

  for (const player of players) {
    const ownedPlanets = allPlanets.filter((p) => p.owner_id === player.id);
    const vis = computeVisibleShips(
      player.id,
      shipsWithDesign,
      ownedPlanets,
      allPlanets,
      sharedConfig.stars,
      player.detection_range,
      player.ship_detection_range
    );
    const detectedOpponentIds = new Set<number>();
    for (const ship of [...vis.detected, ...vis.spotted]) {
      if (ship.owner_id !== player.id) detectedOpponentIds.add(ship.owner_id);
    }

    const combatPairs = combatPairsByPlayer.get(player.id);
    for (const opponentId of detectedOpponentIds) {
      if (combatPairs?.has(opponentId)) continue;
      await DiplomaticStatesRepo.ensureExists(player.id, opponentId);
    }
  }
}

export async function applyShipPlanetContact(
  players: Player[],
  allPlanets: Planet[],
  shipsAfterMovement: Ship[],
  combatPairsByPlayer: Map<number, Set<number>>
): Promise<void> {
  const starToPlanetOwners = new Map<number, Set<number>>();
  for (const p of allPlanets) {
    if (p.owner_id == null) continue;
    const owners = starToPlanetOwners.get(p.star_id) ?? new Set();
    owners.add(p.owner_id);
    starToPlanetOwners.set(p.star_id, owners);
  }
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));

  for (const player of players) {
    const ownShips = shipsAfterMovement.filter(
      (s) => s.owner_id === player.id && s.location_type !== 'transit'
    );
    for (const ship of ownShips) {
      let starId: number | undefined;
      if (ship.location_type === 'star') starId = ship.location_id;
      else if (ship.location_type === 'planet') {
        starId = planetsById.get(ship.location_id)?.star_id;
      }
      if (starId == null) continue;
      const planetOwners = starToPlanetOwners.get(starId);
      if (!planetOwners) continue;
      const combatPairs = combatPairsByPlayer.get(player.id);
      for (const opponentId of planetOwners) {
        if (opponentId === player.id) continue;
        if (combatPairs?.has(opponentId)) continue;
        await DiplomaticStatesRepo.ensureExists(player.id, opponentId);
      }
    }
  }
}

export function getCombatPairs(
  allBattles: (BattleResult | GroundBattleResult)[]
): Map<number, Set<number>> {
  const combatPairsByPlayer = new Map<number, Set<number>>();
  for (const battle of allBattles) {
    const atkId = battle.attackerOwnerId;
    const defId = battle.defenderOwnerId;
    if (atkId === 0 || defId === 0) continue;
    if (!combatPairsByPlayer.has(atkId)) combatPairsByPlayer.set(atkId, new Set());
    if (!combatPairsByPlayer.has(defId)) combatPairsByPlayer.set(defId, new Set());
    combatPairsByPlayer.get(atkId)!.add(defId);
    combatPairsByPlayer.get(defId)!.add(atkId);
  }
  return combatPairsByPlayer;
}
