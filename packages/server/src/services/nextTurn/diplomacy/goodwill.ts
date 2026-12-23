import { DiplomaticStatesRepo } from '../../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../../db/repositories/TreatiesRepo.js';
import { goodwillStandingDelta } from '@mooo/shared';

/**
 * Apply one turn of the post-acceptance goodwill ramp for AI-offered treaties.
 * Both directions ramp toward the stored target and the lock counter decrements.
 */
export async function applyTreatyGoodwill(): Promise<void> {
  const treaties = await TreatiesRepo.getAll();
  for (const treaty of treaties) {
    const remaining = treaty.goodwillTurnsRemaining;
    if (remaining <= 0) continue;

    const target = treaty.goodwillTarget;
    const pairs: [number, number][] = [
      [treaty.player1Id, treaty.player2Id],
      [treaty.player2Id, treaty.player1Id],
    ];
    for (const [fromId, toId] of pairs) {
      const current = await DiplomaticStatesRepo.getStanding(fromId, toId);
      const delta = goodwillStandingDelta(current, target, remaining);
      if (delta > 0) {
        await DiplomaticStatesRepo.modifyStanding(fromId, toId, delta);
      }
    }

    if (remaining <= 1) {
      await TreatiesRepo.clearGoodwill(treaty.player1Id, treaty.player2Id);
    } else {
      await TreatiesRepo.updateGoodwillTurnsRemaining(
        treaty.player1Id,
        treaty.player2Id,
        remaining - 1
      );
    }
  }
}
