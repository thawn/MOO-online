import type { TreatySweeteners } from '@mooo/shared';
import { normalizeSweeteners } from '@mooo/shared';
import type { ServiceResult } from './types.js';
import { ok, fail } from './types.js';
import { loadDiplomaticPair } from './diplomacyGuards.js';
import {
  applySweeteners,
  isEmptySweeteners,
  listProposerAssets,
  validateSweeteners,
} from './treatyNegotiation.js';

export async function sendGift(
  currentPlayer: number,
  opponentId: number,
  sweetenersInput: Partial<TreatySweeteners> | null | undefined
): Promise<ServiceResult<{ standingDelta: number }>> {
  const pair = await loadDiplomaticPair(currentPlayer, opponentId, {
    requireActiveOpponent: true,
    requireDiplomacy: true,
    selfMessage: 'Cannot send a gift to yourself',
    inactiveOpponentMessage: 'Cannot send a gift to a defeated player',
  });
  if (!pair.ok) return pair;
  const { player } = pair.data;

  const sweeteners = normalizeSweeteners(sweetenersInput);
  if (isEmptySweeteners(sweeteners)) {
    return fail(400, 'Gift must include at least one credit, technology, or planet');
  }

  const assets = await listProposerAssets(currentPlayer, opponentId);
  const validationError = validateSweeteners(assets, sweeteners);
  if (validationError) return fail(400, validationError);

  try {
    const standingDelta = await applySweeteners(
      currentPlayer,
      opponentId,
      sweeteners,
      (player.turn ?? 0) + 1
    );
    return ok({ standingDelta });
  } catch (err) {
    return fail(400, err instanceof Error ? err.message : 'Failed to send gift');
  }
}
