import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { ShipBuildQueueRepo } from '../../db/repositories/ShipBuildQueueRepo.js';
import { pool } from '../../db/connection.js';
import {
  calculatePlanetStats,
  calculateTroopCap,
  computeShipHP,
  computeShipCost,
  designColonyShipPopDeduction,
  designTroopShipTroopDeduction,
  designHasFTL,
  computeShipAttack,
  computeTradeGoodsPP,
  advanceBuildQueue,
  applyShipRepairs,
  SHIP_UPKEEP_CONFIG,
} from '@mooo/shared';
import type {
  ShipBuildQueueItem,
  Player,
  ShipDesign,
  ShipComponent,
  ShipHullSize,
} from '@mooo/shared';
import type { SharedConfig, PlayerTechData } from './types.js';
import { protectedOwnersAtStar } from '../treatyEnforcement.js';

/** Returns designs from `completed` that are inline repeat completions —
 * i.e., their count in `completed` exceeds their count in `completedQueueItems`. */
function computeInlineCompletedDesigns(
  completed: Array<{ design: ShipDesign; position: number }>,
  completedQueueItems: ShipBuildQueueItem[]
): ShipDesign[] {
  const queueDesignCount = new Map<number, number>();
  for (const item of completedQueueItems) {
    queueDesignCount.set(item.design_id, (queueDesignCount.get(item.design_id) ?? 0) + 1);
  }
  const resultDesignCount = new Map<number, number>();
  for (const c of completed) {
    resultDesignCount.set(c.design.id, (resultDesignCount.get(c.design.id) ?? 0) + 1);
  }
  const inline: ShipDesign[] = [];
  for (const [designId, totalCount] of resultDesignCount) {
    const queueCount = queueDesignCount.get(designId) ?? 0;
    const count = totalCount - queueCount;
    if (count > 0) {
      const design = completed.find((c) => c.design.id === designId)!.design;
      for (let k = 0; k < count; k++) inline.push(design);
    }
  }
  return inline;
}

/** Create a ship for a completed design, deduct population/troops proportionally. */
async function createCompletedShip(
  design: ShipDesign,
  player: Player,
  star: { id: number },
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  techBonuses: Record<string, number>,
  effectiveColonyMult: number,
  planetContributions: Array<{
    id: number;
    population: number;
    troops: number;
    contribution: number;
  }>,
  onTroopsDeducted: (amount: number) => void
): Promise<void> {
  const hp = computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs);
  await ShipsRepo.insert({
    name: design.name,
    owner_id: player.id,
    design_id: design.id,
    location_type: 'star',
    location_id: star.id,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp,
    max_hp: hp,
    is_retreating: false,
    dispatched_this_turn: 0,
    is_blockading: false,
    fleet_id: null,
  });

  const popToDeduct = designColonyShipPopDeduction(design, componentConfigs, effectiveColonyMult);
  if (popToDeduct > 0) {
    let remPop = popToDeduct;
    while (remPop > 0 && planetContributions.some((p) => p.population > 0)) {
      const activeTotal = planetContributions.reduce(
        (s, p) => s + (p.population > 0 ? p.contribution : 0),
        0
      );
      if (activeTotal <= 0) break;
      let didDeduct = false;
      for (const pc of planetContributions) {
        if (pc.population <= 0 || remPop <= 0) continue;
        const share = (pc.contribution / activeTotal) * remPop;
        const deducted = Math.min(share, pc.population);
        if (deducted < Number.EPSILON) continue;
        pc.population = Math.max(0, pc.population - deducted);
        remPop = Math.max(0, remPop - deducted);
        await PlanetsRepo.updateColumn(pc.id, 'population', pc.population);
        didDeduct = true;
      }
      if (!didDeduct) break;
    }
  }

  const troopsToDeduct = designTroopShipTroopDeduction(design, componentConfigs);
  if (troopsToDeduct > 0) {
    let remT = troopsToDeduct;
    while (remT > 0 && planetContributions.some((p) => p.troops > 0)) {
      const activeTotal = planetContributions.reduce((s, p) => s + Math.max(0, p.troops), 0);
      if (activeTotal <= 0) break;
      let didDeduct = false;
      for (const pc of planetContributions) {
        if (pc.troops <= 0 || remT <= 0) continue;
        const share = (Math.max(0, pc.troops) / activeTotal) * remT;
        const deducted = Math.min(share, pc.troops);
        if (deducted < Number.EPSILON) continue;
        pc.troops = Math.max(0, pc.troops - deducted);
        remT = Math.max(0, remT - deducted);
        await PlanetsRepo.updateColumn(pc.id, 'troops', pc.troops);
        didDeduct = true;
      }
      if (!didDeduct) break;
    }
    if (remT <= 0) {
      onTroopsDeducted(troopsToDeduct);
    }
  }
}

/**
 * Process ship build queues for all players: repairs, trade goods, queue advancement,
 * ship creation, population/troop deduction, deployment, repeat items.
 */
