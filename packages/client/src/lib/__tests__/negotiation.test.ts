import { describe, it, expect } from 'vitest';
import type { ProposerAssets } from '@mooo/shared';
import {
  clampSweetenersToAssets,
  emptySweeteners,
  offerAcceptanceChance,
  sweetenerItems,
  sweetenerValue,
  toPercent,
  toggleSweetenerPlanet,
  toggleSweetenerTech,
} from '../negotiation.js';

const assets: ProposerAssets = {
  credits: 500,
  recipientIncome: 100,
  techs: [{ id: 7, name: 'Fusion', cost: 100, standingValue: 5 }],
  planets: [{ id: 9, name: 'Mars', population: 2, standingValue: 30 }],
};

describe('negotiation client helpers', () => {
  it('creates empty and clamps sweeteners to available assets', () => {
    expect(emptySweeteners()).toEqual({ credits: 0, techIds: [], planetIds: [] });
    expect(
      clampSweetenersToAssets(assets, {
        credits: 999,
        techIds: [7, 999],
        planetIds: [9, 888],
      })
    ).toEqual({ credits: 500, techIds: [7], planetIds: [9] });
    expect(
      clampSweetenersToAssets(assets, { credits: -5, techIds: [], planetIds: [] }).credits
    ).toBe(0);
  });

  it('toggles techs and planets', () => {
    const withTech = toggleSweetenerTech(emptySweeteners(), 7);
    expect(withTech.techIds).toEqual([7]);
    expect(toggleSweetenerTech(withTech, 7).techIds).toEqual([]);
    const withPlanet = toggleSweetenerPlanet(emptySweeteners(), 9);
    expect(withPlanet.planetIds).toEqual([9]);
    expect(toggleSweetenerPlanet(withPlanet, 9).planetIds).toEqual([]);
  });

  it('describes and values sweetener items', () => {
    const sweeteners = { credits: 100, techIds: [7], planetIds: [9] };
    expect(sweetenerItems(assets, sweeteners)).toEqual([
      '100 credits',
      'Technology: Fusion',
      'Planet: Mars',
    ]);
    expect(sweetenerValue(assets, sweeteners)).toBe(37);
  });

  it('computes acceptance chance and percentage', () => {
    expect(offerAcceptanceChance(0, 'non_aggression', 1, 0)).toBeLessThan(0.5);
    expect(offerAcceptanceChance(10, 'non_aggression', 1, 0)).toBeCloseTo(0.5, 2);
    expect(toPercent(0.954)).toBe(95);
  });
});
