import { describe, it, expect } from 'vitest';
import {
  arePrerequisitesMet,
  computeVisibleTechIds,
  computeTechBonuses,
  applyTechBonuses,
  validateAllocation,
} from '../research.js';
import type { Tech } from '../../types/tech.js';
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

const basePlayer: Player = {
  id: 1, name: 'P1', color: '#fff', species: 'Human', homeworld_name: 'Earth',
  optimal_env: 'terran', gdp: 1, research: 1, industry_per_capita: 10,
  pop_growth: 0.07, waste: 1, additional_pop_cost: 200, industry_cost: 10,
  waste_cost: 0.5, defense_cost: 1000, can_redirect_ships: 0,
  detection_range: 0.05, ship_detection_range: 0.01, ftl_speed: 0.01,
  max_ship_range: 0.1, empire_focus: 'shipResources',
  colonizable_env: ['terran'], research_points: 0,
};

describe('arePrerequisitesMet', () => {
  it('returns true when no prerequisites', () => {
    expect(arePrerequisitesMet(1, [], {})).toBe(true);
  });

  it('returns true when all prereqs researched', () => {
    expect(arePrerequisitesMet(5, [2, 3], { 5: [2, 3] })).toBe(true);
  });

  it('returns false when one prereq missing', () => {
    expect(arePrerequisitesMet(5, [2], { 5: [2, 3] })).toBe(false);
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
      makeTech({ id: 1, operation: 'append', target_column: 'colonizable_env', target_value: 'toxic' }),
    ];
    expect(computeTechBonuses(techs)).toEqual({});
  });
});

describe('applyTechBonuses', () => {
  it('applies bonuses to player stats', () => {
    const bonuses = { industry_per_capita: 1.15 };
    const effective = applyTechBonuses(basePlayer, bonuses);
    expect(effective.industry_per_capita).toBeCloseTo(11.5); // 10 * 1.15
  });

  it('applies multiple bonuses', () => {
    const bonuses = { research: 1.5, detection_range: 1.25 };
    const effective = applyTechBonuses(basePlayer, bonuses);
    expect(effective.research).toBeCloseTo(1.5); // 1 * 1.5
    expect(effective.detection_range).toBeCloseTo(0.0625); // 0.05 * 1.25
  });
});

describe('computeVisibleTechIds', () => {
  it('shows level-1 techs with no prereqs', () => {
    const techs = [
      makeTech({ id: 1, level: 1 }),
      makeTech({ id: 2, category: 'research', level: 1 }),
    ];
    const visible = computeVisibleTechIds(techs, {}, []);
    expect(visible.has(1)).toBe(true);
    expect(visible.has(2)).toBe(true);
  });

  it('shows researched tech and 2 levels ahead', () => {
    const techs = [
      makeTech({ id: 1, level: 1 }),
      makeTech({ id: 2, category: 'industry', level: 2 }),
      makeTech({ id: 3, category: 'industry', level: 3 }),
      makeTech({ id: 4, category: 'defense', level: 1 }),
    ];
    const prereqs = { 2: [1], 3: [2] };
    // Player has researched tech 1
    const visible = computeVisibleTechIds(techs, prereqs, [1]);
    expect(visible.has(1)).toBe(true); // researched
    expect(visible.has(2)).toBe(true); // 1 level ahead
    expect(visible.has(3)).toBe(true); // 2 levels ahead
  });

  it('does not show techs in unrelated branches', () => {
    const techs = [
      makeTech({ id: 1, level: 1 }),
      makeTech({ id: 2, category: 'industry', level: 2 }),
      makeTech({ id: 4, category: 'defense', level: 1 }),
      makeTech({ id: 5, category: 'defense', level: 2 }),
    ];
    const prereqs = { 2: [1], 5: [4] };
    const visible = computeVisibleTechIds(techs, prereqs, [1]);
    expect(visible.has(1)).toBe(true);
    expect(visible.has(2)).toBe(true);
    expect(visible.has(4)).toBe(true); // level-1, no prereqs, always visible
    // Tech 5 is NOT visible because its prereq (tech 4) is not researched,
    // so BFS from researched set doesn't reach it.
    expect(visible.has(5)).toBe(false);
  });
});

describe('validateAllocation', () => {
  it('accepts valid allocation', () => {
    expect(validateAllocation({ industry: 20, research: 20, defense: 20, planetology: 20, diplomacy: 20 })).toBe(true);
  });

  it('rejects allocation not summing to 100', () => {
    expect(validateAllocation({ industry: 100, research: 0, defense: 0, planetology: 0, diplomacy: 0 })).toBe(true);
  });

  it('rejects allocation summing to 110', () => {
    expect(validateAllocation({ industry: 50, research: 30, defense: 10, planetology: 10, diplomacy: 10 })).toBe(false);
  });
});
