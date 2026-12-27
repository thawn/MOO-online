import { describe, it, expect } from 'vitest';
import { getDiplomacyActions } from '../diplomacyStrategy.js';
import { advanceDiplomaticIntents } from '../diplomacyIntent.js';
import { DEFAULT_AI_CONFIG as DEFAULT_TEST_CONFIG } from '../config.js';
import type { AiGameState } from '../types.js';
import type { Player } from '@mooo/shared';

const BASE_PLAYER: Player = {
  id: 1,
  diplomacy_enabled: 1,
  name: 'AI Player',
  color: '#abcdef',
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
  detection_range: 0.05,
  ship_detection_range: 0.01,
  ftl_speed: 0.01,
  max_ship_range: 0.1,
  empire_focus: 'shipResources',
  can_redirect_ships: 0,
  can_intercept: 0,
  colonizable_env: ['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  surrender_chance: 0,
  xeno_friendliness: 0,
  turn: 10,
  status: 'active',
  troop_attack: 1.0,
  troop_factor: 0.5,
  troop_regeneration: 0.1,
  credits: 0,
  credits_per_gdp: 0.5,
  trade_revenue_base: 0.5,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
  ai_difficulty: 'medium',
};

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 10,
    player: BASE_PLAYER,
    opponents: {},
    stars: [],
    planets: {},
    exploredPlanets: {},
    exploredStarIds: [1, 2, 3],
    ships: [],
    detectedEnemyShips: [],
    spottedEnemyShips: [],
    research: {
      points: 0,
      researchPerTurn: 0,
      allocation: {
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
        focus: 'industry',
        lockedCategories: '',
      },
      progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      currentLevels: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      maxLevels: { industry: 1, research: 1, defense: 1, planetology: 1, propulsion: 1 },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: {
        industry: [],
        research: [],
        defense: [],
        planetology: [],
        propulsion: [],
      },
      completedTechs: [],
    },
    shipDesigns: [],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: [],
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

describe('trade agreements', () => {
  it('offers trade alongside a pact but not during war or when already active', () => {
    const actions = (treaty: 'alliance' | 'war', tradeActive: boolean) =>
      getDiplomacyActions(
        buildState({ diplomaticStates: [{ opponentId: 2, standing: 60, treaty, tradeActive }] })
      );
    expect(actions('alliance', false)).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'trade',
    });
    expect(actions('alliance', true)).not.toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'trade',
    });
    expect(actions('war', false)).not.toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'trade',
    });
  });
});

