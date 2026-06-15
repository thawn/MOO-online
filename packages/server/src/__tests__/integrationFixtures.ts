/**
 * Shared test infrastructure for server integration tests.
 *
 * Provides common repo imports, buildApp, and seedMinimalGame
 * used by ship, troop, and other integration test files.
 */
import Fastify from 'fastify';

// ----------------------------------------------------------------
// Repo imports
// ----------------------------------------------------------------
export { StarsRepo }             from '../db/repositories/StarsRepo.js';
export { PlanetsRepo }           from '../db/repositories/PlanetsRepo.js';
export { PlayersRepo }           from '../db/repositories/PlayersRepo.js';
export { ShipsRepo }             from '../db/repositories/ShipsRepo.js';
export { ShipDesignsRepo }       from '../db/repositories/ShipDesignsRepo.js';
export { ShipBuildQueueRepo }    from '../db/repositories/ShipBuildQueueRepo.js';

// ----------------------------------------------------------------
// Local route imports (not re-exported, used by buildApp)
// ----------------------------------------------------------------
import { newGalaxyRoute }         from '../routes/newGalaxy.js';
import { gameDataRoute }          from '../routes/gameData.js';
import { userInputRoute }         from '../routes/userInput.js';
import { nextTurnRoute }          from '../routes/nextTurn.js';
import { buildShipRoute }         from '../routes/buildShip.js';
import { moveShipRoute }          from '../routes/moveShip.js';
import { createShipDesignRoute }  from '../routes/createShipDesign.js';
import { colonizeRoute }          from '../routes/colonize.js';
import { removeBuildQueueItemRoute } from '../routes/removeBuildQueueItem.js';
import { reorderBuildQueueRoute }    from '../routes/reorderBuildQueue.js';
import { cancelShipTransitRoute }    from '../routes/cancelShipTransit.js';
import { cancelDispatchedShipRoute } from '../routes/cancelDispatchedShip.js';
import { landColonistsRoute }        from '../routes/landColonists.js';

// ----------------------------------------------------------------
// buildApp — registers all routes needed by integration tests
// ----------------------------------------------------------------
export async function buildApp() {
  const app = Fastify({ logger: false });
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
  await app.register(landColonistsRoute);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
  return app;
}

// ----------------------------------------------------------------
// seedMinimalGame — 2 players, 2 stars, 2 planets
// ----------------------------------------------------------------
export async function seedMinimalGame() {
  const { PlayersRepo, ShipDesignsRepo, StarsRepo, PlanetsRepo } = await import('./integrationFixtures.js');
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  const [star1] = await StarsRepo.insertMany([{ type: 'yellow', name: 'Sol', x: 0.1, y: 0.1 }]);
  const [star2] = await StarsRepo.insertMany([{ type: 'yellow', name: 'Alpha Centauri', x: 0.9, y: 0.9 }]);
  await PlanetsRepo.insertMany([
    { star_id: star1.id, name: 'Earth', environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 1, population: 2, industry: 50, troops: 0 },
    { star_id: star2.id, name: 'New Eden', environment: 'terran', size: 'medium', special: 'none', max_pop: 9.6, owner_id: 2, population: 2, industry: 50, troops: 0 },
  ]);
  return { star1, star2 };
}
