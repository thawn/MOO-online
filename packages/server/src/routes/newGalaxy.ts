import type { FastifyInstance } from 'fastify';
import { generateGalaxy } from '../galaxy/generator.js';
import { generateCombatArena } from '../galaxy/combatArena.js';
import { buildGameStateResponse } from './gameStateHelper.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { isValidGalaxyAge } from '../galaxy/galaxyHelpers.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { pool } from '../db/connection.js';
import { computeShipHP, CATEGORY_CONFIG } from '@mooo/shared';
import {
  MAX_STARS,
  MIN_PLAYERS,
  MAX_COMBAT_PLAYERS,
  MIN_AVG_PLANETS,
  MAX_AVG_PLANETS,
  MIN_STARS_PER_PLAYER,
} from '@mooo/shared';

export async function newGalaxyRoute(app: FastifyInstance) {
  app.post<{
    Body: {
      num_stars?: number;
      num_players?: number;
      currentPlayer: number;
      species_names?: string[];
      galaxy_age?: string;
      avg_planets_per_star?: number;
      mode?: string;
    };
  }>('/api/new_galaxy', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const {
      num_stars = 60,
      num_players = 8,
      currentPlayer,
      species_names,
      galaxy_age = 'average',
      avg_planets_per_star = 5,
      mode,
    } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    if (!isValidGalaxyAge(galaxy_age)) {
      return reply.status(400).send({ message: `galaxy_age must be one of: young, average, old` });
    }

    const avgPlanets = Math.max(
      MIN_AVG_PLANETS,
      Math.min(MAX_AVG_PLANETS, Number(avg_planets_per_star) || 5)
    );

    const isCombatArena = mode === 'combat_arena';

    let players: number;
    let stars: number;

    let firstPlayerId: number;
    if (isCombatArena) {
      players = Math.max(
        MIN_PLAYERS,
        Math.min(MAX_COMBAT_PLAYERS, Math.floor(Number(num_players) || 2))
      );
      stars = 1;
      if (species_names && (!Array.isArray(species_names) || species_names.length !== players)) {
        return reply.status(400).send({
          message: `species_names must contain exactly ${players} entries`,
        });
      }
      if (species_names && species_names.some((s) => typeof s !== 'string' || s.trim() === '')) {
        return reply.status(400).send({
          message: 'species_names entries must be non-empty strings',
        });
      }
      firstPlayerId = await generateCombatArena(players, species_names);
    } else {
      const rawStars = Math.min(MAX_STARS, Math.floor(Number(num_stars) || 50));
      const maxPlayers = Math.max(MIN_PLAYERS, Math.floor(rawStars / 5));
      players = Math.max(
        MIN_PLAYERS,
        Math.min(maxPlayers, Math.floor(Number(num_players) || maxPlayers))
      );
      if (species_names && (!Array.isArray(species_names) || species_names.length !== players)) {
        return reply.status(400).send({
          message: `species_names must contain exactly ${players} entries`,
        });
      }
      if (species_names && species_names.some((s) => typeof s !== 'string' || s.trim() === '')) {
        return reply.status(400).send({
          message: 'species_names entries must be non-empty strings',
        });
      }
      const min_stars = players * MIN_STARS_PER_PLAYER;
      stars = Math.max(min_stars, rawStars);
      firstPlayerId = await generateGalaxy(
        stars,
        players,
        species_names,
        undefined,
        galaxy_age,
        avgPlanets
      );
    }

    // Grant 1 defense to every homeworld (standard galaxy only)
    if (!isCombatArena) {
      const allPlayersForDefense = await PlayersRepo.getAll();
      for (const player of allPlayersForDefense) {
        const homePlanets = await PlanetsRepo.getByOwner(player.id);
        for (const p of homePlanets) {
          await PlanetsRepo.updateColumn(p.id, 'defense', 1);
        }
      }
    }

    // Combat arena: all players start at war with each other
    if (isCombatArena) {
      const allPlayers = await PlayersRepo.getAll();
      for (const p of allPlayers) {
        for (const o of allPlayers) {
          if (p.id !== o.id) {
            await DiplomaticStatesRepo.set(p.id, o.id, 'war', 0, 0);
          }
        }
      }
    }

    // Initialize research allocation for all players.
    // Start researching level 1 techs for each category.
    const allPlayersInit = await PlayersRepo.getAll();
    for (const pid of allPlayersInit) {
      await PlayerResearchAllocationRepo.ensureExists(pid.id);
      const cats = ['industry', 'research', 'defense', 'planetology', 'propulsion'] as const;
      for (const cat of cats) {
        const cfg = CATEGORY_CONFIG[cat];
        await pool.execute(
          `UPDATE player_research_allocation SET ${cfg.currentKey} = 1 WHERE player_id = ?`,
          [pid.id]
        );
      }
    }

    // Copy default designs to every player
    for (const player of allPlayersInit) {
      await ShipDesignsRepo.copyDefaultsForPlayer(player.id);
    }

    // Spawn starting ships per player
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);

    if (isCombatArena) {
      // Combat arena fleet: 2 Destroyers + 1 Crusader + 5 Interstellar Troop Transports
      for (const player of allPlayersInit) {
        const playerDesigns = await ShipDesignsRepo.getForPlayer(player.id);
        const destroyerDesign = playerDesigns.find((d) => d.name === 'Destroyer');
        const crusaderDesign = playerDesigns.find((d) => d.name === 'Crusader');
        const troopTransportDesign = playerDesigns.find(
          (d) => d.name === 'Interstellar Troop Transport'
        );
        const homePlanets = await PlanetsRepo.getByOwner(player.id);
        if (homePlanets.length === 0) continue;
        const starId = homePlanets[0].star_id;

        if (destroyerDesign) {
          const maxHp = computeShipHP(
            destroyerDesign.hull_size,
            destroyerDesign.components,
            hullConfigs,
            componentConfigs
          );
          for (let i = 0; i < 2; i++) {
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
        }
        if (crusaderDesign) {
          const maxHp = computeShipHP(
            crusaderDesign.hull_size,
            crusaderDesign.components,
            hullConfigs,
            componentConfigs
          );
          await ShipsRepo.insert({
            name: 'Crusader',
            owner_id: player.id,
            design_id: crusaderDesign.id,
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
          for (let i = 0; i < 5; i++) {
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
    } else {
      // Standard galaxy: 2 Scouts + 1 Colony Ship per player
      for (const player of allPlayersInit) {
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
    }

    const data = await buildGameStateResponse(firstPlayerId);
    return reply.send(data);
  });
}
