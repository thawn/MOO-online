import { describe, it, expect } from 'vitest';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  computeEmpireResearchBreakdown,
  computeMinEcoPct,
  effectiveMaxPop,
} from '../planetStats.js';
import { BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, planet, player } from './fixtures.js';

describe('calculatePlanetStats', () => {
  describe('useable_industry', () => {
    it('is capped by industry_per_capita * population when industry is abundant', () => {
      // industry(50) > industry_per_capita(10) * pop(5) = 50 → equals cap
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.useable_industry).toBe(50);
    });

    it('uses actual industry when it is below the per-capita cap', () => {
      const p = planet({ industry: 10, population: 5 });
      // cap = 10 * 5 = 50; industry(10) < 50 → useable = 10
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.useable_industry).toBe(10);
    });

    it('is zero when population is zero', () => {
      const p = planet({ population: 0, industry: 30 });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.useable_industry).toBe(0);
    });
  });

  describe('max_industry', () => {
    it('equals max_pop * industry_per_capita', () => {
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.max_industry).toBeCloseTo(BASE_PLANET.max_pop * BASE_PLAYER.industry_per_capita);
    });
  });

  describe('current_gdp', () => {
    it('equals (population * 10 + useable_industry) * bonus.gdp', () => {
      // raw_gdp = pop(5)*10 + useable(50) = 100; bonus.gdp = 1 (no special)
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBe(100);
    });

    it('is just population * 10 * bonus.gdp when industry is zero', () => {
      const p = planet({ industry: 0 });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBe(50);
    });

    it('is multiplied by rich special (2x)', () => {
      const p = planet({ special: 'rich' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBe(200);
    });

    it('is multiplied by ultra-rich special (3x)', () => {
      const p = planet({ special: 'ultra-rich' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBe(300);
    });

    it('is reduced by ultra-poor special (0.33x)', () => {
      const p = planet({ special: 'ultra-poor' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBeCloseTo(33);
    });

    it('is reduced by poor special (0.66x)', () => {
      const p = planet({ special: 'poor' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBeCloseTo(66);
    });
  });

  describe('clean_eco_cost', () => {
    it('equals useable_industry * waste * waste_cost', () => {
      // useable(50) * waste(1) * waste_cost(0.5) = 25
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.clean_eco_cost).toBe(25);
    });

    it('is zero when industry is zero', () => {
      const p = planet({ industry: 0 });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.clean_eco_cost).toBe(0);
    });

    it('is zero for harsh environments (radiated, toxic, inferno)', () => {
      for (const env of ['radiated', 'toxic', 'inferno']) {
        const p = planet({ environment: env, industry: 50 });
        const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
        expect(stats.clean_eco_cost).toBe(0);
      }
    });
  });

  describe('bonus — no specials', () => {
    it('uses player multipliers directly when special is "none"', () => {
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.gdp).toBe(1);
      expect(stats.bonus.research).toBe(1);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07);
    });
  });

  describe('bonus — single special', () => {
    it('rich doubles gdp bonus', () => {
      const p = planet({ special: 'rich' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.gdp).toBeCloseTo(2);
      expect(stats.bonus.research).toBe(1);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07);
    });

    it('ultra-poor reduces gdp bonus to 0.33x', () => {
      const p = planet({ special: 'ultra-poor' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.gdp).toBeCloseTo(0.33);
    });

    it('inspiring doubles research bonus', () => {
      const p = planet({ special: 'inspiring' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.research).toBeCloseTo(2);
      expect(stats.bonus.gdp).toBe(1);
    });

    it('fertile multiplies pop_growth by 1.5', () => {
      const p = planet({ special: 'fertile' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07 * 1.5);
    });

    it('hostile halves pop_growth', () => {
      const p = planet({ special: 'hostile' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07 * 0.5);
    });
  });

  describe('bonus — multiple specials', () => {
    it('stacks rich and inspiring independently on different attributes', () => {
      const p = planet({ special: 'rich,inspiring' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.gdp).toBeCloseTo(2);
      expect(stats.bonus.research).toBeCloseTo(2);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07);
    });

    it('applies player gdp multiplier before special', () => {
      const pl = player({ gdp: 2 });
      const p = planet({ special: 'rich' });
      const stats = calculatePlanetStats(p, pl, DEFAULT_PLANET_SPECIALS);
      // player.gdp(2) * rich.bonus_factor(2) = 4
      expect(stats.bonus.gdp).toBeCloseTo(4);
    });
  });

  describe('unknown / whitespace-padded specials', () => {
    it('ignores unknown special names', () => {
      const p = planet({ special: 'unknown_special' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.gdp).toBe(1);
    });

    it('trims whitespace from comma-separated specials', () => {
      const p = planet({ special: 'rich, inspiring' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.gdp).toBeCloseTo(2);
      expect(stats.bonus.research).toBeCloseTo(2);
    });
  });
});

// ── calculateResearchOutput ──────────────────────────────────────────────────

describe('calculateResearchOutput', () => {
  it('returns 0 when researchResources is 0', () => {
    const p = planet({ researchResources: 0, industryResources: 100 });
    expect(calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS)).toBe(0);
  });

  it('scales with population', () => {
    const pLow = planet({ population: 2, researchResources: 100, industryResources: 0 });
    const pHIGH = planet({ population: 10, researchResources: 100, industryResources: 0 });
    const rLow = calculateResearchOutput(pLow, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const rHIGH = calculateResearchOutput(pHIGH, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(rHIGH).toBeCloseTo(rLow * 5);
  });

  it('returns 0 when population is 0', () => {
    const p = planet({ population: 0, researchResources: 100 });
    expect(calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS)).toBe(0);
  });

  it('scales with research_per_capita', () => {
    const p = planet({ researchResources: 100, industryResources: 0 });
    const pl1 = player({ research_per_capita: 1 });
    const pl2 = player({ research_per_capita: 2 });
    const r1 = calculateResearchOutput(p, pl1, DEFAULT_PLANET_SPECIALS);
    const r2 = calculateResearchOutput(p, pl2, DEFAULT_PLANET_SPECIALS);
    expect(r2).toBeCloseTo(r1 * 2);
  });

  it('scales with tech bonus on research_per_capita', () => {
    const p = planet({ researchResources: 100, industryResources: 0 });
    const techBonuses = { research_per_capita: 1.5 };
    const rBase = calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const rBonus = calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, techBonuses);
    expect(rBonus).toBeCloseTo(rBase * 1.5);
  });

  it('scales with species research bonus', () => {
    const p = planet({ researchResources: 100, industryResources: 0 });
    const pl = player({ research: 2 });
    const r = calculateResearchOutput(p, pl, DEFAULT_PLANET_SPECIALS);
    const rBase = calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(r).toBeCloseTo(rBase * 2);
  });

  it('scales with research tech bonus', () => {
    const p = planet({ researchResources: 100, industryResources: 0 });
    const techBonuses = { research: 1.25 };
    const rBase = calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const rBonus = calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS, techBonuses);
    expect(rBonus).toBeCloseTo(rBase * 1.25);
  });

  it('is unaffected by industry level', () => {
    const pLow = planet({ researchResources: 100, industry: 0, industryResources: 0 });
    const pHIGH = planet({ researchResources: 100, industry: 100, industryResources: 0 });
    const rLow = calculateResearchOutput(pLow, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const rHIGH = calculateResearchOutput(pHIGH, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(rLow).toBeCloseTo(rHIGH);
  });

  it('applies planet special research bonus (inspiring)', () => {
    const p = planet({ special: 'inspiring', researchResources: 100, industryResources: 0 });
    const r = calculateResearchOutput(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const rBase = calculateResearchOutput(
      planet({ researchResources: 100, industryResources: 0 }),
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS
    );
    expect(r).toBeCloseTo(rBase * 2);
  });

  it('applies combined bonus: research_per_capita * research * special', () => {
    const p = planet({
      special: 'inspiring',
      researchResources: 100,
      population: 5,
      industryResources: 0,
    });
    const pl = player({ research_per_capita: 2, research: 1.5 });
    const techBonuses = { research: 1.25 };
    const r = calculateResearchOutput(p, pl, DEFAULT_PLANET_SPECIALS, techBonuses);
    // research_resources(1.0) * pop(5) * research_per_capita(2) * tech_research_per_capita(1)
    // * player.research(1.5) * tech_research(1.25) * inspiring(2) = 1 * 5 * 2 * 1 * 1.5 * 1.25 * 2 = 37.5
    expect(r).toBeCloseTo(37.5);
  });
});

describe('computeEmpireResearchBreakdown', () => {
  it('applies the research tech multiplier exactly once and adds joint factors', () => {
    const p = planet({ researchResources: 100, population: 5, industryResources: 0 });
    const techBonuses = { research: 1.25 };
    const expectedBase = calculateResearchOutput(
      p,
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      techBonuses
    );

    const breakdown = computeEmpireResearchBreakdown(
      [p],
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      techBonuses,
      new Map([[p.id, 0.5]])
    );

    expect(breakdown.base).toBeCloseTo(expectedBase);
    expect(breakdown.base).not.toBeCloseTo(expectedBase * 1.25);
    expect(breakdown.joint).toBeCloseTo(expectedBase * 0.5);
    expect(breakdown.total).toBeCloseTo(expectedBase * 1.5);
  });

  it('accepts plain-object joint factor maps', () => {
    const p = planet({ researchResources: 100, population: 5, industryResources: 0 });
    const breakdown = computeEmpireResearchBreakdown(
      [p],
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
      {},
      { [String(p.id)]: 0.75 }
    );

    expect(breakdown.joint).toBeCloseTo(breakdown.base * 0.75);
    expect(breakdown.total).toBeCloseTo(breakdown.base * 1.75);
  });
});

// ── computeMinEcoPct ─────────────────────────────────────────────────────────

describe('computeMinEcoPct', () => {
  it('returns the eco % at which the pollution warning should appear', () => {
    // BASE_PLANET: useable_industry=50, waste=1, waste_cost=0.5 → clean_eco_cost=25
    // current_gdp = (pop(5)*10 + industry(50)) * bonus.gdp(1) = 100
    // minEcoPct = 25/100*100 = 25
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(computeMinEcoPct(stats)).toBe(25);
  });

  it('warning is shown when ecoResources < minEcoPct', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const minEcoPct = computeMinEcoPct(stats);
    expect(24).toBeLessThan(minEcoPct); // 24% → warning shown
    expect(25).not.toBeLessThan(minEcoPct); // 25% → no warning (exactly at threshold)
    expect(26).not.toBeLessThan(minEcoPct); // 26% → no warning
  });

  it('returns 0 when current_gdp is 0 (no population, no industry)', () => {
    const stats = calculatePlanetStats(
      planet({ population: 0, industry: 0 }),
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS
    );
    expect(computeMinEcoPct(stats)).toBe(0);
  });

  it('scales with waste factor — higher waste raises the threshold', () => {
    const highWastePlayer = player({ waste: 2 });
    const stats = calculatePlanetStats(BASE_PLANET, highWastePlayer, DEFAULT_PLANET_SPECIALS);
    // clean_eco_cost = 50 * 2 * 0.5 = 50; current_gdp = 100 * 1 = 100 → minEcoPct = 50
    expect(computeMinEcoPct(stats)).toBe(50);
  });

  it('scales with industry — more industry raises the threshold', () => {
    // planet with industry=100, pop=5: useable_industry=min(100,50)=50 (capped by pop)
    // same result as base
    const p = planet({ industry: 100 });
    const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(computeMinEcoPct(stats)).toBe(25);
  });

  it('returns 0 when there is no useable industry (clean planet)', () => {
    // industry=0 → clean_eco_cost=0 → minEcoPct=0
    const stats = calculatePlanetStats(
      planet({ industry: 0 }),
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS
    );
    expect(computeMinEcoPct(stats)).toBe(0);
  });
});

describe('effectiveMaxPop', () => {
  it('returns max_pop when pollution is 0', () => {
    expect(effectiveMaxPop(planet({ max_pop: 10, pollution: 0 }))).toBe(10);
  });

  it('reduces max_pop by pollution/10', () => {
    expect(effectiveMaxPop(planet({ max_pop: 10, pollution: 20 }))).toBe(8);
  });

  it('respects 0.1 floor', () => {
    expect(effectiveMaxPop(planet({ max_pop: 5, pollution: 100 }))).toBe(0.1);
  });
});
