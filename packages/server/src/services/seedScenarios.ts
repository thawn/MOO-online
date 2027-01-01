import { pool } from '../db/connection.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { buildGameStateResponse } from './gameState.js';
import { resetRuntimeBeforeSeed, setStartingResearchLevels, spawnShip } from './galaxySetup.js';
import { grantTechsToPlayers } from './techEffects.js';
import { clearStaleStarAttackOrders } from './treatyAttackCancellation.js';
import { TECH_CATEGORIES } from '@mooo/shared';
import type { TechCategory } from '@mooo/shared';
import type { GameStateResponse } from '@mooo/shared';

/** Scenario construction moved out of E2E seed route handlers. */
export async function seedTestGalaxy(body: Record<string, unknown>): Promise<GameStateResponse> {
  await resetRuntimeBeforeSeed();
  if ('checkpoint' in pool) pool.checkpoint();

  // ── Players ─────────────────────────────────────────────────────
  await PlayersRepo.createPlayers(2);

  // E2E-only deterministic override: settle player credit balances up front.
  const playerCredits = body.player_credits;
  if (playerCredits && typeof playerCredits === 'object') {
    for (const [playerId, rawCredits] of Object.entries(playerCredits as Record<string, unknown>)) {
      const id = Number(playerId);
      const credits = Number(rawCredits);
      if (Number.isInteger(id) && id > 0 && Number.isFinite(credits)) {
        await pool.execute('UPDATE players SET credits = ? WHERE id = ?', [credits, id]);
      }
    }
  }

  // ── Optional: grant specific techs to players ────────────────────
  const eliminatePlayers = body.eliminate_players as number[] | undefined;

  const grantTechs = body.grant_techs as Record<string, string[]> | undefined;
  const baselineTechs: Record<string, string[]> = {
    '1': ['Diplomatic Protocols'],
    '2': ['Diplomatic Protocols'],
  };
  if (grantTechs && typeof grantTechs === 'object') {
    for (const [playerId, techNames] of Object.entries(grantTechs)) {
      baselineTechs[playerId] = [...new Set([...(baselineTechs[playerId] ?? []), ...techNames])];
    }
  }
  await grantTechsToPlayers(baselineTechs);

  // ── Stars ───────────────────────────────────────────────────────
  // Cluster near (0.1-x, 0.1-y) for range testing, far stars for general testing
  const starDefs: Array<{
    type: string;
    name: string;
    x: number;
    y: number;
    deployment_target_star_id: number | null;
    defend_only_owners: string;
  }> = [
    {
      type: 'yellow',
      name: 'Alpha',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 1 → P1 homeworld
    {
      type: 'yellow',
      name: 'Beta',
      x: 0.13,
      y: 0.13,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 2 → within range of star 1 (d=0.042)
    {
      type: 'white',
      name: 'Gamma',
      x: 0.15,
      y: 0.08,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 3 → within range of star 1 (d=0.054)
    {
      type: 'yellow',
      name: 'Delta',
      x: 0.13,
      y: 0.18,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 4 → P2 homeworld, within range of star 1 (d=0.082)
    {
      type: 'orange',
      name: 'Epsilon',
      x: 0.5,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 5 → far star
    {
      type: 'red',
      name: 'Zeta',
      x: 0.6,
      y: 0.4,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 6 → far star
    {
      type: 'blue',
      name: 'Eta',
      x: 0.7,
      y: 0.6,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 7 → far star
    {
      type: 'white',
      name: 'Theta',
      x: 0.8,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 8 → far star
    {
      type: 'red',
      name: 'Iota',
      x: 0.9,
      y: 0.8,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 9 → far star
    {
      type: 'yellow',
      name: 'Kappa',
      x: 0.9,
      y: 0.9,
      deployment_target_star_id: null,
      defend_only_owners: '',
    }, // 10 → far star, NO PLANETS
  ];
  const _stars = await StarsRepo.insertMany(starDefs);

  // ── Planets ─────────────────────────────────────────────────────
  const planetDefs = [
    {
      star_id: 1,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'fertile',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: 1,
      name: 'New Eden',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 1,
      name: 'Richland',
      environment: 'arid',
      size: 'small',
      special: 'rich',
      max_pop: 7.2,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 1,
      name: 'Venom',
      environment: 'toxic',
      size: 'small',
      special: 'none',
      max_pop: 2.4,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },

    {
      star_id: 4,
      name: 'Klark',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 50,
      troops: 0,
    },

    // Uncolonized planets on far stars — for exploration/colonization
    {
      star_id: 5,
      name: 'Xanadu',
      environment: 'ocean',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 6,
      name: 'Zircon',
      environment: 'desert',
      size: 'small',
      special: 'rich',
      max_pop: 7.2,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 7,
      name: 'Nova Prime',
      environment: 'terran',
      size: 'large',
      special: 'fertile',
      max_pop: 13.5,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 8,
      name: 'Titan',
      environment: 'barren',
      size: 'medium',
      special: 'none',
      max_pop: 7.2,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 9,
      name: 'Luna',
      environment: 'dead',
      size: 'tiny',
      special: 'ultra-rich',
      max_pop: 4.8,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
  ];
  await PlanetsRepo.insertMany(planetDefs);

  // E2E-only deterministic scenario: give P1 a production-ready homeworld so
  // queue-completion tests do not depend on a 100-turn accumulation race.
  if (body.production_ready === true) {
    await pool.execute(
      `UPDATE planets
       SET population = max_pop * 0.5,
           industry = 100,
           focus = 'shipResources',
           shipResources = 90,
           ecoResources = 10,
           defenseResources = 0,
           industryResources = 0,
           researchResources = 0
       WHERE owner_id = 1`
    );
  }

  // ── Optional: override a planet's industry/population for terraforming tests
  const terraformPlanetId = body.terraform_planet_id;
  if (typeof terraformPlanetId === 'number' && terraformPlanetId > 0) {
    // Set population near max (80%+) so ECO surplus feeds terraforming instead of pop growth
    await pool.execute(
      `UPDATE planets SET industry = 100, population = ?, max_pop = ? WHERE id = ?`,
      [9.5, 10, terraformPlanetId]
    );
  }

  // Mark P1's homeworld star and adjacent stars as explored by each player
  // (same as what buildGameStateResponse would do at first load)
  await ExploredStarsRepo.markExplored(1, [1]);
  await ExploredStarsRepo.markExplored(2, [4]);

  // Grant homeworld defense=1 (same as newGalaxy route)
  const allPlanets = await PlanetsRepo.getAll();
  for (const p of allPlanets) {
    if (p.owner_id !== null) {
      await PlanetsRepo.updateColumn(p.id, 'defense', 1);
    }
  }

  // ── Starting ships ──────────────────────────────────────────────
  const allPlayers = await PlayersRepo.getAll();
  for (const player of allPlayers) {
    await ShipDesignsRepo.copyDefaultsForPlayer(player.id);
  }

  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);

  for (const player of allPlayers) {
    const playerDesigns = await ShipDesignsRepo.getForPlayer(player.id);
    const scoutDesign = playerDesigns.find((d) => d.name === 'Scout');
    const destroyerDesign = playerDesigns.find((d) => d.name === 'Destroyer');
    const colonyShipDesign = playerDesigns.find((d) => d.name === 'Colony Ship');
    const troopTransportDesign = playerDesigns.find(
      (d) => d.name === 'Interstellar Troop Transport'
    );
    const homePlanets = await PlanetsRepo.getByOwner(player.id);
    if (homePlanets.length === 0) continue;
    const starId = homePlanets[0].star_id;

    if (scoutDesign) {
      for (let i = 0; i < 2; i++) {
        await spawnShip({
          playerId: player.id,
          design: scoutDesign,
          locationType: 'star',
          locationId: starId,
          name: 'Scout',
          hullConfigs,
          componentConfigs,
        });
      }
    }
    if (colonyShipDesign) {
      await spawnShip({
        playerId: player.id,
        design: colonyShipDesign,
        locationType: 'star',
        locationId: starId,
        name: 'Colony Ship',
        hullConfigs,
        componentConfigs,
      });
    }
    if (destroyerDesign) {
      await spawnShip({
        playerId: player.id,
        design: destroyerDesign,
        locationType: 'star',
        locationId: starId,
        name: 'Destroyer',
        hullConfigs,
        componentConfigs,
      });
    }
    if (troopTransportDesign) {
      for (let i = 0; i < 2; i++) {
        await spawnShip({
          playerId: player.id,
          design: troopTransportDesign,
          locationType: 'star',
          locationId: starId,
          name: 'Interstellar Troop Transport',
          hullConfigs,
          componentConfigs,
        });
      }
    }
  }

  // ── Scenario: place P1 ships at P2 star for instant combat ────────
  if (body.scenario === 'combat' && allPlayers.length >= 2) {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);

    const destroyerDesign = p1Designs.find((d) => d.name === 'Destroyer');
    if (destroyerDesign) {
      for (let i = 0; i < 10; i++) {
        await spawnShip({
          playerId: 1,
          design: destroyerDesign,
          locationType: 'star',
          locationId: 4,
          name: 'Destroyer',
          hullConfigs,
          componentConfigs,
        });
      }
    }
    // Explore star 4 for P1 so the enemy homeworld is visible
    await ExploredStarsRepo.markExplored(1, [4]);
  }

  // ── Scenario: place P1 ships at P2 star for instant E2E combat ─────
  if (body.scenario === 'combat_test' && allPlayers.length >= 2) {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);

    const destroyerDesign = p1Designs.find((d) => d.name === 'Destroyer');
    if (destroyerDesign) {
      for (let i = 0; i < 10; i++) {
        await spawnShip({
          playerId: 1,
          design: destroyerDesign,
          locationType: 'star',
          locationId: 4,
          name: 'Destroyer',
          hullConfigs,
          componentConfigs,
        });
      }
    }
    await ExploredStarsRepo.markExplored(1, [4]);
  }

  // Remove planets and ships for eliminated players so the victory condition triggers.
  if (eliminatePlayers && Array.isArray(eliminatePlayers)) {
    for (const pid of eliminatePlayers) {
      const ownedStars = await StarsRepo.getByPlanetOwner(pid);
      await pool.execute(
        'UPDATE planets SET owner_id = NULL, population = 0, industry = 0, troops = 0 WHERE owner_id = ?',
        [pid]
      );
      for (const star of ownedStars) {
        await clearStaleStarAttackOrders(star.id, pid);
      }
      await pool.execute('DELETE FROM ships WHERE owner_id = ?', [pid]);
    }
  }

  // Auto-select level-2 tech (first available) for each category so that the
  // research-no-tech waste warning doesn't fire by default.
  // Skip categories that had techs granted (to avoid lower levels overwriting
  // higher-level tech effects like terraform_level).
  const grantedCategories = new Set<TechCategory>();
  {
    const allTechs = await TechRepo.getAll();
    const techMapByName = new Map(allTechs.map((t) => [t.name, t]));
    for (const techNames of Object.values(baselineTechs)) {
      if (Array.isArray(techNames)) {
        for (const techName of techNames) {
          const t = techMapByName.get(techName);
          if (t) grantedCategories.add(t.category);
        }
      }
    }
  }

  for (const player of allPlayers) {
    await setStartingResearchLevels(
      player.id,
      (TECH_CATEGORIES as readonly TechCategory[]).filter(
        (category) => !grantedCategories.has(category)
      ),
      1
    );
  }

  return buildGameStateResponse(1);
}

export async function seedFastTestGalaxy(): Promise<GameStateResponse> {
  await resetRuntimeBeforeSeed();
  if ('checkpoint' in pool) pool.checkpoint();

  await PlayersRepo.createPlayers(2);

  const starDefs: Array<{
    type: string;
    name: string;
    x: number;
    y: number;
    deployment_target_star_id: number | null;
    defend_only_owners: string;
  }> = [
    {
      type: 'yellow',
      name: 'Alpha',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Beta',
      x: 0.3,
      y: 0.3,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'white',
      name: 'Gamma',
      x: 0.15,
      y: 0.08,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Delta',
      x: 0.13,
      y: 0.18,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'orange',
      name: 'Epsilon',
      x: 0.5,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ];
  const _stars = await StarsRepo.insertMany(starDefs);

  const planetDefs = [
    {
      star_id: 1,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'fertile',
      max_pop: 9.6,
      owner_id: 1,
      population: 10,
      industry: 100,
      troops: 0,
    },
    {
      star_id: 1,
      name: 'New Eden',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
    {
      star_id: 1,
      name: 'Richland',
      environment: 'arid',
      size: 'small',
      special: 'rich',
      max_pop: 7.2,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },

    {
      star_id: 2,
      name: 'Veridian',
      environment: 'ocean',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 5,
      industry: 50,
      troops: 0,
    },

    {
      star_id: 4,
      name: 'Klark',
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
      star_id: 5,
      name: 'Xanadu',
      environment: 'ocean',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
  ];
  await PlanetsRepo.insertMany(planetDefs);

  await ExploredStarsRepo.markExplored(1, [1]);
  await ExploredStarsRepo.markExplored(2, [4]);

  const allPlanets = await PlanetsRepo.getAll();
  for (const p of allPlanets) {
    if (p.owner_id !== null) {
      await PlanetsRepo.updateColumn(p.id, 'defense', 1);
    }
  }

  const allPlayers = await PlayersRepo.getAll();
  for (const player of allPlayers) {
    await ShipDesignsRepo.copyDefaultsForPlayer(player.id);
  }

  const [hullConfigs, componentConfigs] = await Promise.all([
    (await import('../db/repositories/GameConfigRepo.js')).GameConfigRepo.getHullSizes(),
    (await import('../db/repositories/GameConfigRepo.js')).GameConfigRepo.getShipComponents(),
  ]);

  for (const player of allPlayers) {
    const playerDesigns = await ShipDesignsRepo.getForPlayer(player.id);
    const scoutDesign = playerDesigns.find((d) => d.name === 'Scout');
    const colonyShipDesign = playerDesigns.find((d) => d.name === 'Colony Ship');
    const homePlanets = await PlanetsRepo.getByOwner(player.id);
    if (homePlanets.length === 0) continue;
    const starId = homePlanets[0].star_id;

    if (scoutDesign) {
      for (let i = 0; i < 2; i++) {
        await spawnShip({
          playerId: player.id,
          design: scoutDesign,
          locationType: 'star',
          locationId: starId,
          name: 'Scout',
          hullConfigs,
          componentConfigs,
        });
      }
    }
    if (colonyShipDesign) {
      await spawnShip({
        playerId: player.id,
        design: colonyShipDesign,
        locationType: 'star',
        locationId: starId,
        name: 'Colony Ship',
        hullConfigs,
        componentConfigs,
      });
    }
  }

  await pool.execute(
    `UPDATE planets SET focus = 'shipResources', shipResources = 75, industryResources = 0, ecoResources = 25, defenseResources = 0, researchResources = 0 WHERE id IN (1, 4)`
  );

  return buildGameStateResponse(1);
}

export async function seedWarTestGalaxy(): Promise<GameStateResponse> {
  await resetRuntimeBeforeSeed();
  if ('checkpoint' in pool) pool.checkpoint();

  // ── Players ────────────────────────────────────────────────────────
  await PlayersRepo.createPlayers(2);

  // ── Stars — two stars close together so P1 can reach P2's star ─────
  const [star1, star2] = await StarsRepo.insertMany([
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
      name: 'Andara',
      x: 0.15,
      y: 0.12,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);

  // ── Planets ────────────────────────────────────────────────────────
  const [p1Planet, p2Planet, neutralPlanet] = await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'fertile',
      max_pop: 9.6,
      owner_id: 1,
      population: 5,
      industry: 100,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'Klark',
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
      star_id: star2.id,
      name: 'Luna',
      environment: 'dead',
      size: 'tiny',
      special: 'none',
      max_pop: 4.8,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    },
  ]);

  // ── Exploration: P1 sees both stars (so P2's planet is visible) ────
  await ExploredStarsRepo.markExplored(1, [star1.id, star2.id]);
  await ExploredStarsRepo.markExplored(2, [star2.id]);

  // ── Ship designs ───────────────────────────────────────────────────
  const allPlayers = await PlayersRepo.getAll();
  for (const player of allPlayers) {
    await ShipDesignsRepo.copyDefaultsForPlayer(player.id);
  }

  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);

  // ── Ships ──────────────────────────────────────────────────────────
  for (const player of allPlayers) {
    const playerDesigns = await ShipDesignsRepo.getForPlayer(player.id);
    const homePlanets = await PlanetsRepo.getByOwner(player.id);
    const homeStarId = homePlanets[0]?.star_id ?? star1.id;

    // Troop transports for invasion — P1 also gets one at star 2 to enable invasion of P2's planet
    const troopTransportDesign = playerDesigns.find(
      (d) => d.name === 'Interstellar Troop Transport'
    );
    if (troopTransportDesign) {
      await spawnShip({
        playerId: player.id,
        design: troopTransportDesign,
        locationType: 'star',
        locationId: homeStarId,
        name: 'Troop Transport',
        hullConfigs,
        componentConfigs,
      });
      if (player.id === 1 && star2.id) {
        await spawnShip({
          playerId: 1,
          design: troopTransportDesign,
          locationType: 'star',
          locationId: star2.id,
          name: 'Troop Transport 2',
          hullConfigs,
          componentConfigs,
        });
      }
    }

    // Scouts for movement
    const scoutDesign = playerDesigns.find((d) => d.name === 'Scout');
    if (scoutDesign) {
      await spawnShip({
        playerId: player.id,
        design: scoutDesign,
        locationType: 'star',
        locationId: homeStarId,
        name: 'Scout',
        hullConfigs,
        componentConfigs,
      });
    }

    // Destroyer — move P2's armed ships to neutral planet so invasion isn't blocked
    const destroyerDesign = playerDesigns.find((d) => d.name === 'Destroyer');
    if (destroyerDesign) {
      const locType = player.id === 2 ? 'planet' : 'star';
      const locId = player.id === 2 ? neutralPlanet!.id : homeStarId;
      await spawnShip({
        playerId: player.id,
        design: destroyerDesign,
        locationType: locType as 'star' | 'planet',
        locationId: locId,
        name: 'Destroyer',
        hullConfigs,
        componentConfigs,
      });
    }
  }

  // ── Research allocation: level 1 for each category ─────────────────
  for (const player of allPlayers) {
    await setStartingResearchLevels(player.id);
  }

  // ── Resource allocation for production ─────────────────────────────
  await pool.execute(
    `UPDATE planets SET focus = 'shipResources', shipResources = 75, industryResources = 0, ecoResources = 25, defenseResources = 0, researchResources = 0 WHERE id = ?`,
    [p1Planet.id]
  );

  // Set homeworld defense to 1
  for (const pId of [p1Planet.id, p2Planet.id]) {
    await PlanetsRepo.updateColumn(pId, 'defense', 1);
  }

  // ── No diplomatic states — players are at peace (default) ──────────
  // Intentionally leave player_diplomatic_states empty.

  return buildGameStateResponse(1);
}
