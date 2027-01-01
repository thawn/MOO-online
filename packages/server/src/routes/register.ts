import type { FastifyInstance } from 'fastify';
import { newGalaxyRoute } from './newGalaxy.js';
import { gameDataRoute } from './gameData.js';
import { userInputRoute } from './userInput.js';
import { nextTurnRoute } from './nextTurn.js';
import { buildShipRoute } from './buildShip.js';
import { moveShipRoute } from './moveShip.js';
import { createShipDesignRoute } from './createShipDesign.js';
import { colonizeRoute } from './colonize.js';
import { removeBuildQueueItemRoute } from './removeBuildQueueItem.js';
import { reorderBuildQueueRoute } from './reorderBuildQueue.js';
import { cancelShipTransitRoute } from './cancelShipTransit.js';
import { cancelDispatchedShipRoute } from './cancelDispatchedShip.js';
import { cancelOrbitRoute } from './cancelOrbit.js';
import { cancelSendsRoute } from './cancelSends.js';
import { landColonistsRoute } from './landColonists.js';
import { deleteShipDesignRoute } from './deleteShipDesign.js';
import { storeResearchRoute } from './storeResearch.js';
import { buildTradeGoodsRoute } from './buildTradeGoods.js';
import { allocateCreditsRoute } from './allocateCredits.js';
import { exportGameRoute } from './exportGame.js';
import { combineShipsRoute } from './combineShips.js';
import { disbandFleetRoute } from './disbandFleet.js';
import { removeFromFleetRoute } from './removeFromFleet.js';
import { fleetRenameRoute } from './fleetRename.js';
import { assignToFleetRoute } from './assignToFleet.js';
import { interceptRoute } from './intercept.js';
import { clearBattlesRoute } from './clearBattles.js';
import { toggleBlockadeRoute } from './toggleBlockade.js';
import { toggleDefendOnlyRoute } from './toggleStandDown.js';
import { setAttackTargetsRoute } from './setAttackTargets.js';
import { landTroopsRoute } from './landTroops.js';
import { transferTroopsRoute } from './transferTroops.js';
import { mergeFleetsRoute } from './mergeFleets.js';
import { scrapShipRoute } from './scrapShip.js';
import { repeatQueueItemRoute } from './repeatQueueItem.js';
import { setDeploymentTargetRoute } from './setDeploymentTarget.js';
import { changeAllDeploymentTargetsRoute } from './changeAllDeploymentTargets.js';
import { tradeTechRoute } from './tradeTech.js';
import { offerTributeRoute } from './offerTribute.js';
import { breakTributeRoute } from './breakTribute.js';
import { offerTreatyRoute } from './offerTreaty.js';
import { sendGiftRoute } from './sendGift.js';
import { treatyNegotiationRoute } from './treatyNegotiation.js';
import { breakTreatyRoute } from './breakTreaty.js';
import { resolveTreatyOfferRoute } from './resolveTreatyOffer.js';
import { seedTestGalaxyRoute } from './seedTestGalaxy.js';
import { seedFastTestGalaxyRoute } from './seedFastTestGalaxy.js';
import { seedWarTestGalaxyRoute } from './seedWarTestGalaxy.js';

export interface RegisterRoutesOptions {
  /** Register scenario-seeding test routes (production server only). */
  includeSeedRoutes?: boolean;
  /** Register the `/api/health` endpoint. */
  includeHealth?: boolean;
}

export async function registerRoutes(
  app: FastifyInstance,
  options: RegisterRoutesOptions = {}
): Promise<void> {
  const routes = [
    newGalaxyRoute,
    gameDataRoute,
    userInputRoute,
    nextTurnRoute,
    buildShipRoute,
    moveShipRoute,
    createShipDesignRoute,
    colonizeRoute,
    removeBuildQueueItemRoute,
    reorderBuildQueueRoute,
    cancelShipTransitRoute,
    cancelDispatchedShipRoute,
    cancelOrbitRoute,
    cancelSendsRoute,
    landColonistsRoute,
    deleteShipDesignRoute,
    storeResearchRoute,
    buildTradeGoodsRoute,
    allocateCreditsRoute,
    exportGameRoute,
    combineShipsRoute,
    disbandFleetRoute,
    removeFromFleetRoute,
    fleetRenameRoute,
    assignToFleetRoute,
    interceptRoute,
    clearBattlesRoute,
    toggleBlockadeRoute,
    toggleDefendOnlyRoute,
    setAttackTargetsRoute,
    landTroopsRoute,
    transferTroopsRoute,
    mergeFleetsRoute,
    scrapShipRoute,
    repeatQueueItemRoute,
    setDeploymentTargetRoute,
    changeAllDeploymentTargetsRoute,
    tradeTechRoute,
    offerTributeRoute,
    breakTributeRoute,
    offerTreatyRoute,
    sendGiftRoute,
    treatyNegotiationRoute,
    breakTreatyRoute,
    resolveTreatyOfferRoute,
  ];

  if (options.includeSeedRoutes) {
    routes.push(seedTestGalaxyRoute, seedFastTestGalaxyRoute, seedWarTestGalaxyRoute);
  }

  for (const route of routes) {
    await app.register(route);
  }

  if (options.includeHealth) {
    app.get('/api/health', async () => ({ status: 'ok' }));
  }
}
