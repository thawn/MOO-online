import type { Player } from '@mooo/shared';
import { isAiDifficulty } from '@mooo/shared';

/**
 * Select players whose turns should be run by AI.
 *
 * - `allAi` runs every player (trainer mode).
 * - Players marked `human` are skipped.
 * - Any player with an AI difficulty is AI-controlled, including the current player.
 */
export function selectAiPlayers(players: Player[], allAi = false): Player[] {
  if (allAi) return players;
  return players.filter((player) => isAiDifficulty(player.ai_difficulty));
}
