/**
 * Shared test infrastructure for server integration tests.
 *
 * Provides:
 * - Repo re-exports (Stars, Planets, Players, Ships, ShipDesigns,
 *   ShipBuildQueue, Fleets, BattleResults, PlayerResearchAllocation)
 * - buildAllRoutes() — registers every route except health
 * - buildApp() — full app with all routes + health
 * - buildMinimalApp() — lightweight app with only core routes
 * - Seed variants: seedMinimalGame, seedSinglePlayer, seedCloseStars,
 *   seedFleetGame, seedCombatArenaDb
 */
import Fastify from 'fastify';

// ----------------------------------------------------------------
// Repo imports — needed locally for seed functions, then re-exported
// ----------------------------------------------------------------
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { pool } from '../db/connection.js';

export {
  StarsRepo,
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
  FleetsRepo,
  BattleResultsRepo,
  PlayerResearchAllocationRepo,
  applyAiAction,
};

// ----------------------------------------------------------------
// Route imports — all routes used by any integration test
// ----------------------------------------------------------------
import { newGalaxyRoute } from '../routes/newGalaxy.js';
import { gameDataRoute } from '../routes/gameData.js';
import { userInputRoute } from '../routes/userInput.js';
import { nextTurnRoute } from '../routes/nextTurn.js';
import { buildShipRoute } from '../routes/buildShip.js';
import { moveShipRoute } from '../routes/moveShip.js';
import { createShipDesignRoute } from '../routes/createShipDesign.js';
import { colonizeRoute } from '../routes/colonize.js';
import { removeBuildQueueItemRoute } from '../routes/removeBuildQueueItem.js';
import { reorderBuildQueueRoute } from '../routes/reorderBuildQueue.js';
import { cancelShipTransitRoute } from '../routes/cancelShipTransit.js';
import { cancelDispatchedShipRoute } from '../routes/cancelDispatchedShip.js';
import { cancelOrbitRoute } from '../routes/cancelOrbit.js';
import { cancelSendsRoute } from '../routes/cancelSends.js';
import { landColonistsRoute } from '../routes/landColonists.js';
import { toggleBlockadeRoute } from '../routes/toggleBlockade.js';
import { toggleDefendOnlyRoute } from '../routes/toggleStandDown.js';
import { setAttackTargetsRoute } from '../routes/setAttackTargets.js';
import { combineShipsRoute } from '../routes/combineShips.js';
import { assignToFleetRoute } from '../routes/assignToFleet.js';
import { disbandFleetRoute } from '../routes/disbandFleet.js';
import { removeFromFleetRoute } from '../routes/removeFromFleet.js';
import { fleetRenameRoute } from '../routes/fleetRename.js';
import { mergeFleetsRoute } from '../routes/mergeFleets.js';
import { clearBattlesRoute } from '../routes/clearBattles.js';
import { storeResearchRoute } from '../routes/storeResearch.js';
import { landTroopsRoute } from '../routes/landTroops.js';
import { transferTroopsRoute } from '../routes/transferTroops.js';
import { buildTradeGoodsRoute } from '../routes/buildTradeGoods.js';
import { allocateCreditsRoute } from '../routes/allocateCredits.js';
import { scrapShipRoute } from '../routes/scrapShip.js';
import { interceptRoute } from '../routes/intercept.js';
import { exportGameRoute } from '../routes/exportGame.js';
import { repeatQueueItemRoute } from '../routes/repeatQueueItem.js';
import { deleteShipDesignRoute } from '../routes/deleteShipDesign.js';
import { setDeploymentTargetRoute } from '../routes/setDeploymentTarget.js';
import { changeAllDeploymentTargetsRoute } from '../routes/changeAllDeploymentTargets.js';
import { tradeTechRoute } from '../routes/tradeTech.js';
import { offerTributeRoute } from '../routes/offerTribute.js';
import { breakTributeRoute } from '../routes/breakTribute.js';
import { offerTreatyRoute } from '../routes/offerTreaty.js';
import { sendGiftRoute } from '../routes/sendGift.js';
import { treatyNegotiationRoute } from '../routes/treatyNegotiation.js';
import { breakTreatyRoute } from '../routes/breakTreaty.js';
import { resolveTreatyOfferRoute } from '../routes/resolveTreatyOffer.js';
import { applyAiAction } from '../ai/applier.js';

