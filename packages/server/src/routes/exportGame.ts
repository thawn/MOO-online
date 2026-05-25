import type { FastifyInstance } from 'fastify';
import { pool, resetAutoIncrement } from '../db/connection.js';
import { config } from '../config.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { REPLAY_VERSION, type GameSnapshot } from '@mooo/shared';

export const REPLAY_SCHEMA_VERSION = REPLAY_VERSION;

export async function exportGameRoute(app: FastifyInstance) {
  // ── Export full game state ────────────────────────────────────────
  app.get('/api/export_game', async (_request, reply) => {
    const [playerTechsRows] = await pool.execute('SELECT * FROM player_techs');
    const [exploredStarsRows] = await pool.execute('SELECT * FROM explored_stars');
    const [buildQueueRows] = await pool.execute('SELECT * FROM ship_build_queue');
    const [researchAllocRows] = await pool.execute('SELECT * FROM player_research_allocation');

    const players = await PlayersRepo.getAll();
    const stars = await StarsRepo.getAll();
    const planets = await PlanetsRepo.getAll();
    const ships = await ShipsRepo.getAll();
    const shipDesigns = await ShipDesignsRepo.getAll();

    // Snapshot turn
    const turnRows = await pool.execute('SELECT MAX(turn) as max_turn FROM players');
    const t = (turnRows as any)[0] as Array<{ max_turn: number | null }>;
    const turn = t[0]?.max_turn ?? 0;

    const snapshot: GameSnapshot = {
      version: REPLAY_SCHEMA_VERSION,
      turn,
      stars: stars.map(s => ({
        id: s.id,
        name: s.name,
        type: s.type,
        x: s.x,
        y: s.y,
      })),
      planets: planets.map(p => ({
        id: p.id,
        star_id: p.star_id,
        name: p.name ?? null,
        environment: p.environment ?? null,
        size: p.size ?? null,
        special: p.special ?? null,
        max_pop: p.max_pop,
        owner_id: p.owner_id,
        industry: p.industry ?? null,
        population: p.population ?? null,
        defense: p.defense ?? null,
        pollution: p.pollution ?? null,
        focus: p.focus ?? null,
        lockedSliders: p.lockedSliders ?? null,
        shipResources: p.shipResources ?? null,
        defenseResources: p.defenseResources ?? null,
        industryResources: p.industryResources ?? null,
        ecoResources: p.ecoResources ?? null,
        researchResources: p.researchResources ?? null,
        terraform_progress: p.terraform_progress ?? null,
        terraform_count: p.terraform_count ?? null,
      })),
      ships: ships.map(s => ({
        id: s.id,
        name: s.name,
        owner_id: s.owner_id,
        design_id: s.design_id,
        location_type: s.location_type,
        location_id: s.location_id,
        dest_star_id: s.dest_star_id,
        transit_progress: s.transit_progress,
        hp: s.hp,
        max_hp: s.max_hp,
        is_retreating: s.is_retreating ? 1 : 0,
        dispatched_this_turn: s.dispatched_this_turn,
      })),
      players: players.map(p => ({
        id: p.id,
        name: p.name,
        color: p.color,
        species: p.species ?? null,
        homeworld_name: p.homeworld_name ?? null,
        optimal_env: p.optimal_env,
        gdp: p.gdp,
        research: p.research,
        research_per_capita: p.research_per_capita,
        industry_per_capita: p.industry_per_capita,
        pop_growth: p.pop_growth,
        waste: p.waste,
        additional_pop_cost: p.additional_pop_cost,
        industry_cost: p.industry_cost,
        waste_cost: p.waste_cost,
        defense_cost: p.defense_cost,
        detection_range: p.detection_range,
        ship_detection_range: p.ship_detection_range,
        ftl_speed: p.ftl_speed,
        max_ship_range: p.max_ship_range,
        empire_focus: p.empire_focus,
        can_redirect_ships: p.can_redirect_ships,
        colonizable_env: typeof p.colonizable_env === 'string' ? p.colonizable_env : JSON.stringify(p.colonizable_env),
        terraform_level: p.terraform_level,
        research_points: p.research_points,
        colony_multiplier: p.colony_multiplier,
        turn: p.turn,
      })),
      ship_designs: shipDesigns.map(d => ({
        id: d.id,
        name: d.name,
        hull_size: d.hull_size,
        components: typeof d.components === 'string' ? d.components : JSON.stringify(d.components),
        is_predefined: d.is_predefined,
        owner_id: d.owner_id,
      })),
      explored_stars: Array.isArray(exploredStarsRows)
        ? (exploredStarsRows as any[]).map((r: any) => ({ player_id: r.player_id, star_id: r.star_id }))
        : [],
      ship_build_queue: Array.isArray(buildQueueRows)
        ? (buildQueueRows as any[]).map((r: any) => ({
            id: r.id,
            design_id: r.design_id,
            planet_id: r.planet_id,
            position: r.position,
            production_points_invested: r.production_points_invested,
          }))
        : [],
      player_techs: Array.isArray(playerTechsRows)
        ? (playerTechsRows as any[]).map((r: any) => ({ player_id: r.player_id, tech_id: r.tech_id }))
        : [],
      player_research_allocation: Array.isArray(researchAllocRows)
        ? (researchAllocRows as any[]).map((r: any) => ({
            player_id: r.player_id,
            industry_pct: r.industry_pct,
            research_pct: r.research_pct,
            defense_pct: r.defense_pct,
            planetology_pct: r.planetology_pct,
            propulsion_pct: r.propulsion_pct,
            research_focus: r.research_focus,
            locked_categories: r.locked_categories,
            industry_progress: r.industry_progress,
            research_progress: r.research_progress,
            defense_progress: r.defense_progress,
            planetology_progress: r.planetology_progress,
            propulsion_progress: r.propulsion_progress,
            current_industry_tech_id: r.current_industry_tech_id,
            current_research_tech_id: r.current_research_tech_id,
            current_defense_tech_id: r.current_defense_tech_id,
            current_planetology_tech_id: r.current_planetology_tech_id,
            current_propulsion_tech_id: r.current_propulsion_tech_id,
          }))
        : [],
    };

    return reply.send(snapshot);
  });

  // ── Import full game state ────────────────────────────────────────
  app.post('/api/import_game', async (request, reply) => {
    const body = request.body as GameSnapshot;

    if (!body || typeof body.version !== 'number') {
      return reply.status(400).send({ message: 'Invalid replay snapshot' });
    }

    const tables = [
      'player_techs',
      'ships',
      'ship_designs',
      'explored_stars',
      'ship_build_queue',
      'player_research_allocation',
      'planets',
      'stars',
      'players',
    ];

    for (const table of tables) {
      if (config.dbDriver === 'sqlite') {
        await pool.execute(`DELETE FROM ${table}`);
      } else {
        await pool.execute(`DELETE FROM \`${table}\``);
      }
      await resetAutoIncrement(table);
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // Insert players
      for (const p of body.players) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO players (id, name, color, species, homeworld_name, optimal_env, gdp, research, research_per_capita, industry_per_capita, pop_growth, waste, additional_pop_cost, industry_cost, waste_cost, defense_cost, detection_range, ship_detection_range, ftl_speed, max_ship_range, empire_focus, can_redirect_ships, colonizable_env, terraform_level, research_points, colony_multiplier, turn) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            : `INSERT INTO players (id, name, color, species, homeworld_name, optimal_env, gdp, research, research_per_capita, industry_per_capita, pop_growth, waste, additional_pop_cost, industry_cost, waste_cost, defense_cost, detection_range, ship_detection_range, ftl_speed, max_ship_range, empire_focus, can_redirect_ships, colonizable_env, terraform_level, research_points, colony_multiplier, turn) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.name, p.color, p.species, p.homeworld_name, p.optimal_env,
            p.gdp, p.research, p.research_per_capita, p.industry_per_capita,
            p.pop_growth, p.waste, p.additional_pop_cost, p.industry_cost,
            p.waste_cost, p.defense_cost, p.detection_range,
            p.ship_detection_range, p.ftl_speed, p.max_ship_range,
            p.empire_focus, p.can_redirect_ships, p.colonizable_env,
            p.terraform_level, p.research_points, p.colony_multiplier, p.turn,
          ],
        );
      }

      // Insert stars
      for (const s of body.stars) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO stars (id, name, type, x, y) VALUES (NULL, ?, ?, ?, ?)`
            : `INSERT INTO stars (id, name, type, x, y) VALUES (NULL, ?, ?, ?, ?)`,
          [s.name, s.type, s.x, s.y],
        );
      }

      // Insert planets
      for (const p of body.planets) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO planets (id, star_id, name, environment, size, special, max_pop, owner_id, industry, population, defense, pollution, focus, lockedSliders, shipResources, defenseResources, industryResources, ecoResources, researchResources, terraform_progress, terraform_count) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            : `INSERT INTO planets (id, star_id, name, environment, size, special, max_pop, owner_id, industry, population, defense, pollution, focus, lockedSliders, shipResources, defenseResources, industryResources, ecoResources, researchResources, terraform_progress, terraform_count) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.star_id, p.name, p.environment, p.size, p.special, p.max_pop,
            p.owner_id, p.industry, p.population, p.defense, p.pollution,
            p.focus, p.lockedSliders, p.shipResources, p.defenseResources,
            p.industryResources, p.ecoResources, p.researchResources,
            p.terraform_progress, p.terraform_count,
          ],
        );
      }

      // Insert ships
      for (const s of body.ships) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO ships (id, name, owner_id, design_id, location_type, location_id, dest_star_id, transit_progress, hp, max_hp, is_retreating, dispatched_this_turn) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
            : `INSERT INTO ships (id, name, owner_id, design_id, location_type, location_id, dest_star_id, transit_progress, hp, max_hp, is_retreating, dispatched_this_turn) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            s.name, s.owner_id, s.design_id, s.location_type, s.location_id,
            s.dest_star_id, s.transit_progress, s.hp, s.max_hp, s.is_retreating,
          ],
        );
      }

      // Insert ship designs (skip predefined — they're seeded by schema)
      for (const d of body.ship_designs) {
        if (d.is_predefined) continue;
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO ship_designs (id, name, hull_size, components, is_predefined, owner_id) VALUES (NULL, ?, ?, ?, 0, ?)`
            : `INSERT INTO ship_designs (id, name, hull_size, components, is_predefined, owner_id) VALUES (NULL, ?, ?, ?, 0, ?)`,
          [d.name, d.hull_size, d.components, d.owner_id],
        );
      }

      // Insert explored_stars
      for (const e of body.explored_stars) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO explored_stars (player_id, star_id) VALUES (?, ?)`
            : `INSERT INTO explored_stars (player_id, star_id) VALUES (?, ?)`,
          [e.player_id, e.star_id],
        );
      }

      // Insert ship_build_queue
      for (const q of body.ship_build_queue) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO ship_build_queue (id, design_id, planet_id, position, production_points_invested) VALUES (NULL, ?, ?, ?, ?)`
            : `INSERT INTO ship_build_queue (id, design_id, planet_id, position, production_points_invested) VALUES (NULL, ?, ?, ?, ?)`,
          [q.design_id, q.planet_id, q.position, q.production_points_invested],
        );
      }

      // Insert player_techs
      for (const t of body.player_techs) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)`
            : `INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)`,
          [t.player_id, t.tech_id],
        );
      }

      // Insert player_research_allocation
      for (const r of body.player_research_allocation) {
        await conn.execute(
          config.dbDriver === 'sqlite'
            ? `INSERT INTO player_research_allocation (player_id, industry_pct, research_pct, defense_pct, planetology_pct, propulsion_pct, research_focus, locked_categories, industry_progress, research_progress, defense_progress, planetology_progress, propulsion_progress, current_industry_tech_id, current_research_tech_id, current_defense_tech_id, current_planetology_tech_id, current_propulsion_tech_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            : `INSERT INTO player_research_allocation (player_id, industry_pct, research_pct, defense_pct, planetology_pct, propulsion_pct, research_focus, locked_categories, industry_progress, research_progress, defense_progress, planetology_progress, propulsion_progress, current_industry_tech_id, current_research_tech_id, current_defense_tech_id, current_planetology_tech_id, current_propulsion_tech_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.player_id, r.industry_pct, r.research_pct, r.defense_pct,
            r.planetology_pct, r.propulsion_pct, r.research_focus,
            r.locked_categories, r.industry_progress, r.research_progress,
            r.defense_progress, r.planetology_progress, r.propulsion_progress,
            r.current_industry_tech_id, r.current_research_tech_id,
            r.current_defense_tech_id, r.current_planetology_tech_id,
            r.current_propulsion_tech_id,
          ],
        );
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return reply.send({ ok: true });
  });
}
