import { BattleResultsRepo } from '../../db/repositories/BattleResultsRepo.js';
import { resolveSpaceCombat } from '../spaceCombat.js';
import { resolveInvasion, resolveOrphanCleanup, returnNonInvadingOrbitShips } from '../invasion.js';
import { canDetectStar } from '@mooo/shared';
import { pool } from '../../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../../db/transaction.js';
import { loadTreatyMap } from '../treaties.js';
import type {
  BattleResult,
  GroundBattleResult,
  Ship,
  Planet,
  Player,
  Star as StarType,
} from '@mooo/shared';
import type { SharedConfig } from './types.js';

function mergeOrphanBattles(
  allBattles: (BattleResult | GroundBattleResult)[],
  orphanBattles: BattleResult[]
): void {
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
}

function isMeaningfulBattle(b: BattleResult | GroundBattleResult): boolean {
  if ('battleType' in b && b.battleType === 'ground') return true;
  const sb = b as BattleResult;
  return (
    sb.rounds.length > 0 ||
    (sb.surrenderedShips != null && sb.surrenderedShips.length > 0) ||
    (sb.destroyedUnarmedShips != null && sb.destroyedUnarmedShips.length > 0) ||
    sb.attackerSurvivors.length > 0 ||
    sb.defenderSurvivors.length > 0
  );
}

function detectObserver(
  battle: BattleResult | GroundBattleResult,
  currentPlayer: number,
  players: Player[],
  allPlanets: Planet[],
  shipsAfterMovement: Ship[],
  sharedConfig: SharedConfig
): { observed: boolean; partialObservation: boolean } | null {
  let targetStar: { id: number; x: number; y: number } | null = null;
  if ('battleType' in battle && battle.battleType === 'ground') {
    const planet = allPlanets.find((p) => p.id === battle.planetId);
    const star = planet ? sharedConfig.starsById.get(planet.star_id) : undefined;
    if (star) targetStar = { id: star.id, x: star.x, y: star.y };
  } else if ((battle as BattleResult).star_id != null) {
    const star = sharedConfig.starsById.get((battle as BattleResult).star_id!);
    if (star) targetStar = { id: star.id, x: star.x, y: star.y };
  }
  if (!targetStar) return null;

  const observerPlayer = players.find((p) => p.id === currentPlayer);
  if (!observerPlayer) return null;
  const visibility = canDetectStar(
    currentPlayer,
    targetStar as StarType,
    allPlanets.filter((p) => p.owner_id === currentPlayer),
    shipsAfterMovement.filter((s) => s.owner_id === currentPlayer),
    sharedConfig.stars,
    allPlanets,
    observerPlayer.detection_range,
    observerPlayer.ship_detection_range
  );
  if (visibility === 'none') return null;
  return { observed: true, partialObservation: visibility === 'spotted' };
}

async function persistBattleForPlayers(
  battle: BattleResult | GroundBattleResult,
  currentPlayer: number,
  turnNumber: number,
  players: Player[],
  allPlanets: Planet[],
  shipsAfterMovement: Ship[],
  sharedConfig: SharedConfig
): Promise<(BattleResult | GroundBattleResult)[]> {
  const jsonStr = JSON.stringify;
  const results: (BattleResult | GroundBattleResult)[] = [];

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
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
      results.push({ ...battle, dbRowId: rowId } as BattleResult | GroundBattleResult);
    }

    if (battle.attackerOwnerId !== currentPlayer && battle.defenderOwnerId !== currentPlayer) {
      const observation = detectObserver(
        battle,
        currentPlayer,
        players,
        allPlanets,
        shipsAfterMovement,
        sharedConfig
      );
      if (observation) {
        const observedBattle = { ...battle, ...observation };
        const obsId = await BattleResultsRepo.insert(
          turnNumber,
          currentPlayer,
          jsonStr(observedBattle)
        );
        results.push({ ...observedBattle, dbRowId: obsId } as BattleResult | GroundBattleResult);
      }
    }
  });

  return results;
}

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
  const treatyMap = await loadTreatyMap();
  const playersById = new Map(players.map((p) => [p.id, p]));
  const allBattles: (BattleResult | GroundBattleResult)[] = [];

  const spaceBattles = await withTransaction(pool as unknown as PoolWithTransactions, () =>
    resolveSpaceCombat(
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
    )
  );
  allBattles.push(...spaceBattles);

  const groundBattles = await withTransaction(pool as unknown as PoolWithTransactions, () =>
    resolveInvasion(
      allPlanets,
      players,
      playersById,
      sharedConfig.stars,
      sharedConfig.starsById,
      sharedConfig.allDesignsById,
      sharedConfig.componentConfigs,
      new Map([...playerTechData].map(([k, v]) => [k, v.techBonuses])),
      treatyMap
    )
  );
  allBattles.push(...groundBattles);

  await withTransaction(pool as unknown as PoolWithTransactions, () =>
    returnNonInvadingOrbitShips(
      allPlanets,
      sharedConfig.allDesignsById,
      sharedConfig.componentConfigs,
      { emptyTroopShipsOnly: true }
    )
  );

  const orphanBattles = await withTransaction(pool as unknown as PoolWithTransactions, () =>
    resolveOrphanCleanup(
      allPlanets,
      sharedConfig.stars,
      sharedConfig.allDesignsById,
      sharedConfig.componentConfigs,
      sharedConfig.hullConfigs,
      players,
      treatyMap
    )
  );
  mergeOrphanBattles(allBattles, orphanBattles);

  await withTransaction(pool as unknown as PoolWithTransactions, () =>
    returnNonInvadingOrbitShips(
      allPlanets,
      sharedConfig.allDesignsById,
      sharedConfig.componentConfigs
    )
  );

  const filteredBattles = allBattles.filter(isMeaningfulBattle);
  const battlesWithRowId: (BattleResult | GroundBattleResult)[] = [];
  const currentPlayerObj = players.find((p) => p.id === currentPlayer);
  const turnNumber = currentPlayerObj?.turn ?? 1;

  for (const battle of filteredBattles) {
    battlesWithRowId.push(
      ...(await persistBattleForPlayers(
        battle,
        currentPlayer,
        turnNumber,
        players,
        allPlanets,
        shipsAfterMovement,
        sharedConfig
      ))
    );
  }

  return { battlesWithRowId, allBattles };
}
