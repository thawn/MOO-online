import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import {
  computeTradeStandingDelta,
  computeMeanNextLevelCost,
  standingDeltaFromCredits,
  computeTechBonuses,
  computeTotalCreditGeneration,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import type { PlayerMaxTechLevels } from '@mooo/shared';
import { ok, fail } from './types.js';

/** Compute opponent's total credit income per turn from their planets. */
async function computeOpponentIncome(
  opponentId: number,
  opponent: import('@mooo/shared').Player
): Promise<number> {
  const [planets, planetSpecials, opponentTechIds, allTechs] = await Promise.all([
    PlanetsRepo.getByOwner(opponentId),
    GameConfigRepo.getPlanetSpecialBonuses(),
    PlayerTechsRepo.getPlayerTechs(opponentId),
    TechRepo.getAll(),
  ]);
  if (planets.length === 0) return 0;
  const opponentTechs = allTechs.filter((t) => opponentTechIds.includes(t.id));
  const techBonuses = computeTechBonuses(opponentTechs);
  return computeTotalCreditGeneration(planets, opponent, planetSpecials, techBonuses);
}

/** Compute opponent max tech levels per category from their tech IDs. */
async function computeOpponentMaxLevels(
  opponentId: number,
  allTechs: import('@mooo/shared').Tech[]
): Promise<PlayerMaxTechLevels> {
  const opponentTechIds = await PlayerTechsRepo.getPlayerTechs(opponentId);
  const opponentTechs = allTechs.filter((t) => opponentTechIds.includes(t.id));
  const maxLevels: PlayerMaxTechLevels = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
  };
  for (const t of opponentTechs) {
    maxLevels[t.category] = Math.max(maxLevels[t.category], t.level);
  }
  return maxLevels;
}

export async function tradeTech(
  currentPlayer: number,
  opponentId: number,
  techIdWanted: number,
  techIdOffered: number,
  creditAmount: number
): Promise<
  ServiceResult<{
    accepted: boolean;
    techRequested: string;
    techOffered: string;
    standingDelta: number;
    opponentStandingDelta: number;
    creditsSpent: number;
    minCreditsNeeded?: number;
  }>
