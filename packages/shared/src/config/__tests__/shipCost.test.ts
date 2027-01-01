import { describe, it, expect } from 'vitest';
import { computeDesignProductionCost, computeFtlDriveCost } from '../shipCost.js';

describe('ship cost primitives', () => {
  it('scales FTL drive cost quadratically with rank, flat at rank 0', () => {
    expect(computeFtlDriveCost(100, 0)).toBe(100);
    expect(computeFtlDriveCost(100, 1)).toBe(100);
    expect(computeFtlDriveCost(100, 3)).toBe(900);
    expect(computeFtlDriveCost(100, 5)).toBe(2500);
  });

  it('sums hull, regular components, and rank-scaled FTL drive cost', () => {
    const costs: Record<string, number> = {
      ftl_drive: 100,
      colony_base: 500,
      laser: 40,
    };
    expect(
      computeDesignProductionCost({
        hullBaseCost: 400,
        hullRank: 3,
        components: ['ftl_drive', 'colony_base', 'laser'],
        componentCost: (name) => costs[name] ?? 0,
      })
    ).toBe(400 + 900 + 500 + 40);
  });

  it('charges no FTL component cost when the component is absent', () => {
    expect(
      computeDesignProductionCost({
        hullBaseCost: 50,
        hullRank: 2,
        components: ['laser'],
        componentCost: (name) => (name === 'laser' ? 40 : 0),
      })
    ).toBe(90);
  });
});
