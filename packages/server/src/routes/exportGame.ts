import type { FastifyInstance } from 'fastify';
import { pool, resetAutoIncrement } from '../db/connection.js';
import { config } from '../config.js';
import { REPLAY_VERSION, type GameSnapshot } from '@mooo/shared';

export const REPLAY_SCHEMA_VERSION = REPLAY_VERSION;

/** Tables to export/import (runtime-only, in dependency-safe order for deletion). */
const RUNTIME_TABLES = [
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

type Row = Record<string, unknown>;

function rowsToArray(rows: Row[]): Row[] {
  return Array.isArray(rows) ? rows : [];
}

export async function exportGameRoute(app: FastifyInstance) {
  // ── Export: dump every runtime row verbatim via SELECT * ───────────
  app.get('/api/export_game', async (_request, reply) => {
    const [playerTechsRows] = await pool.execute('SELECT * FROM player_techs');
    const [exploredStarsRows] = await pool.execute('SELECT * FROM explored_stars');
    const [buildQueueRows] = await pool.execute('SELECT * FROM ship_build_queue');
    const [researchAllocRows] = await pool.execute('SELECT * FROM player_research_allocation');
    const [playerRows] = await pool.execute('SELECT * FROM players');
    const [starRows] = await pool.execute('SELECT * FROM stars');
    const [planetRows] = await pool.execute('SELECT * FROM planets');
    const [shipRows] = await pool.execute('SELECT * FROM ships');
    const [designRows] = await pool.execute('SELECT * FROM ship_designs');

    // Snapshot turn
    const [turnResult] = await pool.execute('SELECT MAX(turn) as max_turn FROM players');
    const turnArr = turnResult as Array<{ max_turn: number | null }>;
    const turn = turnArr[0]?.max_turn ?? 0;

    const snapshot: GameSnapshot = {
      version: REPLAY_SCHEMA_VERSION,
      turn,
      stars: rowsToArray(starRows as Row[]).map((r: Row) => ({
        id: Number(r.id),
        name: (r.name as string) ?? null,
        type: (r.type as string) ?? null,
        x: Number(r.x),
        y: Number(r.y),
        system_focus: (r.system_focus as string | null) ?? null,
        deployment_target_star_id:
          r.deployment_target_star_id !== null && r.deployment_target_star_id !== undefined
            ? Number(r.deployment_target_star_id)
            : null,
        defend_only_owners: (r.defend_only_owners as string) ?? '',
      })),
      planets: rowsToArray(planetRows as Row[]).map((r: Row) => ({
        id: Number(r.id),
        star_id: Number(r.star_id),
        name: (r.name as string) ?? null,
        environment: (r.environment as string) ?? null,
        size: (r.size as string) ?? null,
        special: (r.special as string) ?? null,
        max_pop: Number(r.max_pop),
        owner_id: r.owner_id !== null && r.owner_id !== undefined ? Number(r.owner_id) : null,
        industry: r.industry !== null && r.industry !== undefined ? Number(r.industry) : null,
        population:
          r.population !== null && r.population !== undefined ? Number(r.population) : null,
        defense: r.defense !== null && r.defense !== undefined ? Number(r.defense) : null,
        pollution: r.pollution !== null && r.pollution !== undefined ? Number(r.pollution) : null,
        focus: (r.focus as string) ?? null,
        lockedSliders: (r.lockedSliders as string) ?? null,
        shipResources:
          r.shipResources !== null && r.shipResources !== undefined
            ? Number(r.shipResources)
            : null,
        defenseResources:
          r.defenseResources !== null && r.defenseResources !== undefined
            ? Number(r.defenseResources)
            : null,
        industryResources:
          r.industryResources !== null && r.industryResources !== undefined
            ? Number(r.industryResources)
            : null,
        ecoResources:
          r.ecoResources !== null && r.ecoResources !== undefined ? Number(r.ecoResources) : null,
        researchResources:
          r.researchResources !== null && r.researchResources !== undefined
            ? Number(r.researchResources)
            : null,
        terraform_progress:
          r.terraform_progress !== null && r.terraform_progress !== undefined
            ? Number(r.terraform_progress)
            : null,
        terraform_count:
          r.terraform_count !== null && r.terraform_count !== undefined
            ? Number(r.terraform_count)
            : null,
        troops: r.troops !== null && r.troops !== undefined ? Number(r.troops) : null,
      })),
      ships: rowsToArray(shipRows as Row[]).map((r: Row) => ({
        id: Number(r.id),
        name: (r.name as string) ?? null,
        owner_id: Number(r.owner_id),
        design_id: Number(r.design_id),
        location_type: (r.location_type as string) ?? null,
        location_id: Number(r.location_id),
        dest_star_id:
          r.dest_star_id !== null && r.dest_star_id !== undefined ? Number(r.dest_star_id) : null,
        transit_progress: Number(r.transit_progress),
        origin_x: r.origin_x !== null && r.origin_x !== undefined ? Number(r.origin_x) : null,
        origin_y: r.origin_y !== null && r.origin_y !== undefined ? Number(r.origin_y) : null,
        hp: Number(r.hp),
        max_hp: Number(r.max_hp),
        is_retreating: Number(r.is_retreating),
        dispatched_this_turn: Number(r.dispatched_this_turn),
        fleet_id: r.fleet_id !== null && r.fleet_id !== undefined ? Number(r.fleet_id) : null,
        is_blockading: Number(r.is_blockading ?? 0),
      })),
      players: rowsToArray(playerRows as Row[]).map((r: Row) => ({
        id: Number(r.id),
        name: (r.name as string) ?? null,
        color: (r.color as string) ?? null,
        species: (r.species as string) ?? null,
        homeworld_name: (r.homeworld_name as string) ?? null,
        optimal_env: (r.optimal_env as string) ?? null,
        gdp: Number(r.gdp),
        research: Number(r.research),
        research_per_capita: Number(r.research_per_capita),
        research_chance: Number(r.research_chance),
        industry_per_capita: Number(r.industry_per_capita),
        pop_growth: Number(r.pop_growth),
        waste: Number(r.waste),
        additional_pop_cost: Number(r.additional_pop_cost),
        industry_cost: Number(r.industry_cost),
        waste_cost: Number(r.waste_cost),
        defense_cost: Number(r.defense_cost),
        detection_range: Number(r.detection_range),
        ship_detection_range: Number(r.ship_detection_range),
        ftl_speed: Number(r.ftl_speed),
        max_ship_range: Number(r.max_ship_range),
        empire_focus: (r.empire_focus as string) ?? null,
        can_redirect_ships: Number(r.can_redirect_ships),
        can_intercept: Number(r.can_intercept),
        colonizable_env: (r.colonizable_env as string) ?? '[]',
        terraform_level: Number(r.terraform_level),
        research_points: Number(r.research_points),
        colony_multiplier: Number(r.colony_multiplier),
        status: (r.status as string) ?? 'active',
        surrender_chance: Number(r.surrender_chance),
        xeno_friendliness: Number(r.xeno_friendliness),
        turn: Number(r.turn),
        troop_attack: Number(r.troop_attack),
        troop_factor: Number(r.troop_factor),
        troop_regeneration: Number(r.troop_regeneration ?? 0.1),
        credits: Number(r.credits ?? 0),
        credits_per_gdp: Number(r.credits_per_gdp ?? 0.5),
        trade_revenue_base: Number(r.trade_revenue_base),
        aggression_factor: Number(r.aggression_factor ?? 1.0),
        war_threshold_pp: Number(r.war_threshold_pp ?? 1000),
      })),
      ship_designs: rowsToArray(designRows as Row[]).map((r: Row) => ({
        id: Number(r.id),
        name: (r.name as string) ?? null,
        hull_size: (r.hull_size as string) ?? null,
        components: (r.components as string) ?? '[]',
        owner_id: Number(r.owner_id),
      })),
      explored_stars: rowsToArray(exploredStarsRows as Row[]).map((r: Row) => ({
        player_id: Number(r.player_id),
        star_id: Number(r.star_id),
      })),
      ship_build_queue: rowsToArray(buildQueueRows as Row[]).map((r: Row) => ({
        id: Number(r.id),
        design_id: Number(r.design_id),
        planet_id: Number(r.planet_id),
        position: Number(r.position),
        production_points_invested: Number(r.production_points_invested),
        is_trade_goods: Number(r.is_trade_goods ?? 0),
        credits_allocated: Number(r.credits_allocated ?? 0),
        is_repeat: Number(r.is_repeat ?? 0),
      })),
      player_techs: rowsToArray(playerTechsRows as Row[]).map((r: Row) => ({
        player_id: Number(r.player_id),
        tech_id: Number(r.tech_id),
      })),
      player_research_allocation: rowsToArray(researchAllocRows as Row[]).map((r: Row) => ({
        player_id: Number(r.player_id),
        industry_pct: Number(r.industry_pct),
        research_pct: Number(r.research_pct),
        defense_pct: Number(r.defense_pct),
        planetology_pct: Number(r.planetology_pct),
        propulsion_pct: Number(r.propulsion_pct),
        research_focus: (r.research_focus as string) ?? null,
        locked_categories: (r.locked_categories as string) ?? null,
        industry_progress: Number(r.industry_progress),
        research_progress: Number(r.research_progress),
        defense_progress: Number(r.defense_progress),
        planetology_progress: Number(r.planetology_progress),
        propulsion_progress: Number(r.propulsion_progress),
        current_industry_tech_level: Number(r.current_industry_tech_level),
        current_research_tech_level: Number(r.current_research_tech_level),
        current_defense_tech_level: Number(r.current_defense_tech_level),
        current_planetology_tech_level: Number(r.current_planetology_tech_level),
        current_propulsion_tech_level: Number(r.current_propulsion_tech_level),
        ground_pct: Number(r.ground_pct),
        ground_progress: Number(r.ground_progress),
      })),
    };

    return reply.send(snapshot);
  });

  // ── Import full game state ────────────────────────────────────────
  app.post('/api/import_game', async (request, reply) => {
    const body = request.body as GameSnapshot;

    if (!body || typeof body.version !== 'number') {
      return reply.status(400).send({ message: 'Invalid replay snapshot' });
    }

    // Clear runtime tables in dependency-safe order
    for (const table of RUNTIME_TABLES) {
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
          `INSERT INTO players (id, name, color, species, homeworld_name, optimal_env, gdp, research, research_per_capita, industry_per_capita, pop_growth, waste, additional_pop_cost, industry_cost, waste_cost, defense_cost, detection_range, ship_detection_range, ftl_speed, max_ship_range, empire_focus, can_redirect_ships, can_intercept, colonizable_env, terraform_level, research_points, colony_multiplier, turn, surrender_chance, xeno_friendliness, credits, credits_per_gdp, trade_revenue_base) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, (SELECT trade_revenue_base FROM species WHERE name = ?)))`,
          [
            p.name,
            p.color,
            p.species,
            p.homeworld_name,
            p.optimal_env,
            p.gdp,
            p.research,
            p.research_per_capita,
            p.industry_per_capita,
            p.pop_growth,
            p.waste,
            p.additional_pop_cost,
            p.industry_cost,
            p.waste_cost,
            p.defense_cost,
            p.detection_range,
            p.ship_detection_range,
            p.ftl_speed,
            p.max_ship_range,
            p.empire_focus,
            p.can_redirect_ships,
            p.can_intercept,
            p.colonizable_env,
            p.terraform_level,
            p.research_points,
            p.colony_multiplier,
            p.turn,
            p.surrender_chance ?? 0.2,
            p.xeno_friendliness ?? 1.0,
            p.credits ?? 0,
            p.credits_per_gdp ?? 0.5,
            p.trade_revenue_base ?? null,
            p.species,
          ]
        );
      }

      // Insert stars
      for (const s of body.stars) {
        await conn.execute(
          `INSERT INTO stars (id, name, type, x, y, defend_only_owners) VALUES (NULL, ?, ?, ?, ?, ?)`,
          [s.name, s.type, s.x, s.y, s.defend_only_owners ?? '']
        );
      }

      // Insert planets
      for (const p of body.planets) {
        await conn.execute(
          `INSERT INTO planets (id, star_id, name, environment, size, special, max_pop, owner_id, industry, population, defense, pollution, focus, lockedSliders, shipResources, defenseResources, industryResources, ecoResources, researchResources, terraform_progress, terraform_count) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            p.star_id,
            p.name,
            p.environment,
            p.size,
            p.special,
            p.max_pop,
            p.owner_id,
            p.industry,
            p.population,
            p.defense,
            p.pollution,
            p.focus,
            p.lockedSliders,
            p.shipResources,
            p.defenseResources,
            p.industryResources,
            p.ecoResources,
            p.researchResources,
            p.terraform_progress,
            p.terraform_count,
          ]
        );
      }

      // Insert ships
      for (const s of body.ships) {
        await conn.execute(
          `INSERT INTO ships (id, name, owner_id, design_id, location_type, location_id, dest_star_id, transit_progress, hp, max_hp, is_retreating, dispatched_this_turn) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            s.name,
            s.owner_id,
            s.design_id,
            s.location_type,
            s.location_id,
            s.dest_star_id,
            s.transit_progress,
            s.hp,
            s.max_hp,
            s.is_retreating,
          ]
        );
      }

      // Insert custom ship designs (skip predefined — seeded by schema)
      for (const d of body.ship_designs) {
        await conn.execute(
          `INSERT INTO ship_designs (id, name, hull_size, components, owner_id) VALUES (NULL, ?, ?, ?, ?)`,
          [d.name, d.hull_size, d.components, d.owner_id]
        );
      }

      // Insert explored_stars
      for (const e of body.explored_stars) {
        await conn.execute(`INSERT INTO explored_stars (player_id, star_id) VALUES (?, ?)`, [
          e.player_id,
          e.star_id,
        ]);
      }

      // Insert ship_build_queue
      for (const q of body.ship_build_queue) {
        await conn.execute(
          `INSERT INTO ship_build_queue (id, design_id, planet_id, position, production_points_invested, is_trade_goods, is_repeat) VALUES (NULL, ?, ?, ?, ?, ?, ?)`,
          [
            q.design_id,
            q.planet_id,
            q.position,
            q.production_points_invested,
            q.is_trade_goods ?? 0,
            q.is_repeat ?? 0,
          ]
        );
      }

      // Insert player_techs
      for (const t of body.player_techs) {
        await conn.execute(`INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)`, [
          t.player_id,
          t.tech_id,
        ]);
      }

      // Insert player_research_allocation
      for (const r of body.player_research_allocation) {
        await conn.execute(
          `INSERT INTO player_research_allocation (player_id, industry_pct, research_pct, defense_pct, planetology_pct, propulsion_pct, research_focus, locked_categories, industry_progress, research_progress, defense_progress, planetology_progress, propulsion_progress, current_industry_tech_level, current_research_tech_level, current_defense_tech_level, current_planetology_tech_level, current_propulsion_tech_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            r.player_id,
            r.industry_pct,
            r.research_pct,
            r.defense_pct,
            r.planetology_pct,
            r.propulsion_pct,
            r.research_focus,
            r.locked_categories,
            r.industry_progress,
            r.research_progress,
            r.defense_progress,
            r.planetology_progress,
            r.propulsion_progress,
            r.current_industry_tech_level,
            r.current_research_tech_level,
            r.current_defense_tech_level,
            r.current_planetology_tech_level,
            r.current_propulsion_tech_level,
          ]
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