// ----------------------------------------------------------------
// buildApp — registers ALL routes + health endpoint
//
// Tests that need only a subset should still be safe — unused routes
// don't interfere. Tests can also call buildMinimalApp() for fewer routes.
// ----------------------------------------------------------------
export async function buildApp() {
  const app = Fastify({ logger: false });
  await buildAllRoutes(app);
  return app;
}

async function buildAllRoutes(app: ReturnType<typeof Fastify>) {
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
  await app.register(toggleBlockadeRoute);
  await app.register(toggleDefendOnlyRoute);
  await app.register(setAttackTargetsRoute);
  await app.register(combineShipsRoute);
  await app.register(assignToFleetRoute);
  await app.register(disbandFleetRoute);
  await app.register(removeFromFleetRoute);
  await app.register(fleetRenameRoute);
  await app.register(mergeFleetsRoute);
  await app.register(clearBattlesRoute);
  await app.register(storeResearchRoute);
  await app.register(landTroopsRoute);
  await app.register(transferTroopsRoute);
  await app.register(buildTradeGoodsRoute);
  await app.register(allocateCreditsRoute);
  await app.register(scrapShipRoute);
  await app.register(interceptRoute);
  await app.register(exportGameRoute);
  await app.register(repeatQueueItemRoute);
  await app.register(deleteShipDesignRoute);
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
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
}

// ----------------------------------------------------------------
// buildMinimalApp — core routes only (gameData + userInput + nextTurn)
// ----------------------------------------------------------------
export async function buildMinimalApp() {
  const app = Fastify({ logger: false });
  await app.register(newGalaxyRoute);
  await app.register(gameDataRoute);
  await app.register(userInputRoute);
  await app.register(nextTurnRoute);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
  return app;
}

// ----------------------------------------------------------------
// Seed variants
// ----------------------------------------------------------------

/** 2 players with ship designs, 2 far-apart stars, 1 owned planet each. */
export async function seedMinimalGame() {
  await PlayersRepo.createPlayers(2);
  await pool.execute('UPDATE players SET diplomacy_enabled = 1');
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  const [star1] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  const [star2] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Alpha Centauri',
      x: 0.9,
      y: 0.9,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'New Eden',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 50,
      troops: 0,
    },
  ]);
  return { star1, star2 };
}

/** 1 player, no ship designs, 1 star at (0.5, 0.5), 1 owned planet. */
export async function seedSinglePlayer() {
  await PlayersRepo.createPlayers(1);
  const [star] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.5,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  await PlanetsRepo.insertMany([
    {
      star_id: star.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 20,
      troops: 0,
    },
  ]);
  return { star };
}

/** 2 players with ship designs, 2 close stars (&lt;0.1 apart), unowned planet for colonization. */
export async function seedCloseStars() {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  const [star1] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  const [star2] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Alpha',
      x: 0.15,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'Mars',
      environment: 'desert',
      size: 'small',
      special: 'none',
      max_pop: 5.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
  ]);
  return { star1, star2 };
}

/** 2 players with ship designs, 1 star, 1 owned planet (for P1 fleet tests). */
export async function seedFleetGame() {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  const [star1] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
  ]);
  return { star1 };
}

/** numPlayers with `numPlayers + 2` planets all at one star (combat arena). */
export async function seedCombatArenaDb(numPlayers: number) {
  await PlayersRepo.createPlayers(numPlayers);
  const [star] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Combat Arena',
      x: 0.5,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  const totalPlanets = numPlayers + 2;
  const planetsToInsert: Array<{
    star_id: number;
    name: string;
    environment: string;
    size: string;
    special: string;
    max_pop: number;
    owner_id: number | null;
    population: number;
    industry: number;
    troops: number;
  }> = [];
  const labels = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];
  for (let i = 0; i < totalPlanets; i++) {
    planetsToInsert.push({
      star_id: star.id,
      name: `Arena ${labels[i]}`,
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: i < numPlayers ? i + 1 : null,
      population: i < numPlayers ? 2 : 0,
      industry: i < numPlayers ? 20 : 0,
      troops: 0,
    });
  }
  await PlanetsRepo.insertMany(planetsToInsert);
  return star;
}

