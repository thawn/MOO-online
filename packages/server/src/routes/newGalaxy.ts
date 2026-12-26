import type { FastifyInstance } from 'fastify';
import { generateGalaxy } from '../galaxy/generator.js';
import { generateCombatArena } from '../galaxy/combatArena.js';
import { buildGameStateResponse } from '../services/gameState.js';
import { initializeGalaxyPlayers } from '../services/galaxySetup.js';
import { isValidGalaxyAge } from '../galaxy/galaxyHelpers.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import {
  MAX_STARS,
  MIN_PLAYERS,
  MAX_COMBAT_PLAYERS,
  MIN_AVG_PLANETS,
  MAX_AVG_PLANETS,
  MIN_STARS_PER_PLAYER,
} from '@mooo/shared';
import { isPlayerControlOption, type PlayerControlOption } from '@mooo/shared';
import { sendValidationError, validateBody, validatePositiveInt } from './helpers.js';

export async function newGalaxyRoute(app: FastifyInstance) {
  app.post<{
    Body: {
      num_stars?: number;
      num_players?: number;
      currentPlayer: number;
      species_names?: string[];
      difficulties?: string[];
      galaxy_age?: string;
      avg_planets_per_star?: number;
      mode?: string;
    };
  }>('/api/new_galaxy', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const {
      num_stars = 60,
      num_players = 8,
      species_names,
      difficulties,
      galaxy_age = 'average',
      avg_planets_per_star = 5,
      mode,
    } = body.value;

    const galaxyAge = String(galaxy_age);
    if (!isValidGalaxyAge(galaxyAge)) {
      return reply.status(400).send({ message: `galaxy_age must be one of: young, average, old` });
    }

    if (
      species_names !== undefined &&
      (!Array.isArray(species_names) ||
        species_names.some((s) => typeof s !== 'string' || s.trim() === ''))
    ) {
      return reply.status(400).send({
        message: 'species_names entries must be non-empty strings',
      });
    }

    const avgPlanets = Math.max(
      MIN_AVG_PLANETS,
      Math.min(MAX_AVG_PLANETS, Number(avg_planets_per_star) || 5)
    );
    const isCombatArena = mode === 'combat_arena';
    const isAdvancedEmpire = mode === 'advanced_empire';

    let players: number;
    let stars: number;
    if (isCombatArena) {
      players = Math.max(
        MIN_PLAYERS,
        Math.min(MAX_COMBAT_PLAYERS, Math.floor(Number(num_players) || 2))
      );
      stars = 1;
    } else {
      const rawStars = Math.min(MAX_STARS, Math.floor(Number(num_stars) || 50));
      const maxPlayers = Math.max(MIN_PLAYERS, Math.floor(rawStars / 5));
      players = Math.max(
        MIN_PLAYERS,
        Math.min(maxPlayers, Math.floor(Number(num_players) || maxPlayers))
      );
      stars = Math.max(players * MIN_STARS_PER_PLAYER, rawStars);
    }

    if (species_names && species_names.length !== players) {
      return reply.status(400).send({
        message: `species_names must contain exactly ${players} entries`,
      });
    }

    if (
      difficulties !== undefined &&
      (!Array.isArray(difficulties) ||
        difficulties.some((d) => typeof d !== 'string' || !isPlayerControlOption(d)))
    ) {
      return reply.status(400).send({
        message: 'difficulties entries must be one of: human, easy, medium, hard, impossible',
      });
    }

    if (difficulties && difficulties.length !== players) {
      return reply.status(400).send({
        message: `difficulties must contain exactly ${players} entries`,
      });
    }

    const firstPlayerId = isCombatArena
      ? await generateCombatArena(players, species_names)
      : isAdvancedEmpire
        ? await generateGalaxy(stars, players, species_names, undefined, galaxyAge, avgPlanets, {
            mode: 'advanced_empire',
          })
        : await generateGalaxy(stars, players, species_names, undefined, galaxyAge, avgPlanets);

    const allPlayers = await PlayersRepo.getAll();
    if (difficulties) {
      const orderedPlayers = [...allPlayers].sort((a, b) => a.id - b.id);
      for (let i = 0; i < orderedPlayers.length; i++) {
        await PlayersRepo.setAiDifficulty(
          orderedPlayers[i].id,
          difficulties[i] as PlayerControlOption
        );
      }
    }
    await initializeGalaxyPlayers(allPlayers, {
      combatArena: isCombatArena,
      advancedEmpire: isAdvancedEmpire,
      grantDefense: !isCombatArena,
    });

    if (isCombatArena) {
      for (const p of allPlayers) {
        for (const o of allPlayers) {
          if (p.id !== o.id) {
            await TreatiesRepo.createOrReplace(p.id, o.id, 'war', 1, 1);
          }
        }
      }
    }

    const data = await buildGameStateResponse(firstPlayerId);
    return reply.send(data);
  });
}
