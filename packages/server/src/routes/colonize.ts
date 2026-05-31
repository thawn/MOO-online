import type { FastifyInstance } from 'fastify';
import { designHasColonyBase, isEnvironmentColonizable, isPlayerBlockadedAtStar } from '@mooo/shared';
import type { ColonizeRequest, ColonizeResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { computeTechBonuses } from '@mooo/shared';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function colonizeRoute(app: FastifyInstance) {
  app.post<{ Body: ColonizeRequest }>('/api/colonize', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_id, planet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || ship_id <= 0) {
      return reply.status(400).send({ message: 'ship_id is required' });
    }
    if (!Number.isInteger(planet_id) || planet_id <= 0) {
      return reply.status(400).send({ message: 'planet_id is required' });
    }

    // Verify ship ownership
    const ship = await ShipsRepo.getById(ship_id);
    if (!ship) {
      return reply.status(404).send({ message: `Ship ${ship_id} not found` });
    }
    if (ship.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: `Ship ${ship_id} does not belong to player ${currentPlayer}` });
    }

    // Ship must not be in transit
    if (ship.location_type === 'transit') {
      return reply.status(400).send({ message: 'Cannot colonize while ship is in FTL transit' });
    }

    // Verify planet exists and is uncolonized
    const planet = await PlanetsRepo.getById(planet_id);
    if (!planet) {
      return reply.status(404).send({ message: `Planet ${planet_id} not found` });
    }
    if (planet.owner_id !== null) {
      return reply.status(400).send({ message: 'Planet is already colonized' });
    }

    // Ship must have a colony base component
    const design = await ShipDesignsRepo.getById(ship.design_id);
    if (!design) {
      return reply.status(400).send({ message: 'Ship design not found' });
    }
    if (!designHasColonyBase(design)) {
      return reply.status(400).send({ message: 'Cannot colonize — ship does not have a colony base' });
    }

    // Check if the player can colonize this planet's environment
    const player = await PlayersRepo.getById(currentPlayer);
    if (!player) {
      return reply.status(404).send({ message: `Player ${currentPlayer} not found` });
    }
    if (!isEnvironmentColonizable(planet.environment, player)) {
      return reply.status(400).send({ message: `Cannot colonize environment '${planet.environment}'` });
    }

    // Ship must be at the planet's star (or at the planet itself)
    const shipAtStar =
      (ship.location_type === 'star' && ship.location_id === planet.star_id) ||
      (ship.location_type === 'planet' && ship.location_id === planet_id);
    if (!shipAtStar) {
      return reply.status(400).send({ message: 'Ship is not at the planet\'s star system' });
    }

    // Check for opponent blockade at the target star
    const componentConfigs = await GameConfigRepo.getShipComponents();
    const allShips = await ShipsRepo.getAll();
    // Enrich ships with designs for attack calculation
    const allDesigns = await import('../db/repositories/ShipDesignsRepo.js').then(
      (m) => m.ShipDesignsRepo.getAll(),
    );
    const designsById = new Map(allDesigns.map((d) => [d.id, d]));
    const enrichedShips = allShips.map((s) => ({
      ...s,
      design: designsById.get(s.design_id),
    }));
    if (isPlayerBlockadedAtStar(enrichedShips, planet.star_id, currentPlayer, componentConfigs)) {
      return reply.status(403).send({
        message: 'Cannot colonize — this star system is under enemy blockade',
      });
    }
    const { designColonyBasePop } = await import('@mooo/shared');
    const playerTechs = await PlayerTechsRepo.getPlayerTechs(currentPlayer);
    const allTechs = await TechRepo.getAll();
    const techBonuses = computeTechBonuses(allTechs.filter((t) => playerTechs.includes(t.id)));
    const effectiveColonyMult = (player.colony_multiplier ?? 1) * (techBonuses['colony_multiplier'] ?? 1);
    const { pop: colonizePop, factories: colonizeFactories } = designColonyBasePop(componentConfigs, effectiveColonyMult);

    // Colonize: claim planet, seed population and factories, consume the colony ship
    await PlanetsRepo.update({
      ...planet,
      owner_id: currentPlayer,
      population: colonizePop,
      industry: colonizeFactories,
    });
    await ShipsRepo.deleteById(ship_id);

    const response: ColonizeResponse = { message: 'Planet colonized successfully' };
    return reply.send(response);
  });
}