> {
  const player = await PlayersRepo.getById(currentPlayer);
  if (!player) {
    return fail(404, 'Player not found');
  }

  const opponent = await PlayersRepo.getById(opponentId);
  if (!opponent) {
    return fail(404, 'Opponent not found');
  }

  if (opponent.status !== 'active') {
    return fail(400, 'Cannot trade tech with a defeated player');
  }

  // Check not at war (either direction)
  const [myStanding, oppStanding] = await Promise.all([
    DiplomaticStatesRepo.getStanding(currentPlayer, opponentId),
    DiplomaticStatesRepo.getStanding(opponentId, currentPlayer),
  ]);
  if (myStanding < -30 || oppStanding < -30) {
    return fail(400, 'Cannot trade technology while at war');
  }

  if (creditAmount < 0) {
    return fail(400, 'Credit amount must be non-negative');
  }

  // Verify techs exist
  const [allTechs, askedTech, offeredTech] = await Promise.all([
    TechRepo.getAll(),
    TechRepo.getById(techIdWanted),
    TechRepo.getById(techIdOffered),
  ]);

  if (!askedTech) {
    return fail(404, 'Tech requested not found');
  }
  if (!offeredTech) {
    return fail(404, 'Tech offered not found');
  }
  if (techIdWanted === techIdOffered) {
    return fail(400, 'Cannot trade a tech for itself');
  }

  // Verify ownership
  const [playerTechs, opponentTechs] = await Promise.all([
    PlayerTechsRepo.getPlayerTechs(currentPlayer),
    PlayerTechsRepo.getPlayerTechs(opponentId),
  ]);

  if (!opponentTechs.includes(techIdWanted)) {
    return fail(403, 'Opponent does not own the requested technology');
  }
  if (!playerTechs.includes(techIdOffered)) {
    return fail(403, 'You do not own the technology you are offering');
  }
  if (playerTechs.includes(techIdWanted)) {
    return fail(400, 'You already own the requested technology');
  }
  if (opponentTechs.includes(techIdOffered)) {
    return fail(400, 'Opponent already owns the technology you are offering');
  }

  // Verify not already shared
  const askedShared = await DiplomaticStatesRepo.hasSharedTech(
    currentPlayer,
    opponentId,
    techIdWanted
  );
  if (askedShared) {
    return fail(400, 'The requested technology has already been shared');
  }
  const offeredShared = await DiplomaticStatesRepo.hasSharedTech(
    currentPlayer,
    opponentId,
    techIdOffered
  );
  if (offeredShared) {
    return fail(400, 'The technology you are offering has already been shared');
  }

  // Compute trade standing delta
  const maxLevels = await computeOpponentMaxLevels(opponentId, allTechs);
  const meanCost = computeMeanNextLevelCost(allTechs, maxLevels);
  const tradeDelta = computeTradeStandingDelta(
    askedTech.cost,
    offeredTech.cost,
    myStanding,
    meanCost
  );

  // If trade delta is negative, compute credit sweetener needed
  const maxCredits = Math.floor(askedTech.cost / 2);
  if (creditAmount > maxCredits) {
    return fail(400, `Maximum credit sweetener is ${maxCredits} (half of requested tech cost)`);
  }

  let effectiveDelta = tradeDelta;
  let creditsSpent = 0;

  if (tradeDelta < 0 && creditAmount > 0) {
    const opponentIncome = await computeOpponentIncome(opponentId, opponent);
    const creditDelta = standingDeltaFromCredits(creditAmount, opponentIncome);
    effectiveDelta = tradeDelta + creditDelta;
    creditsSpent = creditAmount;
  }

  if (effectiveDelta < 0) {
    // Compute minimum credits needed
    const opponentIncome = await computeOpponentIncome(opponentId, opponent);
    if (opponentIncome <= 0) {
      return ok({
        accepted: false,
        techRequested: askedTech.name,
        techOffered: offeredTech.name,
        standingDelta: tradeDelta,
        opponentStandingDelta: 0,
        creditsSpent: 0,
        minCreditsNeeded: Infinity,
      });
    }
    const neededDelta = Math.abs(tradeDelta) + 1;
    // standingDeltaFromCredits = min(10, round(amount / income * 2))
    // So amount = ceil(neededDelta / 2 * income)
    const minCredits = Math.ceil((neededDelta / 2) * opponentIncome);
    return ok({
      accepted: false,
      techRequested: askedTech.name,
      techOffered: offeredTech.name,
      standingDelta: tradeDelta,
      opponentStandingDelta: 0,
      creditsSpent: 0,
      minCreditsNeeded: Math.min(minCredits, maxCredits),
    });
  }

  // Trade accepted — execute

  // Transfer credits if any
  if (creditsSpent > 0) {
    if ((player.credits ?? 0) < creditsSpent) {
      return fail(
        400,
        `Insufficient credits: need ${creditsSpent}, have ${(player.credits ?? 0).toFixed(1)}`
      );
    }
    await PlayersRepo.updateColumnForOwner(
      currentPlayer,
      currentPlayer,
      'credits',
      (player.credits ?? 0) - creditsSpent
    );
    await PlayersRepo.updateColumnForOwner(
      opponentId,
      opponentId,
      'credits',
      (opponent.credits ?? 0) + creditsSpent
    );
  }

  // Grant each player the other's tech
  await PlayerTechsRepo.addTech(currentPlayer, techIdWanted);
  await PlayerTechsRepo.addTech(opponentId, techIdOffered);

  // Mark both as shared
  await DiplomaticStatesRepo.markTechShared(currentPlayer, opponentId, techIdWanted);
  await DiplomaticStatesRepo.markTechShared(currentPlayer, opponentId, techIdOffered);

  // Apply standing delta for initiator
  await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, effectiveDelta);

  // Compute and apply opponent's standing delta (from opponent's perspective)
  const playerMaxLevels = await computeOpponentMaxLevels(currentPlayer, allTechs);
  const playerMeanCost = computeMeanNextLevelCost(allTechs, playerMaxLevels);
  const oppTradeDelta = computeTradeStandingDelta(
    offeredTech.cost,
    askedTech.cost,
    oppStanding,
    playerMeanCost
  );
  const opponentEffectiveDelta = Math.max(0, oppTradeDelta);
  if (opponentEffectiveDelta > 0) {
    await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayer, opponentEffectiveDelta);
  }

  return ok({
    accepted: true,
    techRequested: askedTech.name,
    techOffered: offeredTech.name,
    standingDelta: effectiveDelta,
    opponentStandingDelta: opponentEffectiveDelta,
    creditsSpent,
  });
}