describe('getDiplomacyActions — war cooldown bypass', () => {
  it('bypasses cooldown for war proposals when standing is low', () => {
    // standing = -50 (war threshold), proposalStanding = -55 (shifted by -5)
    // getIdealTreaty(-55) still evaluates war at -55 vs threshold -50
    // sigmod: z = 1.386 * (-55 - (-50)) = 1.386 * -5 = -6.93, prob = 1%
    // That's < 50%, so getIdealTreaty returns null for -55.
    // We need standing where proposalStanding gives war >= 50%.
    // war threshold is -50. At proposalStanding = -50, prob = 50%.
    // proposalStanding = standing - 5, so standing = -45 → proposalStanding = -50.
    const state = buildState({
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -45,
          treaty: undefined,
          lastProposalTurn: 10, // just proposed on turn 10, still on cooldown
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const warOffers = actions.filter((a) => a.type === 'offerTreaty' && a.treatyType === 'war');
    expect(warOffers.length).toBeGreaterThanOrEqual(1);
  });

  it('still enforces cooldown for non-war proposals', () => {
    // standing = 80, proposalStanding = 75 — high enough for alliance
    // last proposal on turn 10, current turn 10, cooldown = 1, so still on cooldown
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 80,
          treaty: undefined,
          lastProposalTurn: 10,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const treatyOffers = actions.filter((a) => a.type === 'offerTreaty');
    expect(treatyOffers.length).toBe(0);
  });

  it('allows non-war proposals after cooldown expires', () => {
    // standing = 80, proposalStanding = 75
    // last proposal on turn 5, current turn 10, expired
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 80,
          treaty: undefined,
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const treatyOffers = actions.filter((a) => a.type === 'offerTreaty');
    expect(treatyOffers.length).toBeGreaterThanOrEqual(1);
  });

  it('does not propose war when standing is positive', () => {
    const state = buildState({
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 50,
          treaty: undefined,
          lastProposalTurn: undefined,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const warOffers = actions.filter((a) => a.type === 'offerTreaty' && a.treatyType === 'war');
    expect(warOffers.length).toBe(0);
  });

  it('bypasses cooldown for war even with existing non-war treaty at low standing', () => {
    // At war with standing -40 on both sides, but current treaty is ceasefire
    // Ideal treaty for standing = -40 (shifted to -45) would be war
    // previousStanding = -30, standing = -40, delta = -10 < -2 → break check fires
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -40,
          previousStanding: -30,
          treaty: 'ceasefire',
          lastProposalTurn: 10,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    // Should either break ceasefire or offer war (war is below ceasefire in hierarchy)
    // Ideal for -45 standing is war (< ceasefire), so it should break the treaty
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBeGreaterThanOrEqual(1);
  });

  it('returns no actions when diplomaticStates is empty', () => {
    const state = buildState({
      diplomaticStates: [],
    });

    const actions = getDiplomacyActions(state);
    expect(actions).toEqual([]);
  });

  it('returns no actions when diplomaticStates is undefined', () => {
    const state = buildState({
      diplomaticStates: undefined,
    });

    const actions = getDiplomacyActions(state);
    expect(actions).toEqual([]);
  });
});

describe('getDiplomacyActions — cooldown bypass is war-only', () => {
  it('does not bypass cooldown for ceasefire proposals when no positive treaty in place', () => {
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -10,
          treaty: 'war',
          lastProposalTurn: 10,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const ceasefireOffers = actions.filter(
      (a) => a.type === 'offerTreaty' && a.treatyType === 'ceasefire'
    );
    // Standing = -10, proposed = -15, ceasefire threshold = -30, so ceasefire is ideal
    // But 'war' is not a positive treaty, so cooldown blocks it
    expect(ceasefireOffers.length).toBe(0);
  });

  it('does not bypass cooldown for peace proposals when no positive treaty in place', () => {
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 0,
          treaty: 'war',
          lastProposalTurn: 10,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const peaceOffers = actions.filter((a) => a.type === 'offerTreaty' && a.treatyType === 'peace');
    expect(peaceOffers.length).toBe(0);
  });
});

describe('getDiplomacyActions — positive standing action lifts cooldown', () => {
  it('bypasses cooldown when lastStandingImprovedTurn > lastProposalTurn', () => {
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 80,
          treaty: undefined,
          lastProposalTurn: 9,
          lastStandingImprovedTurn: 10,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const treatyOffers = actions.filter((a) => a.type === 'offerTreaty');
    expect(treatyOffers.length).toBeGreaterThanOrEqual(1);
  });

  it('does not bypass cooldown when lastStandingImprovedTurn <= lastProposalTurn', () => {
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 80,
          treaty: undefined,
          lastProposalTurn: 10,
          lastStandingImprovedTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const treatyOffers = actions.filter((a) => a.type === 'offerTreaty');
    expect(treatyOffers.length).toBe(0);
  });

  it('does not bypass when lastStandingImprovedTurn is undefined', () => {
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 80,
          treaty: undefined,
          lastProposalTurn: 10,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const treatyOffers = actions.filter((a) => a.type === 'offerTreaty');
    expect(treatyOffers.length).toBe(0);
  });
});

describe('getDiplomacyActions — must not break valid NAG at marginal standing', () => {
  it('does NOT break NAG when standing equals the NAG threshold (+10)', () => {
    // Standing = +10 is exactly the NAG threshold. proposalStanding with -5 offset = 5.
    // getIdealTreaty(5) would return 'peace' (below NAG). The bug: idealIdx(2) < currentIdx(3)
    // causes the AI to break. Fix: the -5 proposal offset must NOT apply to break decisions.
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 10,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });

  it('does NOT break NAG when standing is slightly above threshold (+14)', () => {
    // Standing = +14, proposalStanding with -5 = 9. getIdealTreaty(9) returns 'peace'.
    // Bug: this triggers a break. Standing is clearly within NAG range.
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 14,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });

  it('does NOT break NAG when standing at 0 (peace tier, only 1 level below)', () => {
    // Standing = 0, breakStanding = 5, getIdealTreaty(5) → peace (idx 2).
    // NAG is idx 3, so gap = 1. With 2-level requirement, won't break.
    // This prevents breaking over moderate standing erosion from passive decay.
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 0,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });

  it('DOES break NAG when standing drops to deep war level (-60)', () => {
    // Standing = -60, breakStanding = -55. getIdealTreaty(-55) → war (idx 0).
    // NAG is idx 3, gap = 3, which is >= 2. Breaking is justified.
    // previousStanding = +20, standing = -60, delta = -80 < -2 → break check fires
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -60,
          previousStanding: 20,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBeGreaterThanOrEqual(1);
  });

  it('does NOT break mutual_defense when standing at NAG threshold (+10)', () => {
    // Standing = +10, ideal is NAG. mutual_defense (idx 4) -> NAG (idx 3) is one level down.
    // Should NOT break — only two+ level downgrade should trigger break.
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 10,
          treaty: 'mutual_defense',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });

  it('DOES break mutual_defense when standing drops to war level (-40)', () => {
    // Standing = -40, breakStanding = -35. getIdealTreaty(-35) → war (idx 0).
    // mutual_defense is idx 4, gap = 4, which is >= 2. Breaking is justified.
    // previousStanding = +30, standing = -40, delta = -70 < -2 → break check fires
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -40,
          previousStanding: 30,
          treaty: 'mutual_defense',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBeGreaterThanOrEqual(1);
  });

  it('does NOT break NAG when standing delta was only -1.5 (below -2 threshold)', () => {
    // Standing dropped by 1.5. Even though standing is low, the delta gate
    // prevents the AI from breaking on small erosion (passive decay, minor skirmish).
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -10,
          previousStanding: -8.5,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });

  it('does NOT break when no previousStanding is available', () => {
    // Without previousStanding, delta defaults to 0, which is not < -2.
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -60,
          treaty: 'non_aggression',
          lastProposalTurn: 5,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });

  it('does NOT break high-standing NAG even after many turns of passive decay', () => {
    // Standing = +30 originally. After formation bonus, +37.
    // After several turns of 1% decay, still well above threshold.
    const state = buildState({
      turn: 20,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 35,
          treaty: 'non_aggression',
          lastProposalTurn: 15,
        },
      ],
    });

    const actions = getDiplomacyActions(state);
    const breakActions = actions.filter((a) => a.type === 'breakTreaty');
    expect(breakActions.length).toBe(0);
  });
});

describe('getDiplomacyActions — valid treaty transitions', () => {
  it('does not propose invalid peace or unintended war when no treaty exists', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: -5 }],
    });
    expect(getDiplomacyActions(state)).toEqual([]);
  });

  it('proposes non-aggression at positive standing with no treaty', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 20 }],
    });
    const offers = getDiplomacyActions(state);
    expect(offers).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'non_aggression',
    });
  });

  it('proposes ceasefire from war at moderately negative standing', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: -24, treaty: 'war' }],
    });
    const offers = getDiplomacyActions(state);
    expect(offers).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'ceasefire',
    });
  });

  it('proposes ceasefire from war when standing is below the peace threshold', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: -15, treaty: 'war' }],
    });
    const offers = getDiplomacyActions(state);
    expect(offers).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'ceasefire',
    });
  });

  it('proposes peace from war at neutral standing', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 0, treaty: 'war' }],
    });
    const offers = getDiplomacyActions(state);
    expect(offers).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'peace',
    });
  });
});

