import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import {
  computeTributeStandingSplit,
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  round2,
} from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { loadShipViewContext } from './shipView.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { computeOpponentIncome } from './playerStats.js';

const MAX_DURATION = 10;
const MIN_DURATION = 1;

export async function offerTribute(
  currentPlayer: number,
  opponentId: number,
  amountPerTurn: number,
  duration: number
): Promise<
  ServiceResult<{
    immediateStandingDelta: number;
    perTurnStandingDelta: number;
    perTurnCredits: number;
    duration: number;
    perTurnRemainder: number;
  }>
> {
  if (!Number.isInteger(amountPerTurn) || amountPerTurn <= 0) {
    return fail(400, 'Amount per turn must be a positive integer');
  }
  if (!Number.isInteger(duration) || duration < MIN_DURATION || duration > MAX_DURATION) {
    return fail(400, `Duration must be between ${MIN_DURATION} and ${MAX_DURATION} turns`);
  }

  const pair = await loadDiplomaticPair(currentPlayer, opponentId, {
    requireActiveOpponent: true,
    requireDiplomacy: true,
    selfMessage: 'Cannot offer tribute to yourself',
    inactiveOpponentMessage: 'Cannot offer tribute to a defeated player',
  });
  if (!pair.ok) return pair;
  const { player, opponent } = pair.data;

  // No existing tribute for this pair (either direction)
  const existing = await TributesRepo.get(currentPlayer, opponentId);
  if (existing) {
    return fail(400, 'You already have an active tribute agreement with this player');
  }
  const reverseExisting = await TributesRepo.get(opponentId, currentPlayer);
  if (reverseExisting) {
    return fail(400, 'This player already has an active tribute agreement with you');
  }

  // Cap: amount per turn <= 100% of net credits income (credit generation - ship upkeep)
  const config = await loadConfigSnapshot();
  const view = await loadShipViewContext();
  const [playerPlanets, allPlanets, playerShips, playerTechIds] = await Promise.all([
    PlanetsRepo.getByOwner(currentPlayer),
    PlanetsRepo.getAll(),
    ShipsRepo.getByOwner(currentPlayer),
    PlayerTechsRepo.getPlayerTechs(currentPlayer),
  ]);
  const allDesigns = view.designs;
  const hullConfigs = config.hullConfigs;
  const componentConfigs = config.componentConfigs;
  const allTechs = config.allTechs;
  const planetSpecials = config.planetSpecials;
  const playerTechs = allTechs.filter((t) => playerTechIds.includes(t.id));
  const techBonuses = computeTechBonuses(playerTechs);
  const creditIncome = computeTotalCreditGeneration(
    playerPlanets,
    player,
    planetSpecials,
    techBonuses
  );
  const ownedPlanetIds = new Set(playerPlanets.map((p) => p.id));
  const ownedStarIds = new Set(playerPlanets.map((p) => p.star_id));
  const opponentStarIds = new Set(
    allPlanets
      .filter((p) => p.owner_id !== null && p.owner_id !== currentPlayer)
      .map((p) => p.star_id)
  );
  const allDesignsMap = new Map(allDesigns.map((d) => [d.id, d]));
  const shipsWithDesign = playerShips.map((s) => ({
    ...s,
    design: allDesignsMap.get(s.design_id),
  }));
  const upkeepCost = computeTotalUpkeep(
    shipsWithDesign as Array<
      import('@mooo/shared').Ship & { design?: import('@mooo/shared').ShipDesign }
    >,
    ownedPlanetIds,
    ownedStarIds,
    opponentStarIds,
    hullConfigs,
    componentConfigs
  );
  const netIncome = creditIncome - upkeepCost;
  const maxAllowable = Math.max(1, Math.floor(netIncome));
  if (amountPerTurn > maxAllowable) {
    return fail(
      400,
      `Maximum per-turn amount is ${maxAllowable} credits (100% of your net income)`
    );
  }

  // Compute standing split
  const opponentIncome = await computeOpponentIncome(opponentId, opponent, config);
  const { totalDelta, immediateDelta, perTurnDelta } = computeTributeStandingSplit(
    amountPerTurn,
    duration,
    opponentIncome
  );
  const perTurnRemainder = round2(totalDelta - immediateDelta - perTurnDelta * duration);

  const totalCost = amountPerTurn * duration;
  const createdTurn = (player.turn ?? 0) + 1;
  const outcome = await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    const spend = await PlayersRepo.trySpendCredits(currentPlayer, totalCost);
    if (!spend.ok) return spend;
    await PlayersRepo.adjustCredits(opponentId, amountPerTurn);
    if (immediateDelta !== 0) {
      await DiplomaticStatesRepo.modifyStanding(opponentId, currentPlayer, immediateDelta);
    }
    await TreatiesRepo.setStandingImprovedTurn(currentPlayer, opponentId, createdTurn);
    await TributesRepo.create(
      currentPlayer,
      opponentId,
      amountPerTurn,
      duration,
      totalDelta,
      perTurnDelta,
      immediateDelta,
      createdTurn
    );
    return spend;
  });
  if (!outcome.ok) {
    return fail(
      400,
      `Insufficient credits for full tribute: need ${totalCost}, have ${outcome.credits.toFixed(1)}`
    );
  }

  return ok({
    immediateStandingDelta: immediateDelta,
    perTurnStandingDelta: perTurnDelta,
    perTurnCredits: amountPerTurn,
    duration,
    perTurnRemainder,
  });
}
