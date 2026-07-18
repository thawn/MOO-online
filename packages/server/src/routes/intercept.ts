import type { FastifyInstance } from 'fastify';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { stateFromStanding } from '@mooo/shared';
import { canIntercept, isWithinInterceptRange, resolveInterception } from '@mooo/shared';
import type { InterceptRequest, InterceptResponse } from '@mooo/shared';

export async function interceptRoute(app: FastifyInstance) {
  app.post<{ Body: InterceptRequest }>('/api/intercept', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }

    const { currentPlayer, ship_id, target_ship_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || !Number.isInteger(target_ship_id)) {
      return reply.status(400).send({ message: 'ship_id and target_ship_id are required' });
    }

    const [stars, allShips, componentConfigs, allDesigns] = await Promise.all([
      StarsRepo.getAll(),
      ShipsRepo.getAll(),
      GameConfigRepo.getShipComponents(),
      ShipDesignsRepo.getAll(),
    ]);

    const starsById = new Map(stars.map((s) => [s.id, s]));
    const designsById = new Map(allDesigns.map((d) => [d.id, d]));

    const interceptor = allShips.find((s) => s.id === ship_id);
    const target = allShips.find((s) => s.id === target_ship_id);

    if (!interceptor) {
      return reply.status(400).send({ message: 'Interceptor ship not found' });
    }
    if (!target) {
      return reply.status(400).send({ message: 'Target ship not found' });
    }
    if (interceptor.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'You do not own the interceptor ship' });
    }
    if (target.owner_id === currentPlayer) {
      return reply.status(400).send({ message: 'Cannot intercept your own ships' });
    }
    if (interceptor.fleet_id != null && target.fleet_id === interceptor.fleet_id) {
      return reply.status(400).send({ message: 'Cannot intercept your own fleet' });
    }
    if (target.location_type !== 'transit') {
      return reply.status(400).send({ message: 'Target is not in FTL transit' });
    }

    const playerTechs = await PlayerTechsRepo.getPlayerTechs(currentPlayer);
    const allTechs = await TechRepo.getAll();
    const interceptTech = allTechs.find((t) => t.name === 'FTL Interception');
    if (!interceptTech || !playerTechs.includes(interceptTech.id)) {
      return reply.status(403).send({ message: 'FTL Interception technology not researched' });
    }

    const interceptorWithDesign = {
      ...interceptor,
      design: designsById.get(interceptor.design_id),
    };

    if (!canIntercept(interceptorWithDesign, componentConfigs)) {
      return reply
        .status(400)
        .send({ message: 'Interceptor ship must have FTL drive and weapons' });
    }

    const player = await PlayersRepo.getById(currentPlayer);
    if (!player) {
      return reply.status(400).send({ message: 'Player not found' });
    }

    if (
      !isWithinInterceptRange(
        interceptorWithDesign,
        target,
        stars,
        player.detection_range,
        player.ship_detection_range
      )
    ) {
      return reply.status(400).send({ message: 'Target ship is out of interception range' });
    }

    const targetPlayer = await PlayersRepo.getById(target.owner_id);

    // Log warning if interceptor is not at war with target
    const treaty = await TreatiesRepo.getPlayerTreaty(currentPlayer, target.owner_id);
    const standing = await DiplomaticStatesRepo.getStanding(target.owner_id, currentPlayer);
    const isAtWar = treaty?.treatyType === 'war' || stateFromStanding(standing) === 'war';
    if (!isAtWar) {
      request.log.warn(
        {
          interceptor: currentPlayer,
          targetOwner: target.owner_id,
          interceptorShip: interceptor.id,
          targetShip: target.id,
          isAtWar,
        },
        'Player intercepting ship without being at war'
      );
    }

    const result = resolveInterception(
      interceptorWithDesign,
      target,
      componentConfigs,
      starsById,
      targetPlayer?.name ?? 'Unknown',
      player.name,
      currentPlayer
    );

    // Update interceptor position (moved to intercept location)
    await ShipsRepo.update(result.interceptorShip);

    // Force target out of transit
    await ShipsRepo.update(result.targetShip);

    // Handle destroyed ships
    const atkAlive = result.battleResult.attackerSurvivors.some((s) => s.hp > 0);
    const defAlive = result.battleResult.defenderSurvivors.some((s) => s.hp > 0);

    if (atkAlive) {
      const survHp = result.battleResult.attackerSurvivors.find((s) => s.hp > 0);
      if (survHp) {
        await ShipsRepo.updateColumn(interceptor.id, 'hp', survHp.hp);
      }
    } else {
      await ShipsRepo.deleteById(interceptor.id);
    }

    if (defAlive) {
      const survHp = result.battleResult.defenderSurvivors.find((s) => s.hp > 0);
      if (survHp) {
        await ShipsRepo.updateColumn(target.id, 'hp', survHp.hp);
      }
    } else {
      await ShipsRepo.deleteById(target.id);
    }

    const response: InterceptResponse = {
      message: 'Interception resolved',
      battle: result.battleResult,
    };

    return reply.send(response);
  });
}
