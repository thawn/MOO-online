import type { PlanetWithStats, ShipBuildQueueItem, ShipDesign } from '@mooo/shared';
import {
  CREDIT_TO_PP_RATIO,
  computePpBreakdown,
  computeStarBuildQueueETA,
  computeStarShipOutputs,
} from '@mooo/shared';
import type { PpBreakdown } from '@mooo/shared';
import type { GameViewContext } from './gameContext.js';

export interface StarProductionView {
  starId: number;
  ownedStarPlanets: PlanetWithStats[];
  buildQueue: ShipBuildQueueItem[];
  tradeGoodsCount: number;
  starShipOutput: number;
  ppBreakdown: PpBreakdown;
  shipPp: number;
  systemCreditsPerTurn: number;
  starBuildQueueETA: number[];
  designsById: Map<number, ShipDesign>;
}

function designsByIdFor(ctx: GameViewContext): Map<number, ShipDesign> {
  const map = new Map(ctx.config.shipDesigns.map((design) => [design.id, design]));
  for (const ship of ctx.ownShips) {
    if (ship.design && !map.has(ship.design_id)) {
      map.set(ship.design_id, ship.design);
    }
  }
  return map;
}

export function selectStarProduction(
  ctx: GameViewContext,
  starId: number,
  emergencyFundingPp: number
): StarProductionView {
  const ownedStarPlanets = ctx.effectiveOwnedPlanets.filter(
    (planet) => planet.star_id === starId && planet.owner_id === ctx.playerId
  );
  const buildQueue = ctx.config.shipBuildQueues[String(starId)] ?? [];
  const tradeGoodsCount = buildQueue.filter((item) => item.is_trade_goods).length;
  const designsById = designsByIdFor(ctx);

  let starShipOutput = 0;
  if (ctx.player && ownedStarPlanets.length > 0) {
    const outputs = computeStarShipOutputs(
      new Map([[starId, ownedStarPlanets]]),
      ctx.player,
      ctx.techBonuses,
      ctx.config.planetSpecials
    );
    starShipOutput = outputs.find((output) => output.starId === starId)?.pp ?? 0;
  }

  const ppBreakdown = computePpBreakdown(starShipOutput, emergencyFundingPp, tradeGoodsCount);
  const systemCreditsPerTurn = Math.round(
    (ppBreakdown.emergencyFundingPp + ppBreakdown.tradeGoodsPp) * CREDIT_TO_PP_RATIO
  );
  const starBuildQueueETA = computeStarBuildQueueETA(
    buildQueue,
    ppBreakdown.shipPp,
    designsById,
    ctx.config.hullSizes,
    ctx.config.shipComponents
  );

  return {
    starId,
    ownedStarPlanets,
    buildQueue,
    tradeGoodsCount,
    starShipOutput,
    ppBreakdown,
    shipPp: ppBreakdown.shipPp,
    systemCreditsPerTurn,
    starBuildQueueETA,
    designsById,
  };
}
