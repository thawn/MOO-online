/**
 * POST /api/seed_fast_test_galaxy — optimized galaxy for E2E tests with fast ship production.
 *
 * Creates a galaxy where P1's homeworld has high population/industry to enable quick
 * ship production (200 PP Scout completes in ~2 turns). Useful for testing deployment
 * dispatch logic without waiting many turns.
 * Only enabled during E2E testing (env var E2E=true).
 */

import type { FastifyInstance } from 'fastify';
import { pool } from '../db/connection.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { buildGameStateResponse } from './gameStateHelper.js';
import { computeShipHP } from '@mooo/shared';

export async function seedFastTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_fast_test_galaxy', async (request, reply) => {
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }

    const tables = [
      'explored_stars',
      'player_techs',
      'player_research_allocation',
      'ship_build_queue',
      'ship_designs',
      'ships',
      'fleets',
      'battle_results',
      'planets',
      'stars',
      'players',
    ];
    for (const t of tables) {
      await pool.execute(`DELETE FROM ${t}`);
    }

    const { resetAutoIncrement } = await import('../db/connection.js');
    for (const t of [
      'players',
      'stars',
      'planets',
      'ships',
      'ship_designs',
      'ship_build_queue',
      'fleets',
      'player_research_allocation',
    ]) {
      await resetAutoIncrement(t);
    }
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
        const maxHp = computeShipHP(
          scoutDesign.hull_size,
          scoutDesign.components,
          hullConfigs,
          componentConfigs
        );
        for (let i = 0; i < 2; i++) {
          await ShipsRepo.insert({
            name: 'Scout',
            owner_id: player.id,
            design_id: scoutDesign.id,
            location_type: 'star',
            location_id: starId,
            dest_star_id: null,
            transit_progress: 0,
            origin_x: null,
            origin_y: null,
            hp: maxHp,
            max_hp: maxHp,
            is_retreating: false,
            fleet_id: null,
          });
        }
      }
      if (colonyShipDesign) {
        const maxHp = computeShipHP(
          colonyShipDesign.hull_size,
          colonyShipDesign.components,
          hullConfigs,
          componentConfigs
        );
        await ShipsRepo.insert({
          name: 'Colony Ship',
          owner_id: player.id,
          design_id: colonyShipDesign.id,
          location_type: 'star',
          location_id: starId,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: maxHp,
          max_hp: maxHp,
          is_retreating: false,
          fleet_id: null,
        });
      }
    }

    await pool.execute(
      `UPDATE planets SET focus = 'shipResources', shipResources = 75, industryResources = 0, ecoResources = 25, defenseResources = 0, researchResources = 0 WHERE id IN (1, 4)`
    );

    const data = await buildGameStateResponse(1);
    return reply.send(data);
  });
}
