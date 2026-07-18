import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { standingDeltaFromTech, computeMeanNextLevelCost } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import type { PlayerMaxTechLevels } from '@mooo/shared';
import { ok, fail } from './types.js';

export async function shareTech(
  currentPlayer: number,
  opponentId: number,
  techId: number
): Promise<ServiceResult<{ techName: string; standingDelta: number }>> {
  const player = await PlayersRepo.getById(currentPlayer);
  if (!player) {
    return fail(404, 'Player not found');
  }

  const opponent = await PlayersRepo.getById(opponentId);
  if (!opponent) {
    return fail(404, 'Opponent not found');
  }

  if (opponent.status !== 'active') {
    return fail(400, 'Cannot share tech with a defeated player');
  }

  // Verify the tech exists
  const tech = await TechRepo.getById(techId);
  if (!tech) {
    return fail(404, 'Tech not found');
  }

  // Verify the player owns this tech
  const playerTechs = await PlayerTechsRepo.getPlayerTechs(currentPlayer);
  if (!playerTechs.includes(techId)) {
    return fail(403, 'You do not own this technology');
  }

  // Verify the tech hasn't been shared in either direction
  const alreadyShared = await DiplomaticStatesRepo.hasSharedTech(currentPlayer, opponentId, techId);
  if (alreadyShared) {
    return fail(400, 'This technology has already been shared');
  }

  // Verify the recipient doesn't already have it
  const opponentTechs = await PlayerTechsRepo.getPlayerTechs(opponentId);
  if (opponentTechs.includes(techId)) {
    return fail(400, 'Opponent already has this technology');
  }

  // Compute opponent max levels and mean research cost
  const allTechs = await TechRepo.getAll();
  const opponentResolved = allTechs.filter((t) => opponentTechs.includes(t.id));
  const maxLevels: PlayerMaxTechLevels = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
  };
  for (const t of opponentResolved) {
    maxLevels[t.category] = Math.max(maxLevels[t.category], t.level);
  }
  const meanCost = computeMeanNextLevelCost(allTechs, maxLevels);

  // Grant tech to recipient
  await PlayerTechsRepo.addTech(opponentId, techId);

  // Mark as shared
  await DiplomaticStatesRepo.markTechShared(currentPlayer, opponentId, techId);

  // Update standing
  const delta = standingDeltaFromTech(tech.cost, meanCost);
  await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, delta);
  await TreatiesRepo.setStandingImprovedTurn(currentPlayer, opponentId, (player.turn ?? 0) + 1);

  return ok({ techName: tech.name, standingDelta: delta });
}
