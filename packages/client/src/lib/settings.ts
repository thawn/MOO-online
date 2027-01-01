import { AI_DIFFICULTIES, isPlayerControlOption, type PlayerControlOption } from '@mooo/shared';

function defaultControlForIndex(index: number): PlayerControlOption {
  return index === 0 ? 'human' : 'medium';
}

/**
 * Ensure the selected player-control array matches the player count.
 * New slots default to Human for player 1 and AI Medium for the rest.
 * At most one slot may be Human; later duplicates fall back to the slot default.
 */
export function ensureDifficultySelectionsLogic(
  playerCount: number,
  current: string[]
): PlayerControlOption[] {
  const next = current.slice(0, playerCount);
  while (next.length < playerCount) {
    next.push(defaultControlForIndex(next.length));
  }
  let seenHuman = false;
  return next.map((value, index) => {
    let control: PlayerControlOption = isPlayerControlOption(value)
      ? value
      : defaultControlForIndex(index);
    if (control === 'human') {
      if (seenHuman) {
        control = defaultControlForIndex(index);
      } else {
        seenHuman = true;
      }
    }
    return control;
  });
}

/** Human-readable label for a player control option. */
export function playerControlLabel(value: PlayerControlOption): string {
  if (value === 'human') return 'Human';
  return `AI ${value.charAt(0).toUpperCase()}${value.slice(1)}`;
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