/** 1 player with research allocation row (no stars/planets — research tests only). */
export async function seedPlayerForResearch() {
  await PlayersRepo.createPlayers(1);
  await PlayerResearchAllocationRepo.ensureExists(1);
  // Seed level-1 techs as researched so level-2 can be tested as available
  const { TechRepo } = await import('../db/repositories/TechRepo.js');
  const { PlayerTechsRepo } = await import('../db/repositories/PlayerTechsRepo.js');
  const techs = await TechRepo.getAll();
  for (const t of techs) {
    if (t.level === 1) {
      await PlayerTechsRepo.addTech(1, t.id);
    }
  }
}

/** 3 players with designs, 3 stars, owned planets for each, 2 enemy ships at star1 (triggers combat on next_turn). */
export async function seedCombatScenario() {
  await PlayersRepo.createPlayers(3);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(3);

  const [star1, star2, star3] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Alpha Centauri',
      x: 0.9,
      y: 0.9,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Vega',
      x: 0.5,
      y: 0.9,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);

  await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'New Eden',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star3.id,
      name: 'Vega II',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 3,
      population: 2,
      industry: 50,
      troops: 0,
    },
  ]);

  const design1 = await ShipDesignsRepo.create('P1 Fighter', 'tiny', ['weapon_laser'], 1);
  const design2 = await ShipDesignsRepo.create('P2 Fighter', 'tiny', ['weapon_laser'], 2);

  await ShipsRepo.insert({
    name: 'P1 Ship',
    owner_id: 1,
    design_id: design1.id,
    location_type: 'star',
    location_id: star1.id,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });
  await ShipsRepo.insert({
    name: 'P2 Ship',
    owner_id: 2,
    design_id: design2.id,
    location_type: 'star',
    location_id: star1.id,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });

  return { star1, star2, star3 };
}

/** 3 players with designs, P2 and P3 ships at same star (near P1's star for detection).
 *  When P1 does next_turn, an AI-vs-AI battle occurs at star2 — within P1 detection range. */
export async function seedAiVsAiBattle() {
  await PlayersRepo.createPlayers(3);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(3);

  // star1: P1's homeworld (P1's detection range covers star2)
  // star2: P2 and P3 ships meet here — within 0.05 detection range of star1
  const [star1, star2, star3] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Alpha Centauri',
      x: 0.13,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // d=0.03 from star1, within detection
    {
      type: 'yellow',
      name: 'Vega',
      x: 0.9,
      y: 0.9,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);

  await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'New Eden',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: star3.id,
      name: 'Vega II',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 3,
      population: 2,
      industry: 50,
      troops: 0,
    },
  ]);

  const design2 = await ShipDesignsRepo.create('P2 Fighter', 'tiny', ['weapon_laser'], 2);
  const design3 = await ShipDesignsRepo.create('P3 Fighter', 'tiny', ['weapon_laser'], 3);

  // Both ships at star2 so they fight immediately when next_turn runs
  await ShipsRepo.insert({
    name: 'P2 Ship',
    owner_id: 2,
    design_id: design2.id,
    location_type: 'star',
    location_id: star2.id,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });
  await ShipsRepo.insert({
    name: 'P3 Ship',
    owner_id: 3,
    design_id: design3.id,
    location_type: 'star',
    location_id: star2.id,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });

  return { star1, star2, star3 };
}
/** Advance a turn, auto-resolving any paused AI treaty offers (decline non-war, acknowledge war). */
export async function advanceTurnThroughOffers(
  app: {
    inject: (opts: { method: string; url: string; payload?: unknown }) => Promise<{ json(): any }>;
  },
  currentPlayer: number,
  action: 'decline' | 'accept' = 'decline'
) {
  let res = await app.inject({
    method: 'POST',
    url: '/api/next_turn',
    payload: { currentPlayer },
  });
  let body = res.json();
  while (body.pendingTreatyOffers?.length > 0) {
    const offer = body.pendingTreatyOffers[0];
    res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: {
        currentPlayer,
        offerId: offer.id,
        action: offer.informational ? 'acknowledge' : action,
      },
    });
    body = res.json();
  }
  return body;
}
