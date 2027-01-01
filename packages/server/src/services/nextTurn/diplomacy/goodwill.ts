import { DiplomaticStatesRepo } from '../../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../../db/repositories/TreatiesRepo.js';
import { goodwillStandingDelta } from '@mooo/shared';

/**
 * Apply one turn of the post-acceptance goodwill ramp for AI-offered treaties.
 * Each direction distributes its stored remaining amount over the remaining
 * turns independently of standing changes from other events.
 */
export async function applyTreatyGoodwill(): Promise<void> {
  const treaties = await TreatiesRepo.getAll();
  for (const treaty of treaties) {
    const remaining = treaty.goodwillTurnsRemaining;
    if (remaining <= 0) continue;

    const directions: [number, number, number][] = [
      [treaty.player1Id, treaty.player2Id, treaty.goodwillRemaining1To2],
      [treaty.player2Id, treaty.player1Id, treaty.goodwillRemaining2To1],
    ];
    let remaining1To2 = treaty.goodwillRemaining1To2;
    let remaining2To1 = treaty.goodwillRemaining2To1;
    for (const [fromId, toId, remainingDelta] of directions) {
      const delta = goodwillStandingDelta(remainingDelta, remaining);
      if (delta > 0) {
        await DiplomaticStatesRepo.modifyStanding(fromId, toId, delta);
      }
      if (fromId === treaty.player1Id) {
        remaining1To2 = Math.max(0, Math.round((remaining1To2 - delta) * 100) / 100);
      } else {
        remaining2To1 = Math.max(0, Math.round((remaining2To1 - delta) * 100) / 100);
      }
    }

    if (remaining <= 1) {
      await TreatiesRepo.clearGoodwill(treaty.player1Id, treaty.player2Id);
    } else {
      await TreatiesRepo.updateGoodwill(
        treaty.player1Id,
        treaty.player2Id,
        remaining - 1,
        remaining1To2,
        remaining2To1
      );
    }
  }
}
