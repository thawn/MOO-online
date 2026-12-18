import { PlayersRepo } from '../../../db/repositories/PlayersRepo.js';
import { DiplomaticStatesRepo } from '../../../db/repositories/DiplomaticStatesRepo.js';
import { TributesRepo } from '../../../db/repositories/TributesRepo.js';
import { TreatiesRepo } from '../../../db/repositories/TreatiesRepo.js';
import { round1 } from '../../playerStats.js';
import type { Player } from '@mooo/shared';

export async function processTributePhase(players: Player[], turnNumber: number): Promise<void> {
  const playersById = new Map(players.map((p) => [p.id, p]));
  for (const player of players) {
    const tributes = await TributesRepo.getForPlayer(player.id);
    for (const tribute of tributes.values()) {
      if (tribute.payerId !== player.id) continue;

      const payerBalance = await PlayersRepo.adjustCredits(tribute.payerId, -tribute.amountPerTurn);
      player.credits = payerBalance;
      const recipient = playersById.get(tribute.recipientId);
      if (recipient) {
        recipient.credits = await PlayersRepo.adjustCredits(
          tribute.recipientId,
          tribute.amountPerTurn
        );
      }

      const isLastTurn = tribute.turnsRemaining === 1;
      const thisTurnDelta = isLastTurn
        ? round1(tribute.totalStandingDelta - tribute.standingAppliedSoFar)
        : tribute.standingTurnShare;

      if (thisTurnDelta !== 0) {
        await DiplomaticStatesRepo.modifyStanding(
          tribute.recipientId,
          tribute.payerId,
          thisTurnDelta
        );
        await TributesRepo.addAppliedStanding(tribute.payerId, tribute.recipientId, thisTurnDelta);
        await TreatiesRepo.setStandingImprovedTurn(
          tribute.payerId,
          tribute.recipientId,
          turnNumber
        );
      }

      await TributesRepo.decrementTurns(tribute.payerId, tribute.recipientId);
    }
  }
  await TributesRepo.deleteExpired();
}
