import type { FastifyInstance } from 'fastify';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { applyTurnForPlayer } from '@mooo/shared';
import { buildGameStateResponse } from './gameStateHelper.js';

export async function nextTurnRoute(app: FastifyInstance) {
  app.post<{ Body: { currentPlayer: number } }>('/api/next_turn', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    // Apply turn for every player
    const players = await PlayersRepo.getAll();
    const planetSpecials = await GameConfigRepo.getPlanetSpecialBonuses();

    for (const player of players) {
      const planets = await PlanetsRepo.getByOwner(player.id);
      const { planets: updatedPlanets } = applyTurnForPlayer(planets, player, planetSpecials);
      await PlanetsRepo.updateMany(updatedPlanets);
    }

    const data = await buildGameStateResponse(currentPlayer);
    return reply.send(data);
  });
}
