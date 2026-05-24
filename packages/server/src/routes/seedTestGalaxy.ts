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
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { buildGameStateResponse } from './gameStateHelper.js';
import { computeShipHP } from '@mooo/shared';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function seedTestGalaxyRoute(app: FastifyInstance) {
  app.post('/api/seed_test_galaxy', async (request, reply) => {
    // Only active during E2E
    if (process.env.E2E !== 'true') {
      return reply.status(404).send({ message: 'Seed endpoint only available during E2E testing' });
    }

    // ── Clear runtime data ──────────────────────────────────────────
    await PlayerTechsRepo.deleteAll();
    await ShipsRepo.deleteAll();
    await ShipDesignsRepo.deleteAll();
    await ExploredStarsRepo.deleteAll();
    await ShipBuildQueueRepo.deleteAll();
    await PlayerResearchAllocationRepo.deleteAll();
    await PlanetsRepo.deleteAll();
    await StarsRepo.deleteAll();
    await PlayersRepo.deleteAll();

    // ── Players ─────────────────────────────────────────────────────
    await PlayersRepo.createPlayers(2);

    // ── Optional: grant specific techs to players ────────────────────
    // Body may contain { grant_techs: { "1": [45, 50], ... } }
    const body = (request.body ?? {}) as Record<string, unknown>;
    const grantTechs = body.grant_techs as Record<string, number[]> | undefined;
    if (grantTechs && typeof grantTechs === 'object') {
      const techs = await TechRepo.getAll();
      const techMap = new Map(techs.map((t) => [t.id, t]));
      const componentConfigs = await GameConfigRepo.getShipComponents();
      for (const [pidStr, techIds] of Object.entries(grantTechs)) {
        const pid = Number(pidStr);
        if (!Number.isInteger(pid) || !Array.isArray(techIds)) continue;
        for (const techId of techIds) {
          const tech = techMap.get(techId);
          if (!tech) continue;
          await PlayerTechsRepo.addTech(pid, techId);

          // Apply tech effect immediately
          if (tech.operation === 'set' && tech.target_table === 'players' && tech.target_column) {
            await pool.execute(
              `UPDATE players SET ${tech.target_column} = ? WHERE id = ?`,
              [tech.target_value, pid],
            );
          }

          // Colony base techs also need to add their environment to colonizable_env.
          // Look up the matching ship component to derive the environment name.
          const comp = componentConfigs.find((c) => c.tech_id === techId);
          if (comp && comp.name?.startsWith('colony_base_')) {
            const env = comp.name.substring('colony_base_'.length);
            const envResult = await pool.execute(
              'SELECT colonizable_env FROM players WHERE id = ?',
              [pid],
            ) as unknown;
            const rows = (envResult as [Array<Record<string, unknown>>])[0];
            if (rows.length > 0) {
              const raw = String(rows[0].colonizable_env);
              const currentEnv: string[] = JSON.parse(raw);
              if (!currentEnv.includes(env)) {
                currentEnv.push(env);
                await pool.execute(
                  'UPDATE players SET colonizable_env = ? WHERE id = ?',
                  [JSON.stringify(currentEnv), pid],
                );
              }
            }
          }
        }
      }
    }

    // ── Stars ───────────────────────────────────────────────────────
    // Cluster near (0.1-x, 0.1-y) for range testing, far stars for general testing
    const starDefs = [
      { type: 'yellow', name: 'Alpha',    x: 0.10, y: 0.10 },  // 1 → P1 homeworld
      { type: 'yellow', name: 'Beta',     x: 0.13, y: 0.13 },  // 2 → within range of star 1 (d=0.042)
      { type: 'white',  name: 'Gamma',    x: 0.15, y: 0.08 },  // 3 → within range of star 1 (d=0.054)
      { type: 'yellow', name: 'Delta',    x: 0.13, y: 0.18 },  // 4 → P2 homeworld, within range of star 1 (d=0.082)
      { type: 'orange', name: 'Epsilon',  x: 0.50, y: 0.50 },  // 5 → far star
      { type: 'red',    name: 'Zeta',     x: 0.60, y: 0.40 },  // 6 → far star
      { type: 'blue',   name: 'Eta',      x: 0.70, y: 0.60 },  // 7 → far star
      { type: 'white',  name: 'Theta',    x: 0.80, y: 0.50 },  // 8 → far star
      { type: 'red',    name: 'Iota',     x: 0.90, y: 0.80 },  // 9 → far star
      { type: 'yellow', name: 'Kappa',    x: 0.90, y: 0.90 },  // 10 → far star, NO PLANETS
    ];
    const stars = await StarsRepo.insertMany(starDefs);

    // ── Planets ─────────────────────────────────────────────────────
    const planetDefs = [
      { star_id: 1, name: 'Earth',      environment: 'terran',  size: 'medium', special: 'fertile', max_pop: 9.6, owner_id: 1, population: 2,    industry: 50 },
      { star_id: 1, name: 'New Eden',   environment: 'terran',  size: 'medium', special: 'none', max_pop: 9.6, owner_id: null, population: 0, industry: 0 },
      { star_id: 1, name: 'Richland',   environment: 'arid',    size: 'small',  special: 'rich', max_pop: 7.2, owner_id: null, population: 0, industry: 0 },
      { star_id: 1, name: 'Venom',      environment: 'toxic',    size: 'small',  special: 'none', max_pop: 2.4, owner_id: null, population: 0, industry: 0 },

      { star_id: 4, name: 'Klark',      environment: 'terran',  size: 'medium', special: 'none', max_pop: 9.6, owner_id: 2, population: 2,    industry: 50 },

      // Uncolonized planets on far stars — for exploration/colonization
      { star_id: 5, name: 'Xanadu',     environment: 'ocean',   size: 'medium', special: 'none', max_pop: 9.6, owner_id: null, population: 0, industry: 0 },
      { star_id: 6, name: 'Zircon',     environment: 'desert',  size: 'small',  special: 'rich', max_pop: 7.2, owner_id: null, population: 0, industry: 0 },
      { star_id: 7, name: 'Nova Prime', environment: 'terran',  size: 'large',  special: 'fertile', max_pop: 13.5, owner_id: null, population: 0, industry: 0 },
      { star_id: 8, name: 'Titan',      environment: 'barren',  size: 'medium', special: 'none', max_pop: 7.2, owner_id: null, population: 0, industry: 0 },
      { star_id: 9, name: 'Luna',       environment: 'dead',    size: 'tiny',   special: 'ultra-rich', max_pop: 4.8, owner_id: null, population: 0, industry: 0 },
    ];
    await PlanetsRepo.insertMany(planetDefs);

    // ── Optional: override a planet's industry/population for terraforming tests
    const terraformPlanetId = body.terraform_planet_id;
    if (typeof terraformPlanetId === 'number' && terraformPlanetId > 0) {
      // Set population near max (80%+) so ECO surplus feeds terraforming instead of pop growth
      await pool.execute(
        `UPDATE planets SET industry = 100, population = ?, max_pop = ? WHERE id = ?`,
        [9.5, 10, terraformPlanetId],
      );
    }

    // Mark P1's homeworld star and adjacent stars as explored by each player
    // (same as what buildGameStateResponse would do at first load)
    await ExploredStarsRepo.markExplored(1, [1]);
    await ExploredStarsRepo.markExplored(2, [4]);

    // ── Starting ships ──────────────────────────────────────────────
    const designs = await ShipDesignsRepo.getPredefined();
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);

    const scoutDesign = designs.find(d => d.name === 'Scout');
    const colonyShipDesign = designs.find(d => d.name === 'Colony Ship');

    const allPlayers = await PlayersRepo.getAll();

    for (const player of allPlayers) {
      const homePlanets = await PlanetsRepo.getByOwner(player.id);
      if (homePlanets.length === 0) continue;
      const starId = homePlanets[0].star_id;

      if (scoutDesign) {
        const maxHp = computeShipHP(scoutDesign.hull_size, scoutDesign.components, hullConfigs, componentConfigs);
        for (let i = 0; i < 2; i++) {
          await ShipsRepo.insert({
            name: 'Scout',
            owner_id: player.id,
            design_id: scoutDesign.id,
            location_type: 'star',
            location_id: starId,
            dest_star_id: null,
            transit_progress: 0,
            hp: maxHp,
            max_hp: maxHp,
            is_retreating: false,
          });
        }
      }
      if (colonyShipDesign) {
        const maxHp = computeShipHP(colonyShipDesign.hull_size, colonyShipDesign.components, hullConfigs, componentConfigs);
        await ShipsRepo.insert({
          name: 'Colony Ship',
          owner_id: player.id,
          design_id: colonyShipDesign.id,
          location_type: 'star',
          location_id: starId,
          dest_star_id: null,
          transit_progress: 0,
          hp: maxHp,
          max_hp: maxHp,
          is_retreating: false,
        });
      }
    }

    const data = await buildGameStateResponse(1);
    return reply.send(data);
  });
}
