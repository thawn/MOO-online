import type { Player } from '@mooo/shared';
import { isAiDifficulty } from '@mooo/shared';

/**
 * Select players whose turns should be run by AI.
 *
 * - `allAi` runs every player (trainer mode).
 * - Players marked `human` are skipped.
 * - Legacy rows (`ai_difficulty == null`) skip the current player as before.
 * - A current player explicitly marked with an AI difficulty is AI-controlled.
 */
export function selectAiPlayers(players: Player[], currentPlayer: number, allAi = false): Player[] {
  if (allAi) return players;
  return players.filter((player) => {
    if (player.ai_difficulty === 'human') return false;
    if (player.id !== currentPlayer) return true;
    return isAiDifficulty(player.ai_difficulty ?? '');
  });
}
