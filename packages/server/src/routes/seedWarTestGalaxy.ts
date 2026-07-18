/**
 * POST /api/seed_war_test_galaxy — galaxy for testing war-state confirmation warnings.
 *
 * Creates 2 players at peace (no diplomatic entries). P1 has troop transports and
 * scouts at star 1. P2 has a homeworld at star 2. P1 has explored star 2 so P2's
 * planet is visible. P2's armed ships are moved off to a neutral planet so invasion
 * is not blocked. Players are NOT at war, triggering the ConfirmModal on hostile actions.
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
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { CATEGORY_CONFIG } from '@mooo/shared';

export async function seedWarTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_war_test_galaxy', async (_request, reply) => {
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }

    // ── Clear runtime data ─────────────────────────────────────────────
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
      'player_treaties',
      'player_tributes',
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
      'player_treaties',
    ]) {
      await resetAutoIncrement(t);
    }

    // Clear standing entries so no previous contacts linger
    await pool.execute('DELETE FROM player_diplomatic_states');
    await resetAutoIncrement('player_diplomatic_states');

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
        const maxHp = computeShipHP(
          troopTransportDesign.hull_size,
          troopTransportDesign.components,
          hullConfigs,
          componentConfigs
        );
        // Place at homeworld star
        await ShipsRepo.insert({
          name: 'Troop Transport',
          owner_id: player.id,
          design_id: troopTransportDesign.id,
          location_type: 'star',
          location_id: homeStarId,
          dest_star_id: null,
          transit_progress: 0,
          origin_x: null,
          origin_y: null,
          hp: maxHp,
          max_hp: maxHp,
          is_retreating: false,
          fleet_id: null,
        });
        // P1 gets an extra troop transport at P2's star for testing invasion
        if (player.id === 1 && star2.id) {
          await ShipsRepo.insert({
            name: 'Troop Transport 2',
            owner_id: 1,
            design_id: troopTransportDesign.id,
            location_type: 'star',
            location_id: star2.id,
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

      // Scouts for movement
      const scoutDesign = playerDesigns.find((d) => d.name === 'Scout');
      if (scoutDesign) {
        const maxHp = computeShipHP(
          scoutDesign.hull_size,
          scoutDesign.components,
          hullConfigs,
          componentConfigs
        );
        await ShipsRepo.insert({
          name: 'Scout',
          owner_id: player.id,
          design_id: scoutDesign.id,
          location_type: 'star',
          location_id: homeStarId,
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

      // Destroyer — move P2's armed ships to neutral planet so invasion isn't blocked
      const destroyerDesign = playerDesigns.find((d) => d.name === 'Destroyer');
      if (destroyerDesign) {
        const maxHp = computeShipHP(
          destroyerDesign.hull_size,
          destroyerDesign.components,
          hullConfigs,
          componentConfigs
        );
        const locType = player.id === 2 ? 'planet' : 'star';
        const locId = player.id === 2 ? neutralPlanet!.id : homeStarId;
        await ShipsRepo.insert({
          name: 'Destroyer',
          owner_id: player.id,
          design_id: destroyerDesign.id,
          location_type: locType as 'star' | 'planet',
          location_id: locId,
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

    // ── Research allocation: level 1 for each category ─────────────────
    for (const player of allPlayers) {
      await PlayerResearchAllocationRepo.ensureExists(player.id);
      const cats = ['industry', 'research', 'defense', 'planetology', 'propulsion'] as const;
      const setClauses = cats.map((c) => `${CATEGORY_CONFIG[c].currentKey} = ?`);
      const values: number[] = cats.map(() => 1);
      values.push(player.id);
      await pool.execute(
        `UPDATE player_research_allocation SET ${setClauses.join(', ')} WHERE player_id = ?`,
        values
      );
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

    const data = await buildGameStateResponse(1);
    return reply.send(data);
  });
}
