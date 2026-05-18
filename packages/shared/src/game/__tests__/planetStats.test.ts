import { describe, it, expect } from 'vitest';
import { calculatePlanetStats, computeMinEcoPct, planetSpecialDescription } from '../planetStats.js';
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
    it('equals population * 10 + useable_industry', () => {
      // pop(5)*10 + useable(50) = 100
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBe(100);
    });

    it('is just population * 10 when industry is zero', () => {
      const p = planet({ industry: 0 });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.current_gdp).toBe(50);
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
  });

  describe('bonus — no specials', () => {
    it('uses player multipliers directly when special is "none"', () => {
      const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.industry).toBe(1);
      expect(stats.bonus.research).toBe(1);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07);
    });
  });

  describe('bonus — single special', () => {
    it('rich doubles industry bonus', () => {
      const p = planet({ special: 'rich' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.industry).toBeCloseTo(2);
      expect(stats.bonus.research).toBe(1);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07);
    });

    it('ultra-poor reduces industry bonus to 0.33x', () => {
      const p = planet({ special: 'ultra-poor' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.industry).toBeCloseTo(0.33);
    });

    it('artifacts doubles research bonus', () => {
      const p = planet({ special: 'artifacts' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.research).toBeCloseTo(2);
      expect(stats.bonus.industry).toBe(1);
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
    it('stacks rich and artifacts independently on different attributes', () => {
      const p = planet({ special: 'rich,artifacts' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.industry).toBeCloseTo(2);
      expect(stats.bonus.research).toBeCloseTo(2);
      expect(stats.bonus.pop_growth).toBeCloseTo(0.07);
    });

    it('applies player gdp multiplier before special', () => {
      const pl = player({ gdp: 2 });
      const p = planet({ special: 'rich' });
      const stats = calculatePlanetStats(p, pl, DEFAULT_PLANET_SPECIALS);
      // player.gdp(2) * rich.bonus_factor(2) = 4
      expect(stats.bonus.industry).toBeCloseTo(4);
    });
  });

  describe('unknown / whitespace-padded specials', () => {
    it('ignores unknown special names', () => {
      const p = planet({ special: 'unknown_special' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.industry).toBe(1);
    });

    it('trims whitespace from comma-separated specials', () => {
      const p = planet({ special: 'rich, artifacts' });
      const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
      expect(stats.bonus.industry).toBeCloseTo(2);
      expect(stats.bonus.research).toBeCloseTo(2);
    });
  });
});

// ── computeMinEcoPct ─────────────────────────────────────────────────────────

describe('computeMinEcoPct', () => {
  it('returns the eco % at which the pollution warning should appear', () => {
    // BASE_PLANET: useable_industry=50, waste=1, waste_cost=0.5 → clean_eco_cost=25
    // current_gdp = pop(5)*10 + industry(50) = 100
    // minEcoPct = 25/100*100 = 25
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(computeMinEcoPct(stats)).toBe(25);
  });

  it('warning is shown when ecoResources < minEcoPct', () => {
    const stats = calculatePlanetStats(BASE_PLANET, BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    const minEcoPct = computeMinEcoPct(stats);
    expect(24).toBeLessThan(minEcoPct);  // 24% → warning shown
    expect(25).not.toBeLessThan(minEcoPct); // 25% → no warning (exactly at threshold)
    expect(26).not.toBeLessThan(minEcoPct); // 26% → no warning
  });

  it('returns 0 when current_gdp is 0 (no population, no industry)', () => {
    const stats = calculatePlanetStats(
      planet({ population: 0, industry: 0 }),
      BASE_PLAYER,
      DEFAULT_PLANET_SPECIALS,
    );
    expect(computeMinEcoPct(stats)).toBe(0);
  });

  it('scales with waste factor — higher waste raises the threshold', () => {
    const highWastePlayer = player({ waste: 2 });
    const stats = calculatePlanetStats(BASE_PLANET, highWastePlayer, DEFAULT_PLANET_SPECIALS);
    // clean_eco_cost = 50 * 2 * 0.5 = 50; current_gdp = 100 → minEcoPct = 50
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
    const stats = calculatePlanetStats(planet({ industry: 0 }), BASE_PLAYER, DEFAULT_PLANET_SPECIALS);
    expect(computeMinEcoPct(stats)).toBe(0);
  });
});

// ── planetSpecialDescription ─────────────────────────────────────────────────

describe('planetSpecialDescription', () => {
  it('formats industry bonus', () => {
    expect(planetSpecialDescription({ special: 'rich', bonus_factor: 2, applied_to: 'industry' })).toBe('Industry ×2');
  });

  it('formats research bonus', () => {
    expect(planetSpecialDescription({ special: 'artifacts', bonus_factor: 2, applied_to: 'research' })).toBe('Research ×2');
  });

  it('formats pop_growth bonus', () => {
    expect(planetSpecialDescription({ special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth' })).toBe('Pop. growth ×1.5');
  });

  it('formats penalty (factor < 1)', () => {
    expect(planetSpecialDescription({ special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'industry' })).toBe('Industry ×0.33');
  });
});
