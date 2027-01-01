import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import {
  createCompletedShip,
  type PlanetContribution,
  type ResourceRule,
} from './shipProductionResources.js';
import { ShipBuildQueueRepo } from '../../db/repositories/ShipBuildQueueRepo.js';
import { PlayersRepo } from '../../db/repositories/PlayersRepo.js';
import {
  computePlanetShipOutput,
  computeQueueItemProgress,
  calculateTroopCap,
  computeShipCost,
  designColonyShipPopDeduction,
  designTroopShipTroopDeduction,
  designHasFTL,
  computeShipAttack,
  computeTradeGoodsPP,
  advanceBuildQueue,
  applyShipRepairs,
  COLONY_PRODUCTION_MIN_POP,
  parseAttackTargets,
  serializeAttackTargets,
  effectivePlayerStat,
} from '@mooo/shared';
import type { ShipBuildQueueItem, Player, ShipDesign } from '@mooo/shared';
import type { SharedConfig, PlayerTechData } from './types.js';
import { loadStarPresence } from '../starPresence.js';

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
      const planetContributions: PlanetContribution[] = [];
      let totalShipOutput = 0;
      for (const planet of starPlanets) {
        const contribution = computePlanetShipOutput(
          planet,
          player,
          sharedConfig.planetSpecials,
          techBonusesProd
        );
        totalShipOutput += contribution;
        planetContributions.push({
          id: planet.id,
          population: planet.population ?? 0,
          troops: planet.troops ?? 0,
          contribution,
        });
      }

      const queue = await ShipBuildQueueRepo.getByStar(starId, player.id);
      const shipQueueItems = queue.filter((item) => !item.is_trade_goods && !item.is_repeat);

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
        await PlayersRepo.adjustCredits(player.id, tgResult.creditsGenerated);
      }

      if (shipQueueItems.length === 0) continue;

      const shipQueueAfterCredits = queue.filter((item) => !item.is_trade_goods);

      const boughtPointsByItem = new Map<number, number>();
      const enriched = shipQueueAfterCredits.map((item) => {
        const design = item.design ?? sharedConfig.allDesignsById.get(item.design_id);
        if (!design) return item;
        const progress = computeQueueItemProgress(
          item,
          design,
          sharedConfig.hullConfigs,
          sharedConfig.componentConfigs
        );
        boughtPointsByItem.set(item.id, progress.appliedCreditsPp);
        return {
          ...item,
          design,
          production_points_invested: item.production_points_invested + progress.appliedCreditsPp,
          total_cost: progress.totalPp,
        };
      });

      const effectiveColonyMult = effectivePlayerStat(player, 'colony_multiplier', techBonusesProd);
      const resourceRules: ResourceRule[] = [
        {
          resource: 'population',
          reserve: COLONY_PRODUCTION_MIN_POP,
          required: (design) =>
            designColonyShipPopDeduction(
              design,
              sharedConfig.componentConfigs,
              effectiveColonyMult
            ),
        },
        {
          resource: 'troops',
          reserve: 0,
          required: (design) =>
            designTroopShipTroopDeduction(design, sharedConfig.componentConfigs),
        },
      ];
      const availableByRule = resourceRules.map((rule) =>
        planetContributions.reduce(
          (sum, p) => sum + Math.max(0, p[rule.resource] - rule.reserve),
          0
        )
      );

      const result = advanceBuildQueue(
        enriched,
        remainingPoints,
        sharedConfig.hullConfigs,
        sharedConfig.componentConfigs,
        (item) => {
          const design = item.design!;
          const neededByRule = resourceRules.map((rule) => rule.required(design));
          for (let i = 0; i < resourceRules.length; i++) {
            if (neededByRule[i] > 0 && availableByRule[i] < neededByRule[i]) {
              return false;
            }
          }
          for (let i = 0; i < resourceRules.length; i++) {
            availableByRule[i] -= neededByRule[i];
          }
          return true;
        }
      );

      const realUpdated = result.updated.filter((u) => u.id > 0);
      const syntheticSpawns = result.updated.filter((u) => u.id < 0);

      for (const updated of realUpdated) {
        await ShipBuildQueueRepo.updateInvested(
          updated.id,
          Math.max(
            0,
            updated.production_points_invested - (boughtPointsByItem.get(updated.id) ?? 0)
          )
        );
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

      const originStar = sharedConfig.starsById.get(starId);
      const dispatchTarget = originStar?.deployment_target_star_id ?? null;
      const shouldDispatch = dispatchTarget != null && dispatchTarget !== starId;
      const deploymentOrder = parseAttackTargets(originStar?.deployment_attack_targets);
      const presence = shouldDispatch
        ? await loadStarPresence(player.id, dispatchTarget)
        : { presentOwners: [], protectedOwners: [] };
      const protectedSet = new Set(presence.protectedOwners);
      const effectiveDeploymentOrder = deploymentOrder ?? [];
      const orderTargetsProtected = effectiveDeploymentOrder.some((id) => protectedSet.has(id));
      const canDispatch = (design: ShipDesign) => {
        if (!shouldDispatch || !designHasFTL(design)) return false;
        const armed = computeShipAttack(design.components, sharedConfig.componentConfigs) > 0;
        if (!armed) return true;
        return !orderTargetsProtected;
      };
      const dispatchAttackTargets = serializeAttackTargets(effectiveDeploymentOrder);

      // Create ships for completed queue items
      for (const item of completedQueueItems) {
        await ShipBuildQueueRepo.deleteById(item.id);
        const design = item.design ?? sharedConfig.allDesignsById.get(item.design_id);
        if (design) {
          const cost = computeShipCost(
            design.hull_size,
            design.components,
            sharedConfig.hullConfigs,
            sharedConfig.componentConfigs
          );
          const boughtPoints = boughtPointsByItem.get(item.id) ?? 0;
          await createCompletedShip(
            design,
            player,
            starForShip,
            sharedConfig.componentConfigs,
            sharedConfig.hullConfigs,
            resourceRules,
            canDispatch(design) ? dispatchTarget : null,
            canDispatch(design) ? dispatchAttackTargets : null,
            planetContributions,
            cost > 0 ? boughtPoints / cost : 0
          );
        }
      }

      // Create ships for inline repeat completions
      for (const design of inlineCompletedDesigns) {
        await createCompletedShip(
          design,
          player,
          starForShip,
          sharedConfig.componentConfigs,
          sharedConfig.hullConfigs,
          resourceRules,
          canDispatch(design) ? dispatchTarget : null,
          canDispatch(design) ? dispatchAttackTargets : null,
          planetContributions,
          0
        );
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
