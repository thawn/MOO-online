import { canInitiateDiplomacy, type Player } from '@mooo/shared';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import type { ServiceResult } from './types.js';
import { fail, ok } from './types.js';

export interface DiplomacyPairOptions {
  requireActiveOpponent?: boolean;
  selfMessage?: string;
  opponentNotFoundMessage?: string;
  inactiveOpponentMessage?: string;
  requireDiplomacy?: boolean;
}

export async function loadDiplomaticPair(
  currentPlayer: number,
  opponentId: number,
  options: DiplomacyPairOptions = {}
): Promise<ServiceResult<{ player: Player; opponent: Player }>> {
  if (currentPlayer === opponentId) {
    return fail(400, options.selfMessage ?? 'Cannot target yourself');
  }

  const [player, opponent] = await Promise.all([
    PlayersRepo.getById(currentPlayer),
    PlayersRepo.getById(opponentId),
  ]);
  if (!player) {
    return fail(404, 'Player not found');
  }
  if (!opponent) {
    return fail(404, options.opponentNotFoundMessage ?? 'Opponent not found');
  }
  if (options.requireActiveOpponent && opponent.status !== 'active') {
    return fail(400, options.inactiveOpponentMessage ?? 'Cannot target a defeated player');
  }
  if (options.requireDiplomacy && !canInitiateDiplomacy(player)) {
    return fail(403, 'Diplomatic Protocols (Sociology level 1) required');
  }

  return ok({ player, opponent });
}
