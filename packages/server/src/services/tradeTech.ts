import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { applyTechToPlayer } from './techEffects.js';
import {
  computeTradeStandingDelta,
  computeMeanNextLevelCost,
  standingDeltaFromCredits,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';
import { computeOpponentIncome, computeOpponentMaxLevels } from './playerStats.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';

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
  const pair = await loadDiplomaticPair(currentPlayer, opponentId, {
    requireActiveOpponent: true,
    requireDiplomacy: true,
    selfMessage: 'Cannot trade tech with yourself',
    inactiveOpponentMessage: 'Cannot trade tech with a defeated player',
  });
  if (!pair.ok) return pair;
  const { opponent } = pair.data;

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

  const playerMaxLevels = await computeOpponentMaxLevels(currentPlayer, allTechs);
  const playerMeanCost = computeMeanNextLevelCost(allTechs, playerMaxLevels);
  const oppTradeDelta = computeTradeStandingDelta(
    offeredTech.cost,
    askedTech.cost,
    oppStanding,
    playerMeanCost
  );
  const opponentEffectiveDelta = Math.max(0, oppTradeDelta);

  const execution = await withTransaction(
    pool as unknown as PoolWithTransactions,
    async (): Promise<{ ok: true } | { ok: false; credits: number }> => {
      if (creditsSpent > 0) {
        const spend = await PlayersRepo.trySpendCredits(currentPlayer, creditsSpent);
        if (!spend.ok) return { ok: false, credits: spend.credits };
        await PlayersRepo.adjustCredits(opponentId, creditsSpent);
      }
      await PlayerTechsRepo.addTech(currentPlayer, techIdWanted);
      await PlayerTechsRepo.addTech(opponentId, techIdOffered);
      await DiplomaticStatesRepo.markTechShared(currentPlayer, opponentId, techIdWanted);
      await DiplomaticStatesRepo.markTechShared(currentPlayer, opponentId, techIdOffered);
      await DiplomaticStatesRepo.modifyStanding(currentPlayer, opponentId, effectiveDelta);
      if (opponentEffectiveDelta > 0) {
        await DiplomaticStatesRepo.modifyStanding(
          opponentId,
          currentPlayer,
          opponentEffectiveDelta
        );
      }
      return { ok: true };
    }
  );
  if (!execution.ok) {
    return fail(
      400,
      `Insufficient credits: need ${creditsSpent}, have ${execution.credits.toFixed(1)}`
    );
  }

  const wantedTech = allTechs.find((t) => t.id === techIdWanted);
  const offeredTechDef = allTechs.find((t) => t.id === techIdOffered);
  if (wantedTech) await applyTechToPlayer(currentPlayer, wantedTech);
  if (offeredTechDef) await applyTechToPlayer(opponentId, offeredTechDef);

  return ok({
    accepted: true,
    techRequested: askedTech.name,
    techOffered: offeredTech.name,
    standingDelta: effectiveDelta,
    opponentStandingDelta: opponentEffectiveDelta,
    creditsSpent,
  });
}
