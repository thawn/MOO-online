import { describe, expect, it } from 'vitest';
import type { Star } from '../../types/star.js';
import { calculateResearchOutput } from '../planetStats.js';
import { computeJointResearchBonuses } from '../jointResearch.js';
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
const pair = [{ player1Id: 1, player2Id: 2 }];
const sourcePlanet = planet({
  id: 1,
  owner_id: 1,
  star_id: 1,
  researchResources: 50,
});
const partnerPlanet = planet({
  id: 2,
  owner_id: 2,
  star_id: 2,
  researchResources: 50,
});
const sourceOutput = calculateResearchOutput(sourcePlanet, players[0], DEFAULT_PLANET_SPECIALS, {});

describe('computeJointResearchBonuses', () => {
  it('grants a 75% base bonus for planets in the same system', () => {
    const bonus = computeJointResearchBonuses(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 1 })],
      players,
      stars,
      pair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    expect(bonus.byPartner.get(1)?.get(2)).toBeCloseTo(sourceOutput * 0.75);
    expect(bonus.byPlayer.get(1)).toBeCloseTo(sourceOutput * 0.75);
    expect(bonus.factorByPlanet.get(1)?.get(1)).toBeCloseTo(0.75);
  });

  it('halves the bonus per travel turn using the fastest partner drive', () => {
    const bonus = computeJointResearchBonuses(
      [sourcePlanet, partnerPlanet],
      players,
      stars,
      pair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    expect(bonus.byPartner.get(1)?.get(2)).toBeCloseTo(sourceOutput * 0.375);
  });

  it('bases the bonus on fully effective output without re-applying research tech', () => {
    const boostedBonuses = new Map<number, Record<string, number>>([
      [1, { research: 1.25 }],
      [2, {}],
    ]);
    const effectiveOutput = calculateResearchOutput(
      sourcePlanet,
      players[0],
      DEFAULT_PLANET_SPECIALS,
      boostedBonuses.get(1)
    );
    const bonus = computeJointResearchBonuses(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 1 })],
      players,
      stars,
      pair,
      DEFAULT_PLANET_SPECIALS,
      boostedBonuses
    );
    expect(effectiveOutput).toBeCloseTo(sourceOutput * 1.25);
    expect(bonus.byPlayer.get(1)).toBeCloseTo(effectiveOutput * 0.75);
  });

  it('uses the highest joint research factor of either partner', () => {
    const boosted = [
      player({ id: 1, joint_research_factor: 1.5 }),
      player({ id: 2, joint_research_factor: 2 }),
    ];
    const bonus = computeJointResearchBonuses(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 1 })],
      boosted,
      stars,
      pair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    expect(bonus.byPlayer.get(1)).toBeCloseTo(sourceOutput * 1.5);
  });

  it('enforces the 5% minimum bonus for distant partners', () => {
    const bonus = computeJointResearchBonuses(
      [sourcePlanet, planet({ ...partnerPlanet, star_id: 3 })],
      players,
      stars,
      pair,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );
    expect(bonus.byPlayer.get(1)).toBeCloseTo(sourceOutput * 0.05);
  });

  it('sums factors from multiple joint research partners for live display', () => {
    const thirdPlanet = planet({
      id: 3,
      owner_id: 3,
      star_id: 1,
      researchResources: 50,
    });
    const allPlayers = [...players, player({ id: 3, ftl_speed: 0.1 })];
    const bonus = computeJointResearchBonuses(
      [
        planet({ ...sourcePlanet, star_id: 1 }),
        planet({ ...partnerPlanet, star_id: 1 }),
        thirdPlanet,
      ],
      allPlayers,
      stars,
      [
        { player1Id: 1, player2Id: 2 },
        { player1Id: 1, player2Id: 3 },
      ],
      DEFAULT_PLANET_SPECIALS,
      new Map([
        [1, {}],
        [2, {}],
        [3, {}],
      ])
    );
    expect(bonus.factorByPlanet.get(1)?.get(1)).toBeCloseTo(1.5);
  });
});
