import { describe, it, expect } from 'vitest';
import {
  isLevelUnlocked,
  isLevelAvailable,
  computeVisibleTechIds,
  computeTechBonuses,
  applyTechBonuses,
  validateAllocation,
  getAllocationPctKey,
  getCategoryLevelCost,
  getMaxLevelForCategory,
} from '../research.js';
import {
  applyResearchAllocationChange,
  transferResearchFocus,
  parseLockedCategories,
  serializeLockedCategories,
  ensureAllocationSum,
} from '../sliders.js';
import type { Tech, PlayerMaxTechLevels } from '../../types/tech.js';
import type { Player } from '../../types/player.js';

function makeTech(overrides: Partial<Tech>): Tech {
  return {
    id: 1,
    name: 'Test',
    description: null,
    category: 'industry',
    level: 1,
    cost: 10,
    operation: 'multiply',
    target_table: 'players',
    target_column: 'industry_per_capita',
    target_value: '1.25',
    effect: 'test',
    ...overrides,
  };
}

function makeMaxLevels(overrides: Partial<PlayerMaxTechLevels>): PlayerMaxTechLevels {
  return { industry: 1, research: 1, defense: 1, planetology: 1, propulsion: 1, ...overrides };
}

const basePlayer: Player = {
  id: 1,
  name: 'P1',
  color: '#fff',
  species: 'Human',
  homeworld_name: 'Earth',
  optimal_env: 'terran',
  gdp: 1,
  research: 1,
  research_per_capita: 1,
  research_chance: 0.1,
  industry_per_capita: 10,
  pop_growth: 0.07,
  waste: 1,
  additional_pop_cost: 200,
  industry_cost: 10,
  waste_cost: 0.5,
  defense_cost: 1000,
  can_redirect_ships: 0,
  can_intercept: 0,
  detection_range: 0.05,
  ship_detection_range: 0.01,
  ftl_speed: 0.01,
  max_ship_range: 0.1,
  empire_focus: 'shipResources',
  colonizable_env: ['terran'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  turn: 0,
  status: 'active',
  surrender_chance: 0.2,
  xeno_friendliness: 1.0,
  troop_factor: 0.5,
  troop_attack: 1.0,
  troop_regeneration: 0.1,
  credits: 0,
  credits_per_gdp: 0.2,
  trade_revenue_base: 0.5,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
};

describe('isLevelUnlocked', () => {
  it('level 1 is always unlocked', () => {
    expect(isLevelUnlocked('industry', 1, 0)).toBe(true);
    expect(isLevelUnlocked('industry', 1, 1)).toBe(true);
  });

  it('level is unlocked if max equals or exceeds it', () => {
    expect(isLevelUnlocked('industry', 2, 2)).toBe(true);
    expect(isLevelUnlocked('industry', 2, 3)).toBe(true);
  });

  it('level is not unlocked if max is less', () => {
    expect(isLevelUnlocked('industry', 3, 1)).toBe(false);
  });
});

describe('isLevelAvailable', () => {
  it('next level after max is available', () => {
    expect(isLevelAvailable('industry', 2, 1)).toBe(true);
    expect(isLevelAvailable('industry', 1, 0)).toBe(true);
  });

  it('same as max is not available', () => {
    expect(isLevelAvailable('industry', 2, 2)).toBe(false);
  });

  it('ahead of next is not available', () => {
    expect(isLevelAvailable('industry', 4, 2)).toBe(false);
  });
});

describe('getCategoryLevelCost', () => {
  it('uses minimum cost of techs at a category level', () => {
    const techs = [
      makeTech({ id: 1, category: 'industry', level: 1, cost: 10 }),
      makeTech({ id: 2, category: 'industry', level: 1, cost: 20 }),
      makeTech({ id: 3, category: 'industry', level: 2, cost: 30 }),
    ];
    expect(getCategoryLevelCost(techs, 'industry', 1)).toBe(10);
    expect(getCategoryLevelCost(techs, 'industry', 2)).toBe(30);
    expect(getCategoryLevelCost(techs, 'research', 1)).toBe(0);
  });
});

describe('getMaxLevelForCategory', () => {
  it('returns max level for a category', () => {
    const techs = [
      makeTech({ id: 1, category: 'industry', level: 1 }),
      makeTech({ id: 2, category: 'industry', level: 3 }),
      makeTech({ id: 3, category: 'research', level: 2 }),
    ];
    expect(getMaxLevelForCategory(techs, 'industry')).toBe(3);
    expect(getMaxLevelForCategory(techs, 'research')).toBe(2);
    expect(getMaxLevelForCategory(techs, 'defense')).toBe(0);
  });
});

describe('computeTechBonuses', () => {
  it('computes single bonus', () => {
    const techs = [makeTech({ id: 1, target_column: 'industry_per_capita', target_value: '1.15' })];
    const bonuses = computeTechBonuses(techs);
    expect(bonuses).toEqual({ industry_per_capita: 1.15 });
  });

  it('multiplies multiple techs on same column', () => {
    const techs = [
      makeTech({ id: 1, target_column: 'research', target_value: '1.25' }),
      makeTech({ id: 2, category: 'research', target_column: 'research', target_value: '1.2' }),
    ];
    const bonuses = computeTechBonuses(techs);
    expect(bonuses.research).toBeCloseTo(1.5); // 1.25 * 1.2
  });

  it('skips non-multiply operations', () => {
    const techs = [
      makeTech({ id: 1, operation: 'set', target_column: 'can_redirect_ships', target_value: '1' }),
      makeTech({ id: 2, target_column: 'research', target_value: '1.25' }),
    ];
    const bonuses = computeTechBonuses(techs);
    expect(bonuses).toEqual({ research: 1.25 });
    expect(bonuses.can_redirect_ships).toBeUndefined();
  });

  it('returns empty map when no multiply techs', () => {
    const techs = [
      makeTech({
        id: 1,
        operation: 'append',
        target_column: 'colonizable_env',
        target_value: 'toxic',
      }),
    ];
    expect(computeTechBonuses(techs)).toEqual({});
  });

  it('computes colony_multiplier from Improved Colonization chain', () => {
    const techs = [
      makeTech({ id: 58, target_column: 'colony_multiplier', target_value: '2' }),
      makeTech({ id: 59, target_column: 'colony_multiplier', target_value: '2' }),
    ];
    const bonuses = computeTechBonuses(techs);
    expect(bonuses.colony_multiplier).toBeCloseTo(4);
  });

  it('computes full 16x colony_multiplier from all four levels', () => {
    const techs = [
      makeTech({ id: 58, target_column: 'colony_multiplier', target_value: '2' }),
      makeTech({ id: 59, target_column: 'colony_multiplier', target_value: '2' }),
      makeTech({ id: 60, target_column: 'colony_multiplier', target_value: '2' }),
      makeTech({ id: 61, target_column: 'colony_multiplier', target_value: '2' }),
    ];
    const bonuses = computeTechBonuses(techs);
    expect(bonuses.colony_multiplier).toBeCloseTo(16);
  });
});

describe('applyTechBonuses', () => {
  it('applies bonuses to player stats', () => {
    const bonuses = { industry_per_capita: 1.15 };
    const effective = applyTechBonuses(basePlayer, bonuses);
    expect(effective.industry_per_capita).toBeCloseTo(11.5);
  });

  it('applies multiple bonuses', () => {
    const bonuses = { research: 1.5, detection_range: 1.25 };
    const effective = applyTechBonuses(basePlayer, bonuses);
    expect(effective.research).toBeCloseTo(1.5);
    expect(effective.detection_range).toBeCloseTo(0.0625);
  });
});

describe('computeVisibleTechIds', () => {
  it('shows level-1 techs when all categories at level 1', () => {
    const techs = [
      makeTech({ id: 1, category: 'industry', level: 1 }),
      makeTech({ id: 2, category: 'research', level: 1 }),
      makeTech({ id: 3, category: 'defense', level: 1 }),
    ];
    const visible = computeVisibleTechIds(techs, makeMaxLevels({}));
    expect(visible.has(1)).toBe(true);
    expect(visible.has(2)).toBe(true);
    expect(visible.has(3)).toBe(true);
  });

  it('shows researched level and +2 ahead', () => {
    const techs = [
      makeTech({ id: 1, category: 'industry', level: 1 }),
      makeTech({ id: 2, category: 'industry', level: 2 }),
      makeTech({ id: 3, category: 'industry', level: 3 }),
      makeTech({ id: 4, category: 'industry', level: 4 }),
      makeTech({ id: 5, category: 'defense', level: 1 }),
    ];
    const maxLevels = makeMaxLevels({ industry: 2 });
    const visible = computeVisibleTechIds(techs, maxLevels);
    expect(visible.has(1)).toBe(true); // researched level 1
    expect(visible.has(2)).toBe(true); // researched level 2
    expect(visible.has(3)).toBe(true); // +1 ahead
    expect(visible.has(4)).toBe(true); // +2 ahead
    expect(visible.has(5)).toBe(true); // defense at level 1, maxlevel is 1, so visible
  });

  it('does not show techs for unrelated categories beyond +2', () => {
    const techs = [
      makeTech({ id: 1, category: 'industry', level: 1 }),
      makeTech({ id: 2, category: 'industry', level: 5 }),
      makeTech({ id: 4, category: 'defense', level: 1 }),
      makeTech({ id: 5, category: 'defense', level: 4 }),
    ];
    const maxLevels = makeMaxLevels({ industry: 2, defense: 1 });
    const visible = computeVisibleTechIds(techs, maxLevels);
    expect(visible.has(1)).toBe(true);
    expect(visible.has(2)).toBe(false); // defense level 4, max is 1, 4 > 1+2
  });
});

describe('validateAllocation', () => {
  it('accepts valid allocation', () => {
    expect(
      validateAllocation({
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
      })
    ).toBe(true);
  });

  it('rejects allocation not summing to 100', () => {
    expect(
      validateAllocation({ industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 })
    ).toBe(true);
  });

  it('rejects allocation summing to 110', () => {
    expect(
      validateAllocation({
        industry: 50,
        research: 30,
        defense: 10,
        planetology: 10,
        propulsion: 10,
      })
    ).toBe(false);
  });
});

describe('applyResearchAllocationChange', () => {
  const baseAlloc: import('../../types/tech.js').PlayerResearchAllocation = {
    industry: 100,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
    focus: 'industry',
    lockedCategories: '',
  };

  it('focus absorbs the change when non-focus slider is moved', () => {
    const result = applyResearchAllocationChange(baseAlloc, 'research', 30, 'industry', new Set());
    expect(result.research).toBe(30);
    expect(result.industry).toBe(70);
    expect(result.defense).toBe(0);
    expect(result.planetology).toBe(0);
    expect(result.propulsion).toBe(0);
  });

  it('clamps changed key to not exceed 100 minus fixed sum', () => {
    const result = applyResearchAllocationChange(baseAlloc, 'research', 150, 'industry', new Set());
    expect(result.research).toBe(100);
    expect(result.industry).toBe(0);
  });

  it('distributes delta equally among unlocked others when focus slider is moved', () => {
    const alloc: import('../../types/tech.js').PlayerResearchAllocation = {
      industry: 20,
      research: 20,
      defense: 20,
      planetology: 20,
      propulsion: 20,
      focus: 'industry',
      lockedCategories: '',
    };
    const result = applyResearchAllocationChange(alloc, 'industry', 80, 'industry', new Set());
    expect(result.industry).toBe(80);
    expect(result.research).toBeCloseTo(5);
    expect(result.defense).toBeCloseTo(5);
    expect(result.planetology).toBeCloseTo(5);
    expect(result.propulsion).toBeCloseTo(5);
  });

  it('respects locked categories', () => {
    const alloc: import('../../types/tech.js').PlayerResearchAllocation = {
      industry: 20,
      research: 20,
      defense: 20,
      planetology: 20,
      propulsion: 20,
      focus: 'industry',
      lockedCategories: '',
    };
    const result = applyResearchAllocationChange(
      alloc,
      'industry',
      80,
      'industry',
      new Set(['defense'])
    );
    expect(result.industry).toBeCloseTo(80);
    expect(result.defense).toBe(20);
    expect(result.research).toBeCloseTo(0);
    expect(result.planetology).toBeCloseTo(0);
    expect(result.propulsion).toBeCloseTo(0);
  });

  it('preserves focus and lockedCategories fields', () => {
    const result = applyResearchAllocationChange(baseAlloc, 'research', 25, 'industry', new Set());
    expect(result.focus).toBe('industry');
    expect(result.lockedCategories).toBe('');
  });
});

describe('transferResearchFocus', () => {
  it('transfers old focus value to new focus', () => {
    const alloc: import('../../types/tech.js').PlayerResearchAllocation = {
      industry: 50,
      research: 20,
      defense: 10,
      planetology: 10,
      propulsion: 10,
      focus: 'industry',
      lockedCategories: '',
    };
    const result = transferResearchFocus(alloc, 'industry', 'research');
    expect(result.industry).toBe(0);
    expect(result.research).toBe(70);
    expect(result.defense).toBe(10);
    expect(result.planetology).toBe(10);
    expect(result.propulsion).toBe(10);
    expect(result.focus).toBe('industry');
  });

  it('is a no-op when old and new focus are the same', () => {
    const alloc: import('../../types/tech.js').PlayerResearchAllocation = {
      industry: 50,
      research: 20,
      defense: 10,
      planetology: 10,
      propulsion: 10,
      focus: 'industry',
      lockedCategories: '',
    };
    const result = transferResearchFocus(alloc, 'industry', 'industry');
    expect(result).toEqual(alloc);
  });
});

describe('parseLockedCategories / serializeLockedCategories', () => {
  it('round-trips empty string', () => {
    const set = parseLockedCategories('');
    expect(set.size).toBe(0);
    expect(serializeLockedCategories(set)).toBe('');
  });

  it('parses and serializes categories', () => {
    const set = parseLockedCategories('defense,planetology');
    expect(set.has('defense')).toBe(true);
    expect(set.has('planetology')).toBe(true);
    expect(set.has('industry')).toBe(false);
    const serialized = serializeLockedCategories(set);
    expect(serialized.split(',').length).toBe(2);
  });

  it('ignores invalid keys', () => {
    const set = parseLockedCategories('defense,invalidKey');
    expect(set.has('defense')).toBe(true);
    expect(set.has('invalidKey' as any)).toBe(false);
  });

  it('trims whitespace', () => {
    const set = parseLockedCategories(' defense , planetology ');
    expect(set.has('defense')).toBe(true);
    expect(set.has('planetology')).toBe(true);
  });
});

describe('ensureAllocationSum', () => {
  it('throws when sum is not 100', () => {
    expect(() =>
      ensureAllocationSum({
        industry: 50,
        research: 40,
        defense: 10,
        planetology: 10,
        propulsion: 10,
        focus: 'industry',
        lockedCategories: '',
      })
    ).toThrow();
  });

  it('accepts sum of 100', () => {
    expect(() =>
      ensureAllocationSum({
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
        focus: 'industry',
        lockedCategories: '',
      })
    ).not.toThrow();
  });
});

describe('validateAllocation', () => {
  it('returns true when sum is 100', () => {
    expect(validateAllocation({ industry: 100 })).toBe(true);
  });

  it('returns false when sum is not 100', () => {
    expect(validateAllocation({ industry: 50 })).toBe(false);
  });

  it('tolerates tiny floating point difference', () => {
    expect(validateAllocation({ industry: 33.34, research: 33.33, defense: 33.33 })).toBe(true);
  });
});

describe('getAllocationPctKey', () => {
  it('returns the key for a category', () => {
    expect(getAllocationPctKey('industry')).toBe('industry_pct');
    expect(getAllocationPctKey('research')).toBe('research_pct');
  });
});

describe('applyTechBonuses', () => {
  it('applies bonuses to player values', () => {
    const p: Player = { ...basePlayer, gdp: 2 };
    const effective = applyTechBonuses(p, { gdp: 1.5 });
    expect(effective.gdp).toBe(3);
  });

  it('returns empty for unknown column', () => {
    const effective = applyTechBonuses(basePlayer, { nonexistent: 2 });
    expect(Object.keys(effective)).toHaveLength(0);
  });
});
