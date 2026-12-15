import { describe, it, expect } from 'vitest';

type TreatyBreakReason = 'combat' | 'ally_combat' | 'standing_decay' | 'tribute_ended';

type BattleRecord = {
  attackerOwnerId: number;
  defenderOwnerId: number;
};

function computeBreakReason(
  aiPlayerId: number,
  opponentId: number,
  standing: number,
  previousStanding: number | undefined,
  aiBattles: BattleRecord[]
): TreatyBreakReason {
  const standingDelta = previousStanding !== undefined ? standing - previousStanding : 0;

  // Check if there were battles between the AI and the opponent
  const hasBattleWithOpponent = aiBattles.some(
    (b) =>
      (b.attackerOwnerId === aiPlayerId && b.defenderOwnerId === opponentId) ||
      (b.attackerOwnerId === opponentId && b.defenderOwnerId === aiPlayerId)
  );

  if (hasBattleWithOpponent) return 'combat';

  // If standing delta is more than what passive decay would cause
  const expectedDecay = standing < 0 ? Math.abs(standing) * 0.01 : 0;
  if (standingDelta < -expectedDecay - 1) {
    if (Math.abs(standingDelta) > 5) return 'combat';
  }

  return 'standing_decay';
}

describe('computeBreakReason', () => {
  it('returns combat when AI fought the opponent directly', () => {
    const reason = computeBreakReason(2, 1, -35, -20, [{ attackerOwnerId: 2, defenderOwnerId: 1 }]);
    expect(reason).toBe('combat');
  });

  it('returns combat when opponent attacked the AI', () => {
    const reason = computeBreakReason(2, 1, -40, -15, [{ attackerOwnerId: 1, defenderOwnerId: 2 }]);
    expect(reason).toBe('combat');
  });

  it('returns standing_decay when no battles and small delta', () => {
    const reason = computeBreakReason(2, 1, -3, -2, []);
    expect(reason).toBe('standing_decay');
  });

  it('returns combat when standing drop is large without direct battle', () => {
    const reason = computeBreakReason(2, 1, -50, -30, []);
    expect(reason).toBe('combat');
  });

  it('returns standing_decay when decay matches passive decay rate', () => {
    // Passive decay at -10 would be ~0.1 shift toward 0, so delta of -0.5 is within range
    const reason = computeBreakReason(2, 1, -10.5, -10, []);
    expect(reason).toBe('standing_decay');
  });

  it('returns standing_decay when previous standing is undefined', () => {
    const reason = computeBreakReason(2, 1, -5, undefined, []);
    expect(reason).toBe('standing_decay');
  });

  it('prefers direct combat over standing_delta analysis', () => {
    const reason = computeBreakReason(2, 1, -3, -50, [{ attackerOwnerId: 2, defenderOwnerId: 1 }]);
    expect(reason).toBe('combat');
  });

  it('ignores battles involving third parties', () => {
    const reason = computeBreakReason(2, 1, -5, -4, [
      { attackerOwnerId: 2, defenderOwnerId: 3 },
      { attackerOwnerId: 3, defenderOwnerId: 4 },
    ]);
    expect(reason).toBe('standing_decay');
  });
});
