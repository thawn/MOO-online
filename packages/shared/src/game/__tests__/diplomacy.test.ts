import { describe, it, expect } from 'vitest';
import {
  clampStanding,
  stateFromStanding,
  standingDeltaFromCredits,
  standingDeltaFromTech,
  combatStandingPenalty,
  jointAttackBonus,
  passiveDecay,
  applyCombatStanding,
} from '../diplomacy';

describe('clampStanding', () => {
  it('clamps to [-100, 100]', () => {
    expect(clampStanding(-200)).toBe(-100);
    expect(clampStanding(200)).toBe(100);
    expect(clampStanding(50)).toBe(50);
    expect(clampStanding(0)).toBe(0);
  });
});

describe('stateFromStanding', () => {
  it('returns peace for standing >= 0', () => {
    expect(stateFromStanding(0)).toBe('peace');
    expect(stateFromStanding(10)).toBe('peace');
    expect(stateFromStanding(100)).toBe('peace');
  });

  it('returns alert for standing in (-30, 0)', () => {
    expect(stateFromStanding(-1)).toBe('alert');
    expect(stateFromStanding(-29)).toBe('alert');
    expect(stateFromStanding(-15)).toBe('alert');
  });

  it('returns war for standing < -30', () => {
    expect(stateFromStanding(-31)).toBe('war');
    expect(stateFromStanding(-60)).toBe('war');
    expect(stateFromStanding(-100)).toBe('war');
  });

  it('boundary: -30 is alert, -31 is war', () => {
    expect(stateFromStanding(-30)).toBe('alert');
    expect(stateFromStanding(-31)).toBe('war');
  });
});

describe('standingDeltaFromCredits', () => {
  it('returns 0 for 0 amount', () => {
    expect(standingDeltaFromCredits(0, 50)).toBe(0);
  });

  it('returns +1 for small gift relative to income', () => {
    expect(standingDeltaFromCredits(10, 50)).toBe(0);
    expect(standingDeltaFromCredits(30, 50)).toBe(1);
  });

  it('returns +2 for one full income per turn', () => {
    expect(standingDeltaFromCredits(50, 50)).toBe(2);
    expect(standingDeltaFromCredits(100, 100)).toBe(2);
  });

  it('returns +5 for 2.5x income', () => {
    expect(standingDeltaFromCredits(125, 50)).toBe(5);
  });

  it('caps at +10', () => {
    expect(standingDeltaFromCredits(500, 50)).toBe(10);
    expect(standingDeltaFromCredits(10000, 50)).toBe(10);
  });

  it('returns 0 when opponent has no income', () => {
    expect(standingDeltaFromCredits(1, 0)).toBe(0);
    expect(standingDeltaFromCredits(50, 0)).toBe(0);
    expect(standingDeltaFromCredits(1000, 0)).toBe(0);
  });
});

describe('standingDeltaFromTech', () => {
  it('minimum is +2 for low cost', () => {
    expect(standingDeltaFromTech(5)).toBe(2);
    expect(standingDeltaFromTech(20)).toBe(2);
  });

  it('scales with cost', () => {
    expect(standingDeltaFromTech(40)).toBe(2);
    expect(standingDeltaFromTech(100)).toBe(5);
  });

  it('caps at +10', () => {
    expect(standingDeltaFromTech(200)).toBe(10);
    expect(standingDeltaFromTech(400)).toBe(10);
    expect(standingDeltaFromTech(800)).toBe(10);
  });
});

describe('combatStandingPenalty', () => {
  it('minimum is 5', () => {
    expect(combatStandingPenalty(0, 0)).toBe(5);
    expect(combatStandingPenalty(5, 0)).toBe(5);
  });

  it('scales with PP beyond minimum', () => {
    expect(combatStandingPenalty(20, 10)).toBe(5);
    expect(combatStandingPenalty(100, 50)).toBe(8);
    expect(combatStandingPenalty(200, 100)).toBe(15);
  });

  it('caps at 25', () => {
    expect(combatStandingPenalty(500, 500)).toBe(25);
  });
});

describe('jointAttackBonus', () => {
  it('always returns +3', () => {
    expect(jointAttackBonus()).toBe(3);
  });
});

describe('passiveDecay', () => {
  it('moves standing toward 0 by 1%', () => {
    expect(passiveDecay(0)).toBe(0);
    expect(passiveDecay(100)).toBe(99);
    expect(passiveDecay(-50)).toBe(-49);
    expect(passiveDecay(51)).toBe(50);
  });
});

describe('applyCombatStanding', () => {
  it('subtracts penalty from current standing', () => {
    expect(applyCombatStanding(50, 10)).toBe(40);
    expect(applyCombatStanding(0, 10)).toBe(-10);
  });

  it('clamps to -100', () => {
    expect(applyCombatStanding(-90, 25)).toBe(-100);
  });
});
