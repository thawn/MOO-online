/**
 * POST /api/seed_test_galaxy — deterministic galaxy for E2E tests.
 *
 * Clears all runtime data and inserts a known set of stars, planets, players,
 * and ships so E2E tests have predictable IDs and spatial relationships.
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
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { buildGameStateResponse } from './gameStateHelper.js';
import { computeShipHP, CATEGORY_CONFIG } from '@mooo/shared';
import type { TechCategory } from '@mooo/shared';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function seedTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_test_galaxy', async (request, reply) => {
    // Only active during E2E
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }

    // ── Nuke and recreate runtime tables for complete isolation ──────
    // Foreign key order: drop children first, then parents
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
    // Reset auto-increment counters so IDs are predictable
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

    // ── Players ─────────────────────────────────────────────────────
    await PlayersRepo.createPlayers(2);

    // ── Optional: grant specific techs to players ────────────────────
    const body = (request.body ?? {}) as Record<string, unknown>;
    const eliminatePlayers = body.eliminate_players as number[] | undefined;

    const grantTechs = body.grant_techs as Record<string, string[]> | undefined;
    if (grantTechs && typeof grantTechs === 'object') {
      const techs = await TechRepo.getAll();
      const techMapByName = new Map(techs.map((t) => [t.name, t]));
      for (const [pidStr, techNames] of Object.entries(grantTechs)) {
        const pid = Number(pidStr);
        if (!Number.isInteger(pid) || !Array.isArray(techNames)) continue;
        for (const techName of techNames) {
          const tech = techMapByName.get(techName);
          if (!tech) continue;
          await PlayerTechsRepo.addTech(pid, tech.id);

          // Apply tech effect immediately
          if (tech.operation === 'set' && tech.target_table === 'players' && tech.target_column) {
            await pool.execute(`UPDATE players SET ${tech.target_column} = ? WHERE id = ?`, [
              tech.target_value,
              pid,
            ]);
          }

          // Apply append operation (e.g., colony base techs adding to colonizable_env)
          if (
            tech.operation === 'append' &&
            tech.target_table === 'players' &&
            tech.target_column
          ) {
            await pool.execute(
              `UPDATE players SET ${tech.target_column} = JSON_ARRAY_APPEND(${tech.target_column}, '$', ?) WHERE id = ?`,
              [tech.target_value, pid]
            );
          }

          // Apply multiply operation (e.g., waste reduction techs)
          if (
            tech.operation === 'multiply' &&
            tech.target_table === 'players' &&
            tech.target_column &&
            tech.target_value
          ) {
            const factor = parseFloat(tech.target_value);
            const current = await pool.execute(
              `SELECT ${tech.target_column} as val FROM players WHERE id = ?`,
              [pid]
            );
            const base = (current[0] as Array<{ val: number }>)?.[0]?.val ?? 1;
            await pool.execute(`UPDATE players SET ${tech.target_column} = ? WHERE id = ?`, [
              base * factor,
              pid,
            ]);
          }
        }
      }
    }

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
      if (destroyerDesign) {
        const maxHp = computeShipHP(
          destroyerDesign.hull_size,
          destroyerDesign.components,
          hullConfigs,
          componentConfigs
        );
        await ShipsRepo.insert({
          name: 'Destroyer',
          owner_id: player.id,
          design_id: destroyerDesign.id,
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
      if (troopTransportDesign) {
        const maxHp = computeShipHP(
          troopTransportDesign.hull_size,
          troopTransportDesign.components,
          hullConfigs,
          componentConfigs
        );
        for (let i = 0; i < 2; i++) {
          await ShipsRepo.insert({
            name: 'Interstellar Troop Transport',
            owner_id: player.id,
            design_id: troopTransportDesign.id,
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
    }

    // ── Scenario: place P1 ships at P2 star for instant combat ────────
    if (body.scenario === 'combat' && allPlayers.length >= 2) {
      const p1Designs = await ShipDesignsRepo.getForPlayer(1);

      // Add multiple Destroyers and the entire existing P1 fleet at star 4
      const destroyerDesign = p1Designs.find((d: any) => d.name === 'Destroyer');
      if (destroyerDesign) {
        const maxHp = computeShipHP(
          destroyerDesign.hull_size,
          destroyerDesign.components,
          hullConfigs,
          componentConfigs
        );
        for (let i = 0; i < 10; i++) {
          await ShipsRepo.insert({
            name: 'Destroyer',
            owner_id: 1,
            design_id: destroyerDesign.id,
            location_type: 'star',
            location_id: 4,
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
      // Explore star 4 for P1 so the enemy homeworld is visible
      await ExploredStarsRepo.markExplored(1, [4]);
    }

    // ── Scenario: place P1 ships at P2 star for instant E2E combat ─────
    if (body.scenario === 'combat_test' && allPlayers.length >= 2) {
      const p1Designs = await ShipDesignsRepo.getForPlayer(1);

      const destroyerDesign = p1Designs.find((d: any) => d.name === 'Destroyer');
      if (destroyerDesign) {
        const maxHp = computeShipHP(
          destroyerDesign.hull_size,
          destroyerDesign.components,
          hullConfigs,
          componentConfigs
        );
        for (let i = 0; i < 10; i++) {
          await ShipsRepo.insert({
            name: 'Destroyer',
            owner_id: 1,
            design_id: destroyerDesign.id,
            location_type: 'star',
            location_id: 4,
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
      await ExploredStarsRepo.markExplored(1, [4]);
    }

    // Remove planets and ships for eliminated players so the victory condition triggers.
    if (eliminatePlayers && Array.isArray(eliminatePlayers)) {
      for (const pid of eliminatePlayers) {
        await pool.execute(
          'UPDATE planets SET owner_id = NULL, population = 0, industry = 0, troops = 0 WHERE owner_id = ?',
          [pid]
        );
        await pool.execute('DELETE FROM ships WHERE owner_id = ?', [pid]);
      }
    }

    // Auto-select level-2 tech (first available) for each category so that the
    // research-no-tech waste warning doesn't fire by default.
    // Skip categories that had techs granted (to avoid lower levels overwriting
    // higher-level tech effects like terraform_level).
    const grantedCategories = new Set<TechCategory>();
    if (grantTechs) {
      const allTechs = await TechRepo.getAll();
      const techMapByName = new Map(allTechs.map((t) => [t.name, t]));
      for (const techNames of Object.values(grantTechs)) {
        if (Array.isArray(techNames)) {
          for (const techName of techNames) {
            const t = techMapByName.get(techName);
            if (t) grantedCategories.add(t.category);
          }
        }
      }
    }

    for (const player of allPlayers) {
      await PlayerResearchAllocationRepo.ensureExists(player.id);

      // Only auto-select level 1 for categories NOT touched by grant_techs
      const cats: TechCategory[] = ['industry', 'research', 'defense', 'planetology', 'propulsion'];
      const currentLevels: (number | null)[] = cats.map((c) =>
        grantedCategories.has(c) ? null : 1
      );
      const setClauses = cats
        .filter((_, i) => currentLevels[i] !== null)
        .map((c) => `${CATEGORY_CONFIG[c].currentKey} = ?`);
      const values: (number | null)[] = cats
        .filter((_, i) => currentLevels[i] !== null)
        .map((_, i) => currentLevels[i] ?? 0);
      if (setClauses.length > 0) {
        values.push(player.id);
        await pool.execute(
          `UPDATE player_research_allocation SET ${setClauses.join(', ')} WHERE player_id = ?`,
          values
        );
      }
    }

    const data = await buildGameStateResponse(1);
    return reply.send(data);
  });
}
