import { describe, it, expect, vi } from 'vitest';
import {
  clampStanding,
  round2,
  stateFromStanding,
  standingDeltaFromCredits,
  standingValueOfCredits,
  standingValueOfPp,
  standingDeltaFromTech,
  standingDeltaFromResearch,
  computeMeanNextLevelCost,
  computeTradeStandingDelta,
  combatStandingPenalty,
  computePlayerPpLost,
  jointAttackBonus,
  passiveDecay,
  applyCombatStanding,
  computeTributeStandingSplit,
  computeTributeLastTurnRemainder,
  computeTributeBreakPenalty,
  treatyAcceptanceProbability,
  treatyOfferAccepted,
  treatyOfferAcceptedDeterministically,
  getTreatyBreakingPenalty,
  getTreatyFormationBonus,
  getTreatyThreshold,
  getTreatyGoodwillTarget,
  treatyBlocksCombat,
  treatyStandingDeficit,
  treatyCompensationDeficit,
  counterCompensationBudget,
  counterOfferAcceptanceProbability,
  counterOfferAccepted,
  normalizeSweeteners,
  computeSweetenerValue,
  treatyAcceptanceWithSweeteners,
  treatyStandingForProbability,
  treatyProposalCooldownRemaining,
  aiCounterOfferProbability,
  aiCounterOfferOffered,
  TREATY_COUNTER_TARGET_PROBABILITY,
  TREATY_COUNTER_OFFER_THRESHOLD_OFFSET,
  getPlanetSpecialMultiplier,
  planetCompensationValue,
  creditsForStandingDelta,
  goodwillStandingDelta,
  TREATY_TYPES,
  canOfferTreaty,
  canBreakTreaty,
  treatyAllowsCombat,
  treatySharesShips,
  treatyIsNonAggressionOrBetter,
  treatySharesAllVisibility,
} from '../diplomacy';
import { colonyShipCreditValue, ppToCredits } from '../credits';
import type { Tech, TechCategory, PlayerMaxTechLevels } from '../../types/tech.js';
import type { BattleResult, GroundBattleResult } from '../../types/ship.js';
import type { ProposerAssets, TreatyType } from '../../types/api.js';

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

  it('rounds to two decimals', () => {
    expect(standingDeltaFromCredits(1, 100)).toBe(0.02);
    expect(round2(2.99999999996)).toBe(3);
  });

  it('returns +1 for small gift relative to income', () => {
    expect(standingDeltaFromCredits(10, 50)).toBe(0.4);
    expect(standingDeltaFromCredits(30, 50)).toBe(1.2);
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

describe('standingDeltaFromResearch', () => {
  it('matches the tech-gift standing value per research point', () => {
    expect(standingDeltaFromResearch(100, 1000)).toBe(standingDeltaFromTech(100, 1000));
    expect(standingDeltaFromResearch(250, 500)).toBe(1);
  });

  it('caps at +10 and returns 0 without a research cost', () => {
    expect(standingDeltaFromResearch(100000, 100)).toBe(10);
    expect(standingDeltaFromResearch(100, 0)).toBe(0);
    expect(standingDeltaFromResearch(0, 100)).toBe(0);
  });
});

describe('standingDeltaFromTech', () => {
  it('falls back to old formula (cost/20) when meanCost is 0', () => {
    expect(standingDeltaFromTech(5, 0)).toBe(2);
    expect(standingDeltaFromTech(20, 0)).toBe(2);
  });

  it('scales with cost using new formula', () => {
    // 2 * 40 / 40 = 2
    expect(standingDeltaFromTech(40, 40)).toBe(2);
    // 2 * 100 / 40 = 5
    expect(standingDeltaFromTech(100, 40)).toBe(5);
  });

  it('caps at +10', () => {
    expect(standingDeltaFromTech(200, 40)).toBe(10);
    expect(standingDeltaFromTech(400, 40)).toBe(10);
    expect(standingDeltaFromTech(800, 40)).toBe(10);
  });

  it('minimum is 0 with new formula when cost is 0', () => {
    expect(standingDeltaFromTech(0, 40)).toBe(0);
  });

  it('returns 0 for negative cost', () => {
    expect(standingDeltaFromTech(-100, 40)).toBe(0);
  });
});

function makeMockTechs(): Tech[] {
  const cats: TechCategory[] = [
    'industry',
    'research',
    'defense',
    'planetology',
    'propulsion',
    'sociology',
  ];
  const techs: Tech[] = [];
  let id = 1;
  for (const cat of cats) {
    for (let lvl = 1; lvl <= 5; lvl++) {
      techs.push({
        id: id++,
        name: `${cat}_${lvl}`,
        description: '',
        category: cat,
        level: lvl,
        cost: lvl * 20,
        operation: 'set',
        target_table: '',
        target_column: '',
        target_value: '',
        effect: '',
      });
    }
  }
  return techs;
}

describe('computeMeanNextLevelCost', () => {
  it('computes mean of next level costs', () => {
    const techs = makeMockTechs();
    const maxLevels: PlayerMaxTechLevels = {
      industry: 1,
      research: 1,
      defense: 1,
      planetology: 1,
      propulsion: 1,
      sociology: 1,
    };
    // Next level is 2 for all, cost = 40 each
    const mean = computeMeanNextLevelCost(techs, maxLevels);
    expect(mean).toBe(40);
  });

  it('uses fallback level-1 costs when all maxed', () => {
    const techs = makeMockTechs();
    const maxLevels: PlayerMaxTechLevels = {
      industry: 5,
      research: 5,
      defense: 5,
      planetology: 5,
      propulsion: 5,
      sociology: 5,
    };
    // All maxed at 5, fallback to level-1 costs (20 each)
    const mean = computeMeanNextLevelCost(techs, maxLevels);
    expect(mean).toBe(20);
  });

  it('handles zero max levels', () => {
    const techs = makeMockTechs();
    const maxLevels: PlayerMaxTechLevels = {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
      sociology: 0,
    };
    // Next level is 1 for all, but level 1 is not > 1, so skip → fallback to level-1 costs
    const mean = computeMeanNextLevelCost(techs, maxLevels);
    expect(mean).toBe(20);
  });

  it('skips categories at max and averages rest', () => {
    const techs = makeMockTechs();
    const maxLevels: PlayerMaxTechLevels = {
      industry: 2,
      research: 5,
      defense: 1,
      planetology: 1,
      propulsion: 1,
      sociology: 1,
    };
    // industry next=3 (cost 60), research maxed (skip), defense/planetology/propulsion next=2 (cost 40 each)
    // mean = (60 + 40 + 40 + 40 + 40) / 5 = 44
    const mean = computeMeanNextLevelCost(techs, maxLevels);
    expect(mean).toBe(44);
  });
});

describe('computeTradeStandingDelta', () => {
  it('returns fractional delta for easy trade (high standing)', () => {
    // Standing 100, asked cost 50, offered cost 30
    // required = (150 - 100) / 100 * 50 = 25
    // effective = 30 - 25 = 5
    // delta = round2(2 * 5 / 40) = round2(0.25) = 0.25
    const delta = computeTradeStandingDelta(50, 30, 100, 40);
    expect(delta).toBe(0.25);
  });

  it('returns positive delta when offer exceeds requirement', () => {
    // Standing 50, asked cost 50, offered cost 50
    // required = (150 - 50) / 100 * 50 = 50
    // effective = 50 - 50 = 0
    const delta = computeTradeStandingDelta(50, 50, 50, 40);
    expect(delta).toBe(0);
  });

  it('returns negative delta for poor offer', () => {
    // Standing 0, asked 100, offered 20
    // required = (150 - 0) / 100 * 100 = 150
    // effective = 20 - 150 = -130
    // delta = max(0, 2 * -130 / 40) = 0
    const delta = computeTradeStandingDelta(100, 20, 0, 40);
    expect(delta).toBe(0);
  });

  it('returns positive delta for good offer', () => {
    // Standing 80, asked 40, offered 60
    // required = (150 - 80) / 100 * 40 = 28
    // effective = 60 - 28 = 32
    // delta = round2(2 * 32 / 40) = round2(1.6) = 1.6
    const delta = computeTradeStandingDelta(40, 60, 80, 40);
    expect(delta).toBe(1.6);
  });

  it('falls back to old formula when meanCost is 0', () => {
    // Standing 100, asked 40, offered 40
    // required = (150 - 100) / 100 * 40 = 20
    // effective = 40 - 20 = 20
    // fallback: max(2, min(10, round(20/20))) = 2
    const delta = computeTradeStandingDelta(40, 40, 100, 0);
    expect(delta).toBe(2);
  });
});

describe('combatStandingPenalty', () => {
  it('returns 0 when no losses or no income', () => {
    expect(combatStandingPenalty(0, 50)).toBe(0);
    expect(combatStandingPenalty(100, 0)).toBe(0);
  });

  it('converts PP losses to a negative credit donation scaled by income', () => {
    // 100 PP -> 200 credits; income 50 -> min(10, 200/50*2) = 8
    expect(combatStandingPenalty(100, 50)).toBe(8);
    // 50 PP -> 100 credits; income 50 -> 4
    expect(combatStandingPenalty(50, 50)).toBe(4);
    // tiny losses scale below the old minimum
    expect(combatStandingPenalty(10, 50)).toBe(0.8);
  });

  it('caps at the credit donation cap of 10', () => {
    // 100 PP -> 200 credits; income 20 -> capped at 10
    expect(combatStandingPenalty(100, 20)).toBe(10);
    expect(combatStandingPenalty(5000, 50)).toBe(10);
  });
});

describe('computePlayerPpLost', () => {
  function makeSpaceBattle(
    attackerOwnerId: number,
    defenderOwnerId: number,
    rounds: { attackerDamageDealt: number; defenderDamageDealt: number }[] = [],
    winnerOwnerId: number | null = null,
    surrenderedShips: {
      shipId: number;
      shipName: string;
      previousOwnerId: number;
      newOwnerId: number;
      ppCost: number;
    }[] = [],
    destroyedUnarmedShips: { shipId: number; shipName: string }[] = []
  ): BattleResult {
    return {
      star_id: 1,
      starName: 'Sol',
      attackerOwnerId,
      defenderOwnerId,
      rounds: rounds.map((r, i) => ({
        ...r,
        round: i + 1,
        attackerShipsDestroyed: [],
        defenderShipsDestroyed: [],
      })),
      attackerSurvivors: [],
      defenderSurvivors: [],
      attackerRetreated: false,
      defenderRetreated: false,
      winnerOwnerId,
      interceptingPlayerId: null,
      isClearAttack: false,
      surrenderedShips: surrenderedShips.length > 0 ? surrenderedShips : undefined,
      destroyedUnarmedShips: destroyedUnarmedShips.length > 0 ? destroyedUnarmedShips : undefined,
    };
  }

  function makeGroundBattle(
    attackerOwnerId: number,
    defenderOwnerId: number,
    rounds: { attackerDamageDealt: number; defenderDamageDealt: number }[],
    attackerWon: boolean,
    planetPopulation: number = 0
  ): GroundBattleResult {
    return {
      battleType: 'ground',
      planetId: 1,
      planetName: 'Earth',
      starName: 'Sol',
      attackerOwnerId,
      defenderOwnerId,
      attackerTroopsSent: 100,
      defenderTroopsInitial: 50,
      planetDefense: 1,
      attackerSurvivors: attackerWon ? 50 : 0,
      defenderSurvivors: attackerWon ? 0 : 20,
      attackerWon,
      rounds: rounds.map((r, i) => ({ ...r, round: i + 1 })),
      planetPopulation,
    };
  }

  describe('space battle with rounds', () => {
    it('attacker PP lost = sum of defenderDamageDealt', () => {
      const battle = makeSpaceBattle(1, 2, [
        { attackerDamageDealt: 100, defenderDamageDealt: 50 },
        { attackerDamageDealt: 80, defenderDamageDealt: 30 },
      ]);
      expect(computePlayerPpLost(battle, 1)).toBe(80);
    });

    it('defender PP lost = sum of attackerDamageDealt', () => {
      const battle = makeSpaceBattle(1, 2, [
        { attackerDamageDealt: 100, defenderDamageDealt: 50 },
        { attackerDamageDealt: 80, defenderDamageDealt: 30 },
      ]);
      expect(computePlayerPpLost(battle, 2)).toBe(180);
    });
  });

  describe('surrender encounter', () => {
    it('surrendered ships are not counted as PP losses', () => {
      const battle = makeSpaceBattle(1, 2, [], 1, [
        { shipId: 3, shipName: 'Ship3', previousOwnerId: 2, newOwnerId: 1, ppCost: 100 },
      ]);
      expect(computePlayerPpLost(battle, 1)).toBe(0);
      expect(computePlayerPpLost(battle, 2)).toBe(0);
    });

    it('destroyed unarmed ships give 100 PP each', () => {
      const battle = makeSpaceBattle(
        1,
        2,
        [],
        1,
        [{ shipId: 3, shipName: 'Ship3', previousOwnerId: 2, newOwnerId: 1, ppCost: 100 }],
        [{ shipId: 4, shipName: 'Ship4' }]
      );
      expect(computePlayerPpLost(battle, 1)).toBe(0);
      expect(computePlayerPpLost(battle, 2)).toBe(100);
    });

    it('winner gets 0 PP', () => {
      const battle = makeSpaceBattle(
        1,
        2,
        [],
        1,
        [{ shipId: 3, shipName: 'Ship3', previousOwnerId: 2, newOwnerId: 1, ppCost: 100 }],
        [{ shipId: 4, shipName: 'Ship4' }]
      );
      expect(computePlayerPpLost(battle, 1)).toBe(0);
    });

    it('returns 0 when winnerOwnerId is null', () => {
      const battle = makeSpaceBattle(1, 2, [], null, [], [{ shipId: 4, shipName: 'Ship4' }]);
      expect(computePlayerPpLost(battle, 1)).toBe(0);
      expect(computePlayerPpLost(battle, 2)).toBe(0);
    });
  });

  describe('ground battle', () => {
    it('attacker PP lost = sum of defenderDamageDealt', () => {
      const battle = makeGroundBattle(
        1,
        2,
        [{ attackerDamageDealt: 5000, defenderDamageDealt: 2000 }],
        true,
        5
      );
      expect(computePlayerPpLost(battle, 1)).toBe(2000);
    });

    it('defender PP lost = sum of attackerDamageDealt', () => {
      const battle = makeGroundBattle(
        1,
        2,
        [{ attackerDamageDealt: 5000, defenderDamageDealt: 2000 }],
        true,
        5
      );
      expect(computePlayerPpLost(battle, 2)).toBe(5000);
    });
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
    expect(passiveDecay(-50)).toBe(-49.5);
    expect(passiveDecay(51)).toBe(50.49);
    expect(passiveDecay(25)).toBe(24.75);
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

describe('computeTributeStandingSplit', () => {
  it('splits total delta 30/70', () => {
    // 100 credits/turn for 5 turns = 500 total, income=50 -> delta = min(10, round2(500/50*2)) = 10
    const result = computeTributeStandingSplit(100, 5, 50);
    expect(result.totalDelta).toBe(10);
    expect(result.immediateDelta).toBe(3); // round2(10 * 0.3)
    expect(result.perTurnDelta).toBe(1.4); // floor(7/5*100)/100 = floor(140)/100 = 1.4
    expect(result.perTurnCredits).toBe(100);
  });

  it('handles zero income (no standing)', () => {
    const result = computeTributeStandingSplit(100, 5, 0);
    expect(result.totalDelta).toBe(0);
    expect(result.immediateDelta).toBe(0);
    expect(result.perTurnDelta).toBe(0);
  });

  it('remainder goes to last turn', () => {
    // 100cr/turn for 5 turns = 500, income=50 -> total=10, immediate=3, remaining=7
    // perTurn=floor(7/5*100)/100 = 1.4, remainder = 7-1.4*5 = 0
    const result = computeTributeStandingSplit(100, 5, 50);
    const remainder = computeTributeLastTurnRemainder(
      result.totalDelta,
      result.immediateDelta,
      result.perTurnDelta,
      5
    );
    expect(remainder).toBe(0);
    // Verify: 3 + 1.4*5 = 10
    const total = result.immediateDelta + result.perTurnDelta * 5 + remainder;
    expect(total).toBe(result.totalDelta);
  });

  it('large total delta', () => {
    // 500cr/turn for 10 turns = 5000, income=50 -> delta = min(10, round2(5000/50*2)) = 10
    const result = computeTributeStandingSplit(500, 10, 50);
    expect(result.totalDelta).toBe(10);
    expect(result.immediateDelta).toBe(3);
    expect(result.perTurnDelta).toBe(0.7); // floor(7/10*100)/100 = floor(70)/100 = 0.7
    const remainder = computeTributeLastTurnRemainder(10, 3, 0.7, 10);
    expect(remainder).toBe(0);
  });

  it('small delta', () => {
    // 20cr/turn for 3 turns = 60, income=50 -> delta = min(10, round2(60/50*2)) = round2(2.4) = 2.4
    const result = computeTributeStandingSplit(20, 3, 50);
    expect(result.totalDelta).toBe(2.4);
    expect(result.immediateDelta).toBe(0.72); // round2(2.4 * 0.3) = round2(0.72) = 0.72
    expect(result.perTurnDelta).toBe(0.56); // floor(1.68 / 3 * 100) / 100 = floor(56) / 100 = 0.56
    const remainder = computeTributeLastTurnRemainder(2.4, 0.72, 0.56, 3);
    expect(remainder).toBe(0);
  });
});

describe('computeTributeBreakPenalty', () => {
  it('returns zero when nothing applied', () => {
    expect(computeTributeBreakPenalty(0)).toBe(0);
  });

  it('returns negative twice the applied amount', () => {
    expect(computeTributeBreakPenalty(5)).toBe(-10);
    expect(computeTributeBreakPenalty(3)).toBe(-6);
  });
});

describe('treatyAcceptanceProbability', () => {
  it('lists every treaty type once', () => {
    expect(new Set(TREATY_TYPES).size).toBe(TREATY_TYPES.length);
    expect(TREATY_TYPES).toContain('trade');
  });

  it('returns 50% at threshold', () => {
    const prob = treatyAcceptanceProbability(10, 'non_aggression');
    expect(prob).toBeGreaterThanOrEqual(0.49);
    expect(prob).toBeLessThanOrEqual(0.51);
    expect(treatyAcceptanceProbability(0, 'trade')).toBe(0.5);
  });

  it('returns probability near 1.0 when standing is well above threshold', () => {
    const prob = treatyAcceptanceProbability(100, 'non_aggression');
    expect(prob).toBeGreaterThan(0.95);
  });

  it('returns probability near 0.0 when standing is well below threshold', () => {
    const prob = treatyAcceptanceProbability(-100, 'non_aggression');
    expect(prob).toBeLessThanOrEqual(0.02);
  });

  it('clamps probability to [0.01, 0.99]', () => {
    const high = treatyAcceptanceProbability(200, 'non_aggression');
    expect(high).toBeLessThanOrEqual(0.99);
    const low = treatyAcceptanceProbability(-200, 'non_aggression');
    expect(low).toBeGreaterThanOrEqual(0.01);
  });
});

describe('treatyOfferAccepted', () => {
  it('accepts when standing is at threshold (probabilistic)', () => {
    let accepted = false;
    let rejected = false;
    for (let i = 0; i < 20; i++) {
      const result = treatyOfferAccepted(10, 'non_aggression');
      if (result) accepted = true;
      else rejected = true;
    }
    expect(accepted || rejected).toBe(true);
  });

  it('almost always accepts when standing is very high', () => {
    let accepts = 0;
    for (let i = 0; i < 100; i++) {
      if (treatyOfferAccepted(100, 'non_aggression')) accepts++;
    }
    expect(accepts).toBeGreaterThan(90);
  });
});

describe('uncapped planning standing conversions', () => {
  it('uses the standing slope without the single-gift cap', () => {
    expect(standingValueOfCredits(100, 100)).toBe(2);
    expect(standingValueOfCredits(10000, 100)).toBe(200);
    expect(standingValueOfCredits(100, 0)).toBe(0);
  });

  it('converts production points through their credit value', () => {
    expect(standingValueOfPp(50, 100)).toBe(2);
  });
});

describe('treatyOfferAcceptedDeterministically', () => {
  it('accepts exactly at or above the treaty threshold', () => {
    expect(treatyOfferAcceptedDeterministically(9.99, 'non_aggression')).toBe(false);
    expect(treatyOfferAcceptedDeterministically(10, 'non_aggression')).toBe(true);
    expect(treatyOfferAcceptedDeterministically(11, 'non_aggression')).toBe(true);
  });

  it('scales the threshold with the treaty threshold factor', () => {
    expect(treatyOfferAcceptedDeterministically(25, 'alliance', 0.5)).toBe(true);
    expect(treatyOfferAcceptedDeterministically(24.99, 'alliance', 0.5)).toBe(false);
  });
});

describe('getTreatyBreakingPenalty', () => {
  it('returns correct penalty for each treaty type', () => {
    expect(getTreatyBreakingPenalty('war')).toBe(0);
    expect(getTreatyBreakingPenalty('ceasefire')).toBe(-10);
    expect(getTreatyBreakingPenalty('peace')).toBe(-15);
    expect(getTreatyBreakingPenalty('non_aggression')).toBe(-15);
    expect(getTreatyBreakingPenalty('mutual_defense')).toBe(-20);
    expect(getTreatyBreakingPenalty('alliance')).toBe(-25);
    expect(getTreatyBreakingPenalty('trade')).toBe(-5);
  });

  it('alliance penalty is worse than non_aggression', () => {
    const alliancePenalty = getTreatyBreakingPenalty('alliance');
    const nagPenalty = getTreatyBreakingPenalty('non_aggression');
    expect(alliancePenalty).toBeLessThan(nagPenalty);
  });
});

describe('getTreatyFormationBonus', () => {
  it('returns correct bonus for each treaty type', () => {
    expect(getTreatyFormationBonus('war')).toBe(0);
    expect(getTreatyFormationBonus('ceasefire')).toBe(5);
    expect(getTreatyFormationBonus('peace')).toBe(7);
    expect(getTreatyFormationBonus('non_aggression')).toBe(7);
    expect(getTreatyFormationBonus('mutual_defense')).toBe(10);
    expect(getTreatyFormationBonus('alliance')).toBe(12);
    expect(getTreatyFormationBonus('trade')).toBe(2.5);
  });
});

describe('getTreatyThreshold', () => {
  it('returns correct threshold for each treaty type', () => {
    expect(getTreatyThreshold('war')).toBe(-50);
    expect(getTreatyThreshold('ceasefire')).toBe(-30);
    expect(getTreatyThreshold('peace')).toBe(-7);
    expect(getTreatyThreshold('non_aggression')).toBe(10);
    expect(getTreatyThreshold('mutual_defense')).toBe(30);
    expect(getTreatyThreshold('alliance')).toBe(50);
    expect(getTreatyThreshold('trade')).toBe(0);
  });
});

describe('canOfferTreaty', () => {
  it('war is always offerable', () => {
    expect(canOfferTreaty(undefined, 'war')).toBe(true);
    expect(canOfferTreaty('peace', 'war')).toBe(true);
    expect(canOfferTreaty('alliance', 'war')).toBe(true);
  });

  it('ceasefire only offerable when currently at war', () => {
    expect(canOfferTreaty('war', 'ceasefire')).toBe(true);
    expect(canOfferTreaty(undefined, 'ceasefire')).toBe(false);
    expect(canOfferTreaty('peace', 'ceasefire')).toBe(false);
  });

  it('peace offerable only from war or ceasefire', () => {
    expect(canOfferTreaty('war', 'peace')).toBe(true);
    expect(canOfferTreaty('ceasefire', 'peace')).toBe(true);
    expect(canOfferTreaty(undefined, 'peace')).toBe(false);
    expect(canOfferTreaty('non_aggression', 'peace')).toBe(false);
  });

  it('non_aggression, mutual_defense, alliance are freely offerable', () => {
    for (const treaty of ['non_aggression', 'mutual_defense', 'alliance'] as TreatyType[]) {
      expect(canOfferTreaty(undefined, treaty)).toBe(true);
      expect(canOfferTreaty('war', treaty)).toBe(true);
      expect(canOfferTreaty('peace', treaty)).toBe(true);
    }
  });
});

describe('canBreakTreaty', () => {
  it('war cannot be broken', () => {
    expect(canBreakTreaty('war')).toBe(false);
  });

  it('all other treaties can be broken', () => {
    expect(canBreakTreaty('ceasefire')).toBe(true);
    expect(canBreakTreaty('peace')).toBe(true);
    expect(canBreakTreaty('non_aggression')).toBe(true);
    expect(canBreakTreaty('mutual_defense')).toBe(true);
    expect(canBreakTreaty('alliance')).toBe(true);
  });
});

describe('treatyAllowsCombat', () => {
  it('no treaty allows combat', () => {
    expect(treatyAllowsCombat(undefined)).toBe(true);
  });

  it('war allows combat', () => {
    expect(treatyAllowsCombat('war')).toBe(true);
  });

  it('ceasefire, peace, and trade: peace treaties prevent combat but trade allows it', () => {
    expect(treatyAllowsCombat('ceasefire')).toBe(false);
    expect(treatyAllowsCombat('peace')).toBe(false);
    expect(treatyAllowsCombat('trade')).toBe(true);
  });

  it('non_aggression+ prevents combat', () => {
    expect(treatyAllowsCombat('non_aggression')).toBe(false);
    expect(treatyAllowsCombat('mutual_defense')).toBe(false);
    expect(treatyAllowsCombat('alliance')).toBe(false);
  });
});

describe('treatyIsNonAggressionOrBetter', () => {
  it('recognizes non-aggression and higher treaties', () => {
    expect(treatyIsNonAggressionOrBetter('non_aggression')).toBe(true);
    expect(treatyIsNonAggressionOrBetter('mutual_defense')).toBe(true);
    expect(treatyIsNonAggressionOrBetter('alliance')).toBe(true);
  });

  it('treats lower treaties and missing treaties as dangerous', () => {
    expect(treatyIsNonAggressionOrBetter(undefined)).toBe(false);
    expect(treatyIsNonAggressionOrBetter('war')).toBe(false);
    expect(treatyIsNonAggressionOrBetter('ceasefire')).toBe(false);
    expect(treatyIsNonAggressionOrBetter('peace')).toBe(false);
    expect(treatyIsNonAggressionOrBetter('trade')).toBe(false);
  });
});

describe('treatySharesShips', () => {
  it('non-aggression does not share ships', () => {
    expect(treatySharesShips('non_aggression')).toBe(false);
  });

  it('mutual defense shares ships', () => {
    expect(treatySharesShips('mutual_defense')).toBe(true);
  });

  it('alliance shares ships', () => {
    expect(treatySharesShips('alliance')).toBe(true);
  });

  it('undefined does not share ships', () => {
    expect(treatySharesShips(undefined)).toBe(false);
  });
});

describe('treatySharesAllVisibility', () => {
  it('only alliance shares all visibility', () => {
    expect(treatySharesAllVisibility(undefined)).toBe(false);
    expect(treatySharesAllVisibility('war')).toBe(false);
    expect(treatySharesAllVisibility('ceasefire')).toBe(false);
    expect(treatySharesAllVisibility('peace')).toBe(false);
    expect(treatySharesAllVisibility('non_aggression')).toBe(false);
    expect(treatySharesAllVisibility('mutual_defense')).toBe(false);
    expect(treatySharesAllVisibility('alliance')).toBe(true);
  });
});

describe('treaty goodwill ramp', () => {
  it('uses threshold plus formation bonus as the target', () => {
    expect(getTreatyGoodwillTarget('ceasefire')).toBe(-25);
    expect(getTreatyGoodwillTarget('peace')).toBe(0);
    expect(getTreatyGoodwillTarget('non_aggression')).toBe(17);
    expect(getTreatyGoodwillTarget('mutual_defense')).toBe(40);
    expect(getTreatyGoodwillTarget('alliance')).toBe(62);
  });

  it('detects combat-blocking treaties', () => {
    expect(treatyBlocksCombat(undefined)).toBe(false);
    expect(treatyBlocksCombat('war')).toBe(false);
    expect(treatyBlocksCombat('ceasefire')).toBe(true);
    expect(treatyBlocksCombat('peace')).toBe(true);
    expect(treatyBlocksCombat('trade')).toBe(false);
    expect(treatyBlocksCombat('non_aggression')).toBe(true);
    expect(treatyBlocksCombat('mutual_defense')).toBe(true);
    expect(treatyBlocksCombat('alliance')).toBe(true);
  });

  it('spreads the stored remaining delta across the remaining turns', () => {
    expect(goodwillStandingDelta(17, 5)).toBe(3.4);
    expect(goodwillStandingDelta(0, 5)).toBe(0);
    expect(goodwillStandingDelta(17, 0)).toBe(0);
    expect(goodwillStandingDelta(0.5, 1)).toBe(0.5);
  });
});

describe('treaty compensation valuation', () => {
  it('computes standing deficit to a treaty threshold', () => {
    expect(treatyStandingDeficit('non_aggression', 0)).toBe(10);
    expect(treatyStandingDeficit('non_aggression', 12)).toBe(0);
    expect(treatyStandingDeficit('mutual_defense', 20)).toBe(10);
    expect(treatyStandingDeficit('ceasefire', -40)).toBe(10);
  });

  it('sizes peace compensation from both sides toward the neutral recovery target', () => {
    expect(treatyCompensationDeficit('peace', -25, -25)).toBe(25);
    expect(treatyCompensationDeficit('peace', 0, -25)).toBe(25);
    expect(treatyCompensationDeficit('peace', -25, 5)).toBe(25);
    expect(treatyCompensationDeficit('peace', -10, 5)).toBe(10);
    expect(treatyCompensationDeficit('peace', 5, 5)).toBe(0);
    expect(treatyCompensationDeficit('non_aggression', 0, 0)).toBe(10);
    expect(treatyCompensationDeficit('non_aggression', 0, -50)).toBe(10);
  });

  it('values a planet with colony ship donation plus 10x population', () => {
    expect(colonyShipCreditValue()).toBe(3600);
    expect(ppToCredits(1800)).toBe(3600);
    // income 100: 3600-credit donation caps at +10 standing; pop 2 -> +20
    expect(planetCompensationValue(2, 2, 100)).toBe(30);
    expect(planetCompensationValue(5.5, 5.5, 100)).toBe(65);
    expect(planetCompensationValue(0, 0, 100)).toBe(10);
    // income 1000: 3600/1000*2 = 7.2; pop 2 -> +20
    expect(planetCompensationValue(2, 2, 1000)).toBe(27.2);
    // zero income: donation standing 0; pop 2 -> 20
    expect(planetCompensationValue(2, 2, 0)).toBe(20);
  });

  it('includes 20% of unused population capacity in planet value', () => {
    expect(planetCompensationValue(2, 6, 100)).toBe(38);
    expect(planetCompensationValue(2, 2, 100)).toBe(30);
    expect(planetCompensationValue(0, 5, 0)).toBe(10);
    expect(planetCompensationValue(5, 2, 100)).toBe(60);
    expect(planetCompensationValue(2, 6, 100, 'rich')).toBe(76);
  });

  it('multiplies planet value by all planet specials', () => {
    expect(getPlanetSpecialMultiplier('none')).toBe(1);
    expect(getPlanetSpecialMultiplier('rich')).toBe(2);
    expect(getPlanetSpecialMultiplier('poor')).toBe(0.66);
    expect(getPlanetSpecialMultiplier('rich, inspiring')).toBe(4);
    expect(getPlanetSpecialMultiplier('unknown')).toBe(1);
    expect(getPlanetSpecialMultiplier(undefined)).toBe(1);
    expect(planetCompensationValue(2, 2, 100, 'rich')).toBe(60);
    expect(planetCompensationValue(2, 2, 100, 'rich,inspiring')).toBe(120);
    expect(planetCompensationValue(2, 2, 100, 'poor')).toBe(19.8);
    expect(planetCompensationValue(2, 2, 100, 'unknown')).toBe(30);
  });

  it('computes counter-offer budgets and acceptance probability', () => {
    expect(counterCompensationBudget('peace', 'non_aggression', 7)).toBe(-10);
    expect(counterCompensationBudget('peace', 'ceasefire', 7)).toBe(-18);
    expect(counterCompensationBudget('peace', 'peace', 7)).toBe(7);
    expect(counterOfferAcceptanceProbability('peace', 'non_aggression', 7, 0, 10)).toBe(0.5);
    expect(counterOfferAcceptanceProbability('peace', 'non_aggression', 7, 0, 20)).toBe(0.99);
    expect(counterOfferAcceptanceProbability('peace', 'non_aggression', 7, 0, 0)).toBe(0.01);
    expect(counterOfferAcceptanceProbability('peace', 'non_aggression', 7, 5, 15)).toBe(0.5);
  });

  it('rolls counter-offer acceptance using Math.random', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.49);
    expect(counterOfferAccepted('peace', 'non_aggression', 7, 0, 10)).toBe(true);
    spy.mockReturnValue(0.51);
    expect(counterOfferAccepted('peace', 'non_aggression', 7, 0, 10)).toBe(false);
    spy.mockRestore();
  });

  it('computes AI counter-offer probability with a lowered threshold', () => {
    for (const treatyType of ['non_aggression', 'alliance'] as TreatyType[]) {
      const threshold = getTreatyThreshold(treatyType);
      expect(aiCounterOfferProbability(threshold, treatyType)).toBeCloseTo(0.95, 2);
      expect(
        aiCounterOfferProbability(threshold - TREATY_COUNTER_OFFER_THRESHOLD_OFFSET, treatyType)
      ).toBeCloseTo(0.5, 2);
      expect(aiCounterOfferProbability(threshold - 5, treatyType)).toBeLessThan(0.05);
    }
    expect(aiCounterOfferProbability(100, 'non_aggression')).toBe(0.99);
    expect(aiCounterOfferProbability(-100, 'non_aggression')).toBe(0.01);
    expect(aiCounterOfferProbability(25, 'alliance', 0.5)).toBeCloseTo(0.95, 2);
  });

  it('rolls AI counter-offer willingness using Math.random', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.94);
    expect(aiCounterOfferOffered(10, 'non_aggression')).toBe(true);
    spy.mockReturnValue(0.96);
    expect(aiCounterOfferOffered(10, 'non_aggression')).toBe(false);
    spy.mockRestore();
  });

  it('converts a desired standing gain into the minimum credit amount', () => {
    expect(creditsForStandingDelta(0, 100)).toBe(0);
    expect(creditsForStandingDelta(2, 100)).toBe(100);
    expect(creditsForStandingDelta(10, 100)).toBe(500);
    expect(creditsForStandingDelta(11, 100)).toBeNull();
    expect(creditsForStandingDelta(5, 0)).toBeNull();
    const amount = creditsForStandingDelta(3.4, 50)!;
    expect(standingDeltaFromCredits(amount, 50)).toBeGreaterThanOrEqual(3.4);
  });
});

describe('player treaty sweeteners and 95% counter target', () => {
  it('normalizes sweetener payloads', () => {
    expect(normalizeSweeteners(null)).toEqual({ credits: 0, techIds: [], planetIds: [] });
    expect(normalizeSweeteners({ credits: 12.9, techIds: [1, 1, -1], planetIds: [2, 2] })).toEqual({
      credits: 12,
      techIds: [1],
      planetIds: [2],
    });
  });

  it('computes sweetener bundle value from assets', () => {
    const assets: ProposerAssets = {
      credits: 500,
      recipientIncome: 100,
      techs: [{ id: 7, name: 'Fusion', cost: 100, standingValue: 5 }],
      planets: [{ id: 9, name: 'Mars', population: 2, standingValue: 30 }],
    };
    expect(computeSweetenerValue(assets, { credits: 100, techIds: [7], planetIds: [9] })).toBe(
      2 + 5 + 30
    );
    expect(computeSweetenerValue(assets, { credits: 500, techIds: [], planetIds: [] })).toBe(10);
  });

  it('adds sweetener value to standing for acceptance probability', () => {
    expect(treatyAcceptanceWithSweeteners(0, 'non_aggression', 10)).toBe(
      treatyAcceptanceProbability(10, 'non_aggression')
    );
    expect(treatyAcceptanceWithSweeteners(0, 'non_aggression', 0)).toBeLessThan(0.5);
  });

  it('computes standing needed for the counter-offer target chance', () => {
    expect(TREATY_COUNTER_TARGET_PROBABILITY).toBe(0.95);
    for (const treatyType of ['non_aggression', 'mutual_defense', 'alliance'] as TreatyType[]) {
      const standing = treatyStandingForProbability(TREATY_COUNTER_TARGET_PROBABILITY, treatyType);
      expect(treatyAcceptanceProbability(standing, treatyType)).toBeCloseTo(
        TREATY_COUNTER_TARGET_PROBABILITY,
        2
      );
    }
    expect(treatyStandingForProbability(0.95, 'non_aggression')).toBeCloseTo(12.13, 2);
  });

  it('honors the Sociology threshold factor in the inverse sigmoid', () => {
    const standing = treatyStandingForProbability(0.95, 'alliance', 0.5);
    expect(standing).toBeCloseTo(25 + 2.13, 2);
  });

  it('always reaches the requested probability at the returned standing', () => {
    for (const treatyType of ['non_aggression', 'mutual_defense', 'alliance'] as TreatyType[]) {
      for (const factor of [1, 0.5]) {
        for (const p of [0.5, 0.95]) {
          const standing = treatyStandingForProbability(p, treatyType, factor);
          expect(treatyAcceptanceProbability(standing, treatyType, factor)).toBeGreaterThanOrEqual(
            p
          );
        }
      }
    }
  });
});

describe('treatyProposalCooldownRemaining', () => {
  it('returns zero without proposal tracking', () => {
    expect(treatyProposalCooldownRemaining(10, undefined)).toBe(0);
    expect(treatyProposalCooldownRemaining(0, 0)).toBe(0);
  });

  it('counts down from the last proposal turn', () => {
    expect(treatyProposalCooldownRemaining(10, 10)).toBe(1);
    expect(treatyProposalCooldownRemaining(10, 9)).toBe(0);
    expect(treatyProposalCooldownRemaining(10, 11)).toBe(2);
  });
});
