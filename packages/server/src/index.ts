import Fastify from 'fastify';
import cors from '@fastify/cors';
import staticPlugin from '@fastify/static';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { newGalaxyRoute } from './routes/newGalaxy.js';
import { gameDataRoute } from './routes/gameData.js';
import { userInputRoute } from './routes/userInput.js';
import { nextTurnRoute } from './routes/nextTurn.js';
import { buildShipRoute } from './routes/buildShip.js';
import { moveShipRoute } from './routes/moveShip.js';
import { createShipDesignRoute } from './routes/createShipDesign.js';
import { colonizeRoute } from './routes/colonize.js';
import { removeBuildQueueItemRoute } from './routes/removeBuildQueueItem.js';
import { reorderBuildQueueRoute } from './routes/reorderBuildQueue.js';
import { cancelShipTransitRoute } from './routes/cancelShipTransit.js';
import { cancelDispatchedShipRoute } from './routes/cancelDispatchedShip.js';
import { cancelOrbitRoute } from './routes/cancelOrbit.js';
import { cancelSendsRoute } from './routes/cancelSends.js';
import { landColonistsRoute } from './routes/landColonists.js';
import { deleteShipDesignRoute } from './routes/deleteShipDesign.js';
import { storeResearchRoute } from './routes/storeResearch.js';
import { seedTestGalaxyRoute } from './routes/seedTestGalaxy.js';
import { seedFastTestGalaxyRoute } from './routes/seedFastTestGalaxy.js';
import { seedWarTestGalaxyRoute } from './routes/seedWarTestGalaxy.js';
import { buildTradeGoodsRoute } from './routes/buildTradeGoods.js';
import { allocateCreditsRoute } from './routes/allocateCredits.js';
import { exportGameRoute } from './routes/exportGame.js';
import { combineShipsRoute } from './routes/combineShips.js';
import { disbandFleetRoute } from './routes/disbandFleet.js';
import { removeFromFleetRoute } from './routes/removeFromFleet.js';
import { fleetRenameRoute } from './routes/fleetRename.js';
import { assignToFleetRoute } from './routes/assignToFleet.js';
import { interceptRoute } from './routes/intercept.js';
import { clearBattlesRoute } from './routes/clearBattles.js';
import { toggleBlockadeRoute } from './routes/toggleBlockade.js';
import { toggleDefendOnlyRoute } from './routes/toggleStandDown.js';
import { setAttackTargetsRoute } from './routes/setAttackTargets.js';
import { landTroopsRoute } from './routes/landTroops.js';
import { transferTroopsRoute } from './routes/transferTroops.js';
import { mergeFleetsRoute } from './routes/mergeFleets.js';
import { scrapShipRoute } from './routes/scrapShip.js';
import { repeatQueueItemRoute } from './routes/repeatQueueItem.js';
import { setDeploymentTargetRoute } from './routes/setDeploymentTarget.js';
import { changeAllDeploymentTargetsRoute } from './routes/changeAllDeploymentTargets.js';
import { tradeTechRoute } from './routes/tradeTech.js';
import { offerTributeRoute } from './routes/offerTribute.js';
import { breakTributeRoute } from './routes/breakTribute.js';
import { offerTreatyRoute } from './routes/offerTreaty.js';
import { sendGiftRoute } from './routes/sendGift.js';
import { treatyNegotiationRoute } from './routes/treatyNegotiation.js';
import { breakTreatyRoute } from './routes/breakTreaty.js';
import { resolveTreatyOfferRoute } from './routes/resolveTreatyOffer.js';

import { pool } from './db/connection.js';
import { ensureSchema } from './db/resetDatabase.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Ensure database schema matches schema.sql — only resets when schema changes.
await ensureSchema(pool as import('./db/sqlitePool.js').SqlitePool);

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });

// Serve client static files from public/ (built into container)
// __dirname is packages/server/dist/ at runtime, so ../../.. = project root (/app)
// CLIENT_DIST_DIR allows e2e tests to serve the locally built client bundle.
const publicDir = process.env.CLIENT_DIST_DIR ?? path.join(__dirname, '..', '..', '..', 'public');
await app.register(staticPlugin, {
  root: publicDir,
  prefix: '/',
  decorateReply: false,
  setHeaders: (res, pathname) => {
    if (/\.(?:css|js|png|jpg|jpeg|gif|ico|svg|woff2?|webp|webm|mp4|ttf|otf|eot)$/.test(pathname)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    if (pathname.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
});

// Register routes
await app.register(newGalaxyRoute);
await app.register(gameDataRoute);
await app.register(userInputRoute);
await app.register(nextTurnRoute);
await app.register(buildShipRoute);
await app.register(moveShipRoute);
await app.register(createShipDesignRoute);
await app.register(colonizeRoute);
await app.register(removeBuildQueueItemRoute);
await app.register(reorderBuildQueueRoute);
await app.register(cancelShipTransitRoute);
await app.register(cancelDispatchedShipRoute);
await app.register(cancelOrbitRoute);
await app.register(cancelSendsRoute);
await app.register(landColonistsRoute);
await app.register(deleteShipDesignRoute);
await app.register(storeResearchRoute);
await app.register(buildTradeGoodsRoute);
await app.register(allocateCreditsRoute);
await app.register(seedTestGalaxyRoute);
await app.register(seedFastTestGalaxyRoute);
await app.register(seedWarTestGalaxyRoute);
await app.register(exportGameRoute);
await app.register(combineShipsRoute);
await app.register(disbandFleetRoute);
await app.register(removeFromFleetRoute);
await app.register(fleetRenameRoute);
await app.register(assignToFleetRoute);
await app.register(interceptRoute);
await app.register(clearBattlesRoute);
await app.register(toggleBlockadeRoute);
await app.register(toggleDefendOnlyRoute);
await app.register(setAttackTargetsRoute);
await app.register(landTroopsRoute);
await app.register(transferTroopsRoute);
await app.register(mergeFleetsRoute);
await app.register(scrapShipRoute);
await app.register(repeatQueueItemRoute);
await app.register(setDeploymentTargetRoute);
await app.register(changeAllDeploymentTargetsRoute);
await app.register(tradeTechRoute);
await app.register(offerTributeRoute);
await app.register(breakTributeRoute);
await app.register(offerTreatyRoute);
await app.register(sendGiftRoute);
await app.register(treatyNegotiationRoute);
await app.register(breakTreatyRoute);
await app.register(resolveTreatyOfferRoute);

// Health check
app.get('/api/health', async () => ({ status: 'ok' }));

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`Server listening on http://${config.host}:${config.port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
