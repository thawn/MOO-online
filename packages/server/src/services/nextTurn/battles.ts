import { BattleResultsRepo } from '../../db/repositories/BattleResultsRepo.js';
import { resolveSpaceCombat, type TreatyMap } from '../spaceCombat.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import { resolveInvasion, resolveOrphanCleanup } from '../invasion.js';
import { canDetectStar } from '@mooo/shared';
import type {
  BattleResult,
  GroundBattleResult,
  Ship,
  Planet,
  Player,
  Star as StarType,
} from '@mooo/shared';
import type { SharedConfig } from './types.js';

/**
 * Resolve space combat, invasions, orphan cleanup.
 * Persists battle results to DB. Returns battles enriched with DB row IDs
 * for the current player's response.
 */
export async function resolveAndPersistBattles(
  currentPlayer: number,
  players: Player[],
  allPlanets: Planet[],
  sharedConfig: SharedConfig,
  playerTechData: Map<
    number,
    { techIds: number[]; techNames: string[]; techBonuses: Record<string, number> }
  >,
  shipsAfterMovement: Ship[]
): Promise<{
  battlesWithRowId: (BattleResult | GroundBattleResult)[];
  allBattles: (BattleResult | GroundBattleResult)[];
}> {
  // Load all active treaties
  const treatyMap: TreatyMap = new Map();
  for (const player of players) {
    const treaties = await TreatiesRepo.getPlayerTreaties(player.id);
    for (const [opponentId, treaty] of treaties) {
      const key = `${Math.min(player.id, opponentId)}:${Math.max(player.id, opponentId)}`;
      treatyMap.set(key, treaty.treatyType);
    }
  }
  const playersById = new Map(players.map((p) => [p.id, p]));
  const allBattles: (BattleResult | GroundBattleResult)[] = [];

  const spaceBattles = await resolveSpaceCombat(
    shipsAfterMovement,
    allPlanets,
    sharedConfig.stars,
    sharedConfig.starsById,
    players,
    sharedConfig.componentConfigs,
    sharedConfig.hullConfigs,
    sharedConfig.allDesignsById,
    new Map([...playerTechData].map(([k, v]) => [k, v.techNames])),
    treatyMap
  );
  allBattles.push(...spaceBattles);

  const groundBattles = await resolveInvasion(
    allPlanets,
    players,
    playersById,
    sharedConfig.stars,
    sharedConfig.starsById,
    sharedConfig.allDesignsById,
    sharedConfig.componentConfigs,
    new Map([...playerTechData].map(([k, v]) => [k, v.techBonuses])),
    treatyMap
  );
  allBattles.push(...groundBattles);

  const orphanBattles = await resolveOrphanCleanup(
    allPlanets,
    sharedConfig.stars,
    sharedConfig.allDesignsById,
    sharedConfig.componentConfigs,
    players
  );
  for (const battle of orphanBattles) {
    const existing = allBattles.find(
      (b) => !('battleType' in b) && (b as BattleResult).star_id === battle.star_id
    );
    if (existing) {
      const ext = existing as BattleResult;
      const mergedSurrendered = [
        ...(ext.surrenderedShips ?? []),
        ...(battle.surrenderedShips ?? []),
      ];
      ext.surrenderedShips = mergedSurrendered.length > 0 ? mergedSurrendered : undefined;
      const mergedDestroyed = [
        ...(ext.destroyedUnarmedShips ?? []),
        ...(battle.destroyedUnarmedShips ?? []),
      ];
      ext.destroyedUnarmedShips = mergedDestroyed.length > 0 ? mergedDestroyed : undefined;
    } else {
      allBattles.push(battle);
    }
  }

  // Filter out redundant surrender battles
  const filteredBattles = allBattles.filter((b) => {
    if ('battleType' in b && b.battleType === 'ground') return true;
    const sb = b as BattleResult;
    return (
      sb.rounds.length > 0 ||
      (sb.surrenderedShips != null && sb.surrenderedShips.length > 0) ||
      (sb.destroyedUnarmedShips != null && sb.destroyedUnarmedShips.length > 0) ||
      sb.attackerSurvivors.length > 0 ||
      sb.defenderSurvivors.length > 0
    );
  });

  const battlesWithRowId: (BattleResult | GroundBattleResult)[] = [];
  const currentPlayerObj = players.find((p) => p.id === currentPlayer);
  const turnNumber = currentPlayerObj?.turn ?? 1;

  if (filteredBattles.length > 0) {
    const jsonStr = JSON.stringify;

    for (const battle of filteredBattles) {
      const atkId = await BattleResultsRepo.insert(
        turnNumber,
        battle.attackerOwnerId,
        jsonStr(battle)
      );
      const defId = await BattleResultsRepo.insert(
        turnNumber,
        battle.defenderOwnerId,
        jsonStr(battle)
      );
      const rowId =
        battle.attackerOwnerId === currentPlayer
          ? atkId
          : battle.defenderOwnerId === currentPlayer
            ? defId
            : null;
      if (rowId !== null) {
        battlesWithRowId.push({ ...battle, dbRowId: rowId } as BattleResult | GroundBattleResult);
      }

      // Determine whether the current player can observe this battle
      if (battle.attackerOwnerId !== currentPlayer && battle.defenderOwnerId !== currentPlayer) {
        let targetStar: { id: number; x: number; y: number } | null = null;

        if ('battleType' in battle && battle.battleType === 'ground') {
          const planet = allPlanets.find((p) => p.id === battle.planetId);
          if (planet) {
            const star = sharedConfig.starsById.get(planet.star_id);
            if (star) targetStar = { id: star.id, x: star.x, y: star.y };
          }
        } else {
          const spaceBattle = battle as BattleResult;
          if (spaceBattle.star_id != null) {
            const star = sharedConfig.starsById.get(spaceBattle.star_id);
            if (star) targetStar = { id: star.id, x: star.x, y: star.y };
          }
        }

        if (targetStar) {
          const observerPlayer = players.find((p) => p.id === currentPlayer)!;
          const ownedPlanetsForObserver = allPlanets.filter((p) => p.owner_id === currentPlayer);
          const ownShipsForObserver = shipsAfterMovement.filter(
            (s) => s.owner_id === currentPlayer
          );

          const visibility = canDetectStar(
            currentPlayer,
            targetStar as StarType,
            ownedPlanetsForObserver,
            ownShipsForObserver,
            sharedConfig.stars,
            allPlanets,
            observerPlayer.detection_range,
            observerPlayer.ship_detection_range
          );

          if (visibility !== 'none') {
            const partial = visibility === 'spotted';
            const observedBattle = {
              ...battle,
              observed: true,
              partialObservation: partial,
            };

            const obsId = await BattleResultsRepo.insert(
              turnNumber,
              currentPlayer,
              jsonStr(observedBattle)
            );
            battlesWithRowId.push({
              ...observedBattle,
              dbRowId: obsId,
            } as BattleResult | GroundBattleResult);
          }
        }
      }
    }
  }

  return { battlesWithRowId, allBattles };
}