describe('getDiplomacyActions — treaty lock', () => {
  it('skips proposals and breaks while a treaty goodwill lock is active', () => {
    const lockedHigh = buildState({
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 60,
          treaty: 'non_aggression',
          tradeActive: false,
          treatyLocked: true,
        },
      ],
    });
    expect(getDiplomacyActions(lockedHigh)).toEqual([]);

    const lockedLow = buildState({
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -60,
          previousStanding: -40,
          treaty: 'alliance',
          treatyLocked: true,
        },
      ],
    });
    expect(getDiplomacyActions(lockedLow)).toEqual([]);
  });
});

describe('getDiplomacyActions — sweetener bridging', () => {
  it('offers a combat-blocking treaty when under attack and capacity covers the gap', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 0, underAttack: true, sweetenerCapacity: 10 }],
    });
    expect(getDiplomacyActions(state)).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'non_aggression',
    });
  });

  it('does not sweeten an offer when capacity cannot cover the gap', () => {
    const state = buildState({
      diplomaticStates: [{ opponentId: 2, standing: 0, underAttack: true, sweetenerCapacity: 5 }],
    });
    expect(getDiplomacyActions(state)).toEqual([]);
  });

  it('upgrades one tier using sweeteners instead of jumping to the highest affordable tier', () => {
    const state = buildState({
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 25,
          treaty: 'non_aggression',
          sweetenerCapacity: 60,
        },
      ],
    });
    const offers = getDiplomacyActions(state).filter((a) => a.type === 'offerTreaty');
    expect(offers).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'mutual_defense',
    });
    expect(offers.some((a) => a.type === 'offerTreaty' && a.treatyType === 'alliance')).toBe(false);
  });
});