export async function processShipProduction(
  players: Player[],
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>,
  playerPpConsumedForCredits: Map<number, Map<number, number>>
): Promise<void> {
  for (const player of players) {
    const techBonusesProd = playerTechData.get(player.id)!.techBonuses;

    const planets = await PlanetsRepo.getByOwner(player.id);
    const planetsByStar = new Map<number, typeof planets>();
    for (const planet of planets) {
      const group = planetsByStar.get(planet.star_id) ?? [];
      group.push(planet);
      planetsByStar.set(planet.star_id, group);
    }

    for (const [starId, starPlanets] of planetsByStar) {
      // Compute per-planet ship resource contribution
      const planetContributions: Array<{
        id: number;
        population: number;
        troops: number;
        contribution: number;
      }> = [];
      let totalShipOutput = 0;
      for (const planet of starPlanets) {
        const stats = calculatePlanetStats(
          planet,
          player,
          sharedConfig.planetSpecials,
          techBonusesProd
        );
        const contribution = ((planet.shipResources ?? 0) / 100) * stats.current_gdp;
        totalShipOutput += contribution;
        planetContributions.push({
          id: planet.id,
          population: planet.population ?? 0,
          troops: planet.troops ?? 0,
          contribution,
        });
      }

      // Convert credits_allocated to PP — ALWAYS run, regardless of ship PP
      const queue = await ShipBuildQueueRepo.getByStar(starId, player.id);
      const shipQueueItems = queue.filter((item) => !item.is_trade_goods && !item.is_repeat);
      for (const item of shipQueueItems) {
        if (item.credits_allocated > 0) {
          const ppFromCredits = item.credits_allocated * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
          await ShipBuildQueueRepo.updateInvested(
            item.id,
            item.production_points_invested + ppFromCredits
          );
          await ShipBuildQueueRepo.updateCreditsAllocated(item.id, 0);
        }
      }

      if (totalShipOutput <= 0 && shipQueueItems.length === 0) continue;

      // Deduct PP consumed via emergency funding
      const autoPpConsumed = playerPpConsumedForCredits.get(player.id)?.get(starId) ?? 0;
      let remainingPoints = Math.max(0, totalShipOutput - autoPpConsumed);

      if (totalShipOutput > 0) {
        const ownedPlanetIds = new Set(starPlanets.map((p) => p.id));
        const playerShips = await ShipsRepo.getByOwner(player.id);
        const damagedShips = playerShips
          .filter(
            (s) =>
              s.hp < s.max_hp &&
              s.design_id &&
              s.location_type !== 'transit' &&
              ((s.location_type === 'star' && s.location_id === starId) ||
                (s.location_type === 'planet' && ownedPlanetIds.has(s.location_id)))
          )
          .map((s) => ({
            ...s,
            design: sharedConfig.allDesignsById.get(s.design_id) ?? undefined,
          }))
          .filter((s) => s.design);

        if (damagedShips.length > 0) {
          const repairResult = applyShipRepairs(
            damagedShips,
            remainingPoints,
            sharedConfig.hullConfigs,
            sharedConfig.componentConfigs
          );
          for (const repaired of repairResult.repaired) {
            await ShipsRepo.updateColumn(repaired.id, 'hp', repaired.hp);
          }
          remainingPoints = totalShipOutput - repairResult.pointsUsed;
        }
      }

      // Trade goods
      const tradeGoodsItems = queue.filter((item) => item.is_trade_goods);
      const tgResult = computeTradeGoodsPP(tradeGoodsItems.length, remainingPoints);
      if (tgResult.creditsGenerated > 0) {
        for (let i = 0; i < tradeGoodsItems.length; i++) {
          const tg = tradeGoodsItems[i];
          const ppConsumed = tgResult.ppPerItem[i] ?? 0;
          if (ppConsumed > 0) {
            await ShipBuildQueueRepo.updateInvested(
              tg.id,
              tg.production_points_invested + ppConsumed
            );
          }
        }
        remainingPoints -= tgResult.totalPpConsumed;
        await pool.execute('UPDATE players SET credits = credits + ? WHERE id = ?', [
          tgResult.creditsGenerated,
          player.id,
        ]);
      }

      if (shipQueueItems.length === 0) continue;

      // Re-fetch queue after credits have been applied
      const queueAfterCredits = await ShipBuildQueueRepo.getByStar(starId, player.id);
      const shipQueueAfterCredits = queueAfterCredits.filter((item) => !item.is_trade_goods);

      const enriched = shipQueueAfterCredits.map((item) => {
        const design = item.design ?? sharedConfig.allDesignsById.get(item.design_id);
        if (!design) return item;
        return {
          ...item,
          design,
          total_cost:
            item.total_cost ??
            computeShipCost(
              design.hull_size,
              design.components,
              sharedConfig.hullConfigs,
              sharedConfig.componentConfigs
            ),
        };
      });

      let troopsAvailable = planetContributions.reduce((s, p) => s + p.troops, 0);

      const result = advanceBuildQueue(
        enriched,
        remainingPoints,
        sharedConfig.hullConfigs,
        sharedConfig.componentConfigs,
        (item) => {
          const design = item.design!;
          const troopsNeeded = designTroopShipTroopDeduction(design, sharedConfig.componentConfigs);
          if (troopsNeeded > 0 && troopsAvailable < troopsNeeded) {
            return false;
          }
          troopsAvailable -= troopsNeeded;
          return true;
        }
      );

      const realUpdated = result.updated.filter((u) => u.id > 0);
      const syntheticSpawns = result.updated.filter((u) => u.id < 0);

      for (const updated of realUpdated) {
        await ShipBuildQueueRepo.updateInvested(updated.id, updated.production_points_invested);
      }

      const updatedRealIds = new Set(realUpdated.map((u) => u.id));
      const completedQueueItems = shipQueueAfterCredits.filter(
        (item) => !updatedRealIds.has(item.id)
      );

      const inlineCompletedDesigns = computeInlineCompletedDesigns(
        result.completed,
        completedQueueItems
      );

      const starForShip = sharedConfig.stars.find((s) => s.id === starId) ?? sharedConfig.stars[0];
      const effectiveColonyMult =
        (player.colony_multiplier ?? 1) * (techBonusesProd['colony_multiplier'] ?? 1);

      const originStar = sharedConfig.starsById.get(starId);
      const dispatchTarget = originStar?.deployment_target_star_id ?? null;
      const shouldDispatch = dispatchTarget != null && dispatchTarget !== starId;
      const protectedTarget =
        shouldDispatch && (await protectedOwnersAtStar(player.id, dispatchTarget)).length > 0;
      const canDispatch = (design: ShipDesign) =>
        shouldDispatch &&
        designHasFTL(design) &&
        (!protectedTarget ||
          computeShipAttack(design.components, sharedConfig.componentConfigs) <= 0);

      // Create ships for completed queue items
      for (const item of completedQueueItems) {
        await ShipBuildQueueRepo.deleteById(item.id);
        const design = item.design ?? sharedConfig.allDesignsById.get(item.design_id);
        if (design) {
          const isDispatched = canDispatch(design);
          if (isDispatched) {
            const hp = computeShipHP(
              design.hull_size,
              design.components,
              sharedConfig.hullConfigs,
              sharedConfig.componentConfigs
            );
            await ShipsRepo.insert({
              name: design.name,
              owner_id: player.id,
              design_id: design.id,
              location_type: 'transit',
              location_id: starId,
              dest_star_id: dispatchTarget,
              transit_progress: 0,
              origin_x: null,
              origin_y: null,
              hp,
              max_hp: hp,
              is_retreating: false,
              dispatched_this_turn: 1,
              is_blockading: false,
              fleet_id: null,
            });
          } else {
            await createCompletedShip(
              design,
              player,
              starForShip,
              sharedConfig.componentConfigs,
              sharedConfig.hullConfigs,
              techBonusesProd,
              effectiveColonyMult,
              planetContributions,
              () => {}
            );
          }
        }
      }

      // Create ships for inline repeat completions
      for (const design of inlineCompletedDesigns) {
        if (canDispatch(design)) {
          const hp = computeShipHP(
            design.hull_size,
            design.components,
            sharedConfig.hullConfigs,
            sharedConfig.componentConfigs
          );
          await ShipsRepo.insert({
            name: design.name,
            owner_id: player.id,
            design_id: design.id,
            location_type: 'transit',
            location_id: starId,
            dest_star_id: dispatchTarget,
            transit_progress: 0,
            origin_x: null,
            origin_y: null,
            hp,
            max_hp: hp,
            is_retreating: false,
            dispatched_this_turn: 1,
            is_blockading: false,
            fleet_id: null,
          });
        } else {
          await createCompletedShip(
            design,
            player,
            starForShip,
            sharedConfig.componentConfigs,
            sharedConfig.hullConfigs,
            techBonusesProd,
            effectiveColonyMult,
            planetContributions,
            () => {}
          );
        }
      }

      // Persist synthetic spawns
      if (syntheticSpawns.length > 0) {
        const dbIds: number[] = [];
        for (const spawn of syntheticSpawns) {
          const inserted = await ShipBuildQueueRepo.enqueueRepeatSpawn(
            spawn.planet_id,
            spawn.design_id,
            spawn.position,
            spawn.production_points_invested
          );
          dbIds.push(inserted.id);
        }
        const fullOrderedIds: number[] = [];
        const allWithPositions = result.updated.map((u) => u);
        let dbIdx = 0;
        for (const item of allWithPositions) {
          if (item.id < 0) {
            fullOrderedIds.push(dbIds[dbIdx++]);
          } else {
            fullOrderedIds.push(item.id);
          }
        }
        await ShipBuildQueueRepo.setPositions(fullOrderedIds);
      }
    }

    // Cap troops after ship production
    const postProductionPlanets = await PlanetsRepo.getByOwner(player.id);
    const cappedPlanets = postProductionPlanets.map((p) => ({
      ...p,
      troops: Math.min(calculateTroopCap(p, player), p.troops ?? 0),
    }));
    await PlanetsRepo.updateMany(cappedPlanets);
  }
}
