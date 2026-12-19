import { describe, it, expect } from 'vitest';
import type { DiplomaticState, PlayerPublic } from '@mooo/shared';
import {
  findDiplomaticState,
  findProtectedTreaty,
  getDiplomaticStatus,
  getHighestActiveTreaty,
  isAtWar,
  isDefendOnlyOwner,
  opponentName,
  parseDefendOnlyOwners,
} from '../diplomacy.js';

function ds(overrides: Partial<DiplomaticState> = {}): DiplomaticState {
  return {
    opponentId: 2,
    standing: 0,
    state: 'peace',
    treaty: undefined,
    tradeActive: false,
    techsShared: [],
    opponentTechIds: [],
    ...overrides,
  } as DiplomaticState;
}

const opponents: PlayerPublic[] = [{ id: 2, name: 'Klingon' } as PlayerPublic];

describe('diplomacy helpers', () => {
  it('finds diplomatic state by opponent id', () => {
    const states = [ds({ opponentId: 3 }), ds({ opponentId: 2 })];
    expect(findDiplomaticState(states, 2)?.opponentId).toBe(2);
    expect(findDiplomaticState(states, 9)).toBeUndefined();
  });

  it('detects war state', () => {
    expect(isAtWar([ds({ state: 'war' })], 2)).toBe(true);
    expect(isAtWar([ds({ state: 'peace' })], 2)).toBe(false);
    expect(isAtWar([], 2)).toBe(false);
  });

  it('identifies protective treaties using shared combat rules', () => {
    expect(findProtectedTreaty([ds({ treaty: 'non_aggression' })], 2)).not.toBeNull();
    expect(findProtectedTreaty([ds({ treaty: 'trade' })], 2)).toBeNull();
    expect(findProtectedTreaty([ds({ treaty: undefined })], 2)).toBeNull();
  });

  it('returns opponent name or fallback', () => {
    expect(opponentName(opponents, 2)).toBe('Klingon');
    expect(opponentName(opponents, 99)).toBe('Player 99');
  });

  it('parses defend-only owners from star or string', () => {
    expect(parseDefendOnlyOwners('1, 2,3')).toEqual([1, 2, 3]);
    expect(parseDefendOnlyOwners({ defend_only_owners: '2' })).toEqual([2]);
    expect(parseDefendOnlyOwners(null)).toEqual([]);
    expect(isDefendOnlyOwner('1,2', 2)).toBe(true);
    expect(isDefendOnlyOwner('1,2', 3)).toBe(false);
  });

  it('picks the highest active treaty including independent trade', () => {
    expect(getHighestActiveTreaty(ds())).toBeUndefined();
    expect(getHighestActiveTreaty(ds({ treaty: 'non_aggression' }))).toBe('non_aggression');
    expect(getHighestActiveTreaty(ds({ treaty: 'mutual_defense' }))).toBe('mutual_defense');
    expect(getHighestActiveTreaty(ds({ treaty: 'alliance' }))).toBe('alliance');
    expect(getHighestActiveTreaty(ds({ tradeActive: true }))).toBe('trade');
    expect(getHighestActiveTreaty(ds({ treaty: 'non_aggression', tradeActive: true }))).toBe(
      'non_aggression'
    );
    expect(getHighestActiveTreaty(ds({ treaty: 'alliance', tradeActive: true }))).toBe('alliance');
    expect(getHighestActiveTreaty(ds({ treaty: 'war', tradeActive: true }))).toBe('war');
  });

  it('shows highest treaty label/tone in diplomatic status', () => {
    expect(getDiplomaticStatus(ds({ state: 'peace' }))).toEqual({
      label: 'Peace',
      cssClass: 'peace',
    });
    expect(getDiplomaticStatus(ds({ state: 'alert' }))).toEqual({
      label: 'Tension',
      cssClass: 'alert',
    });
    expect(getDiplomaticStatus(ds({ state: 'war' }))).toEqual({
      label: 'At War',
      cssClass: 'war',
    });
    expect(getDiplomaticStatus(ds({ treaty: 'non_aggression', state: 'alert' }))).toEqual({
      label: 'Non-Aggression Pact',
      cssClass: 'peace',
    });
    expect(getDiplomaticStatus(ds({ treaty: 'mutual_defense' }))).toEqual({
      label: 'Mutual Defense Pact',
      cssClass: 'peace',
    });
    expect(getDiplomaticStatus(ds({ treaty: 'alliance', tradeActive: true }))).toEqual({
      label: 'Alliance',
      cssClass: 'peace',
    });
    expect(getDiplomaticStatus(ds({ treaty: 'ceasefire' }))).toEqual({
      label: 'Ceasefire',
      cssClass: 'alert',
    });
    expect(getDiplomaticStatus(ds({ tradeActive: true }))).toEqual({
      label: 'Trade Agreement',
      cssClass: 'peace',
    });
    expect(getDiplomaticStatus(ds({ treaty: 'war' }))).toEqual({
      label: 'At War',
      cssClass: 'war',
    });
  });
});
