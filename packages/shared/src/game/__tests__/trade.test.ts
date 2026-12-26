import { describe, expect, it } from 'vitest';
import type { Star } from '../../types/star.js';
import { computeCreditGeneration } from '../credits.js';
import { computeTradeIncome } from '../trade.js';
import { DEFAULT_PLANET_SPECIALS, planet, player } from './fixtures.js';

const stars: Star[] = [
  {
    id: 1,
    name: 'Origin',
    type: 'yellow',
    x: 0,
    y: 0,
    defend_only_owners: '',
    deployment_target_star_id: null,
    system_focus: null,
  },
  {
    id: 2,
    name: 'Nearby',
    type: 'yellow',
    x: 0.1,
    y: 0,
    defend_only_owners: '',
    deployment_target_star_id: null,
    system_focus: null,
  },
  {
    id: 3,
    name: 'Distant',
    type: 'yellow',
    x: 1,
    y: 0,
    defend_only_owners: '',
    deployment_target_star_id: null,
    system_focus: null,
  },
];

const players = [player({ id: 1, ftl_speed: 0.05 }), player({ id: 2, ftl_speed: 0.1 })];
const techBonuses = new Map([
  [1, {}],
  [2, {}],
]);
const tradePair = [{ player1Id: 1, player2Id: 2 }];

describe('computeTradeIncome', () => {
  const sourcePlanet = planet({ id: 1, owner_id: 1, star_id: 1 });
  const partnerPlanet = planet({ id: 2, owner_id: 2, star_id: 2 });
  const sourceIncome = computeCreditGeneration(
    sourcePlanet,
    players[0],
    DEFAULT_PLANET_SPECIALS,
    {}
  );

  it('pays half of planet income for planets in the same system', () => {
    const income = computeTradeIncome(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 1 })],
      players,
      stars,
      tradePair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    expect(income.byPartner.get(1)?.get(2)).toBeCloseTo(sourceIncome * 0.5);
  });

  it('uses each owner species base share independently', () => {
    const speciesPlayers = [
      player({ id: 1, trade_revenue_base: 0.8 }),
      player({ id: 2, trade_revenue_base: 0.3 }),
    ];
    const sameStarPartner = planet({ ...partnerPlanet, star_id: 1 });
    const income = computeTradeIncome(
      [sourcePlanet, sameStarPartner],
      speciesPlayers,
      stars,
      tradePair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    expect(income.byPlayer.get(1)).toBeCloseTo(sourceIncome * 0.8);
    expect(income.byPlayer.get(2)).toBeCloseTo(
      computeCreditGeneration(sameStarPartner, speciesPlayers[1], DEFAULT_PLANET_SPECIALS, {}) * 0.3
    );
  });

  it('halves revenue for each travel turn using the fastest partner drive', () => {
    const income = computeTradeIncome(
      [sourcePlanet, partnerPlanet],
      players,
      stars,
      tradePair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    expect(income.byPartner.get(1)?.get(2)).toBeCloseTo(sourceIncome * 0.25);
  });

  it('uses the highest trade revenue factor of either partner for both sides', () => {
    const boostedPlayers = [
      player({ id: 1, ftl_speed: 0.05, trade_revenue_factor: 1.5 }),
      player({ id: 2, ftl_speed: 0.1, trade_revenue_factor: 2 }),
    ];
    const income = computeTradeIncome(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 1 })],
      [boostedPlayers[0], boostedPlayers[1]],
      stars,
      tradePair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    expect(income.byPartner.get(1)?.get(2)).toBeCloseTo(sourceIncome * 1);
    expect(income.byPartner.get(2)?.get(1)).toBeCloseTo(sourceIncome * 1);
  });

  it('uses the nearest partner planet and enforces the minimum revenue', () => {
    const income = computeTradeIncome(
      [sourcePlanet, partnerPlanet, planet({ id: 3, owner_id: 2, star_id: 3 })],
      players,
      stars,
      tradePair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    const distantIncome = computeTradeIncome(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 3 })],
      players,
      stars,
      tradePair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    expect(income.byPartner.get(1)?.get(2)).toBeCloseTo(sourceIncome * 0.25);
    expect(distantIncome.byPartner.get(1)?.get(2)).toBeCloseTo(sourceIncome * 0.025);
  });
});
