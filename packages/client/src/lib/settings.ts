import { AI_DIFFICULTIES, isAiDifficulty } from '@mooo/shared';

/** Ensure the selected-difficulty array matches the player count. */
export function ensureDifficultySelectionsLogic(playerCount: number, current: string[]): string[] {
  const next = current.slice(0, playerCount);
  while (next.length < playerCount) {
    next.push('medium');
  }
  return next.map((difficulty) => (isAiDifficulty(difficulty) ? difficulty : 'medium'));
}

export { AI_DIFFICULTIES };

/** Ensure the selected-species array matches the player count. Returns the corrected array. */
export function ensureSpeciesSelectionsLogic(
  speciesPool: string[],
  playerCount: number,
  current: string[]
): string[] {
  if (speciesPool.length === 0) return current;
  let next = current.slice();
  while (next.length < playerCount) {
    next = [...next, speciesPool[0]];
  }
  if (next.length > playerCount) {
    next = next.slice(0, playerCount);
  }
  next = next.map((name) => (speciesPool.includes(name) ? name : speciesPool[0]));
  return next;
}