describe('persistent diplomatic posture', () => {
  function advance(state: AiGameState) {
    const updates = advanceDiplomaticIntents(state, DEFAULT_TEST_CONFIG);
    for (const update of updates) {
      const dip = state.diplomaticStates.find((d) => d.opponentId === update.opponentId)!;
      dip.posture = update.posture;
      dip.pendingPosture = update.pendingPosture;
      dip.pendingPostureTurns = update.pendingPostureTurns;
      dip.postureChangedTurn = update.postureChangedTurn;
    }
    return state.diplomaticStates[0];
  }

  it('requires consecutive friendly turns before becoming friendly', () => {
    const state = buildState({
      turn: 1,
      diplomaticStates: [{ opponentId: 2, standing: 20 }],
    });
    expect(advance(state)).toMatchObject({
      posture: 'neutral',
      pendingPosture: 'friendly',
      pendingPostureTurns: 1,
    });
    expect(advance({ ...state, turn: 2 })).toMatchObject({
      posture: 'neutral',
      pendingPostureTurns: 2,
    });
    expect(advance({ ...state, turn: 3 })).toMatchObject({
      posture: 'friendly',
      pendingPosture: undefined,
      pendingPostureTurns: 0,
    });
  });

  it('requires consecutive hostile turns before becoming hostile', () => {
    const state = buildState({
      turn: 1,
      diplomaticStates: [{ opponentId: 2, standing: -45 }],
    });
    expect(advance(state).posture).toBe('neutral');
    advance({ ...state, turn: 2 });
    expect(advance({ ...state, turn: 3 }).posture).toBe('hostile');
  });

  it('does not seek peace before the war commitment or hysteresis expires', () => {
    const state = buildState({
      turn: 2,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 50,
          treaty: 'war',
          treatyCreatedTurn: 0,
          posture: 'war',
        },
      ],
    });
    expect(advance(state)).toMatchObject({ posture: 'war', pendingPosture: undefined });

    state.turn = 8;
    state.turn = 8;
    expect(advance(state)).toMatchObject({ posture: 'war', pendingPosture: 'seeking_peace' });
    state.turn = 9;
    advance(state);
    state.turn = 10;
    expect(advance(state)).toMatchObject({ posture: 'seeking_peace', pendingPosture: undefined });
  });

  it('keeps attacking during war but stops and offers peace once seeking peace', () => {
    const warState = buildState({
      turn: 20,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 50,
          treaty: 'war',
          treatyCreatedTurn: 0,
          posture: 'war',
        },
      ],
    });
    expect(getDiplomacyActions(warState)).toEqual([]);

    const peaceState = buildState({
      turn: 20,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: -20,
          treaty: 'war',
          treatyCreatedTurn: 0,
          posture: 'seeking_peace',
        },
      ],
    });
    const actions = getDiplomacyActions(peaceState);
    expect(actions).toContainEqual({
      type: 'offerTreaty',
      opponentId: 2,
      treatyType: 'ceasefire',
    });
  });

  it('does not propose treaties while hostile or during a change cooldown', () => {
    const hostile = buildState({
      turn: 20,
      diplomaticStates: [{ opponentId: 2, standing: -80, posture: 'hostile' }],
    });
    expect(getDiplomacyActions(hostile)).toEqual([]);

    const cooldown = buildState({
      turn: 10,
      diplomaticStates: [{ opponentId: 2, standing: 50, posture: 'friendly', lastProposalTurn: 8 }],
    });
    expect(getDiplomacyActions(cooldown)).toEqual([]);
  });

  it('does not upgrade a treaty during the formation grace period', () => {
    const state = buildState({
      turn: 10,
      diplomaticStates: [
        {
          opponentId: 2,
          standing: 50,
          treaty: 'peace',
          posture: 'friendly',
          treatyCreatedTurn: 9,
        },
      ],
    });
    expect(getDiplomacyActions(state)).toEqual([]);
  });
});
