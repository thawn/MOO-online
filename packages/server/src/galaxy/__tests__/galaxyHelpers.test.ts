import { describe, it, expect, vi } from 'vitest';
import {
  getProbKey,
  randRangeBonus,
  getWeightedProbability,
  getRandomPlanetProps,
  assignRandomSpecials,
  buildDomains,
  buildStartingCluster,
  pickStartingStarType,
  poissonSample,
  samplePlanetCount,
  isValidGalaxyAge,
  type StarTypesMap,
  type PlanetEnvironmentConfig,
  type PlanetSizeConfig,
  type PlanetSpecialConfig,
} from '../galaxyHelpers.js';

const TEST_STAR_TYPES: StarTypesMap = {
  'red-dwarf': {
    type: 'red-dwarf',
    prob: 28,
    prob_old: 30,
    prob_young: 15,
    gdp_bonus: -10,
    pop_growth_bonus: 5,
    research_bonus: 0,
    environment_bonus: -5,
    size_bonus: -10,
  },
  red: {
    type: 'red',
    prob: 25,
    prob_old: 27,
    prob_young: 20,
    gdp_bonus: -5,
    pop_growth_bonus: 5,
    research_bonus: 0,
    environment_bonus: 0,
    size_bonus: -5,
  },
  orange: {
    type: 'orange',
    prob: 20,
    prob_old: 22,
    prob_young: 18,
    gdp_bonus: -2,
    pop_growth_bonus: 7,
    research_bonus: 0,
    environment_bonus: 10,
    size_bonus: 0,
  },
  yellow: {
    type: 'yellow',
    prob: 17,
    prob_old: 17,
    prob_young: 15,
    gdp_bonus: 0,
    pop_growth_bonus: 10,
    research_bonus: 5,
    environment_bonus: 15,
    size_bonus: 5,
  },
  white: {
    type: 'white',
    prob: 15,
    prob_old: 10,
    prob_young: 20,
    gdp_bonus: 5,
    pop_growth_bonus: 0,
    research_bonus: 0,
    environment_bonus: 5,
    size_bonus: 10,
  },
  blue: {
    type: 'blue',
    prob: 10,
    prob_old: 5,
    prob_young: 15,
    gdp_bonus: 10,
    pop_growth_bonus: -10,
    research_bonus: 0,
    environment_bonus: -10,
    size_bonus: 15,
  },
  neutron: {
    type: 'neutron',
    prob: 3,
    prob_old: 5,
    prob_young: 2,
    gdp_bonus: 30,
    pop_growth_bonus: -100,
    research_bonus: 50,
    environment_bonus: -40,
    size_bonus: -25,
  },
  blackhole: {
    type: 'blackhole',
    prob: 2,
    prob_old: 4,
    prob_young: 1,
    gdp_bonus: 50,
    pop_growth_bonus: -100,
    research_bonus: 80,
    environment_bonus: -80,
    size_bonus: -50,
  },
};

const TEST_PLANET_ENVIRONMENTS: PlanetEnvironmentConfig[] = [
  { environment: 'radiated', population_factor: 0.1 },
  { environment: 'toxic', population_factor: 0.2 },
  { environment: 'inferno', population_factor: 0.3 },
  { environment: 'dead', population_factor: 0.4 },
  { environment: 'tundra', population_factor: 0.5 },
  { environment: 'barren', population_factor: 0.6 },
  { environment: 'minimal', population_factor: 0.7 },
  { environment: 'desert', population_factor: 0.8 },
  { environment: 'steppe', population_factor: 0.9 },
  { environment: 'arid', population_factor: 1.0 },
  { environment: 'ocean', population_factor: 1.1 },
  { environment: 'terran', population_factor: 1.2 },
  { environment: 'gaia', population_factor: 1.5 },
];

const TEST_PLANET_SIZES: PlanetSizeConfig[] = [
  { size: 'tiny', population: 6 },
  { size: 'small', population: 7 },
  { size: 'medium', population: 8 },
  { size: 'large', population: 9 },
  { size: 'huge', population: 10 },
];

const TEST_PLANET_SPECIALS: PlanetSpecialConfig[] = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'gdp', prob_cutoff: 3 },
  { special: 'poor', bonus_factor: 0.66, applied_to: 'gdp', prob_cutoff: 6 },
  { special: 'rich', bonus_factor: 2, applied_to: 'gdp', prob_cutoff: 93 },
  { special: 'ultra-rich', bonus_factor: 3, applied_to: 'gdp', prob_cutoff: 96 },
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research', prob_cutoff: 97 },
  { special: 'orion', bonus_factor: 4, applied_to: 'research', prob_cutoff: 100 },
  { special: 'hostile', bonus_factor: 0.5, applied_to: 'pop_growth', prob_cutoff: 6 },
  { special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth', prob_cutoff: 97 },
  { special: 'gaia', bonus_factor: 2, applied_to: 'pop_growth', prob_cutoff: 100 },
];

// ---- getProbKey ----

describe('getProbKey', () => {
  it('returns prob_old for "old"', () => {
    expect(getProbKey('old')).toBe('prob_old');
  });
  it('returns prob_young for "young"', () => {
    expect(getProbKey('young')).toBe('prob_young');
  });
  it('returns prob for any other age', () => {
    expect(getProbKey('average')).toBe('prob');
    expect(getProbKey('')).toBe('prob');
    expect(getProbKey('ancient')).toBe('prob');
  });
});

// ---- randRangeBonus ----

describe('randRangeBonus', () => {
  it('always returns a value within [min, max]', () => {
    for (let i = 0; i < 200; i++) {
      const result = randRangeBonus(0, 10, 0);
      expect(result).toBeGreaterThanOrEqual(0);
      expect(result).toBeLessThanOrEqual(10);
    }
  });

  it('clamps output to min when large negative bonus pushes below min', () => {
    // bonus = -10000 → input always ≤ min
    for (let i = 0; i < 50; i++) {
      expect(randRangeBonus(2, 10, -10000)).toBe(2);
    }
  });

  it('clamps output to max when large positive bonus pushes above max', () => {
    // bonus = +10000 → input always ≥ max
    for (let i = 0; i < 50; i++) {
      expect(randRangeBonus(0, 5, 10000)).toBe(5);
    }
  });

  it('returns min when min === max', () => {
    expect(randRangeBonus(3, 3, 0)).toBe(3);
    expect(randRangeBonus(3, 3, 50)).toBe(3);
  });
});

// ---- getWeightedProbability ----

describe('getWeightedProbability', () => {
  it('returns 0 for an unknown star type', () => {
    expect(getWeightedProbability('unknown', 128, 128, 128, 'average', TEST_STAR_TYPES)).toBe(0);
  });

  it('returns 0 for a blue star when blue channel is 0', () => {
    // blue prob = prob * (b/128); b=0 → 0
    expect(getWeightedProbability('blue', 0, 0, 0, 'average', TEST_STAR_TYPES)).toBe(0);
  });

  it('returns >= 0 for all known star types with non-zero pixel', () => {
    for (const type of Object.keys(TEST_STAR_TYPES)) {
      const p = getWeightedProbability(type, 128, 128, 128, 'average', TEST_STAR_TYPES);
      expect(p).toBeGreaterThanOrEqual(0);
    }
  });

  it('blue star probability scales with blue channel', () => {
    // Mock Math.random to be deterministic for this comparison
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const pHigh = getWeightedProbability('blue', 0, 0, 200, 'average', TEST_STAR_TYPES);
    const pLow = getWeightedProbability('blue', 0, 0, 50, 'average', TEST_STAR_TYPES);
    expect(pHigh).toBeGreaterThan(pLow);
    spy.mockRestore();
  });

  it('red-dwarf probability scales with red channel', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const pHigh = getWeightedProbability('red-dwarf', 200, 0, 0, 'average', TEST_STAR_TYPES);
    const pLow = getWeightedProbability('red-dwarf', 50, 0, 0, 'average', TEST_STAR_TYPES);
    expect(pHigh).toBeGreaterThan(pLow);
    spy.mockRestore();
  });

  it('uses prob_old when age is "old"', () => {
    // blackhole has prob_old > 0 in seeded data, so probability should be > 0
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const p = getWeightedProbability('blackhole', 128, 0, 0, 'old', TEST_STAR_TYPES);
    expect(p).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it('uses provided star type data instead of the module constant', () => {
    const customStarTypes: StarTypesMap = {
      blue: {
        type: 'blue',
        prob: 1,
        prob_old: 1,
        prob_young: 1,
        gdp_bonus: 0,
        pop_growth_bonus: 0,
        research_bonus: 0,
        environment_bonus: 0,
        size_bonus: 0,
      },
    };
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(getWeightedProbability('red-dwarf', 255, 0, 0, 'average', customStarTypes)).toBe(0);
    expect(getWeightedProbability('blue', 0, 0, 128, 'average', customStarTypes)).toBeGreaterThan(
      0
    );
    spy.mockRestore();
  });
});

// ---- getRandomPlanetProps ----

describe('getRandomPlanetProps', () => {
  it('returns a valid environment string', () => {
    const validEnvs = TEST_PLANET_ENVIRONMENTS.map((e) => e.environment);
    for (let i = 0; i < 50; i++) {
      const { environment } = getRandomPlanetProps(
        'yellow',
        0,
        TEST_STAR_TYPES,
        TEST_PLANET_ENVIRONMENTS,
        TEST_PLANET_SIZES
      );
      expect(validEnvs).toContain(environment);
    }
  });

  it('returns a valid size string', () => {
    const validSizes = TEST_PLANET_SIZES.map((s) => s.size);
    for (let i = 0; i < 50; i++) {
      const { size } = getRandomPlanetProps(
        'yellow',
        0,
        TEST_STAR_TYPES,
        TEST_PLANET_ENVIRONMENTS,
        TEST_PLANET_SIZES
      );
      expect(validSizes).toContain(size);
    }
  });

  it('max_pop is always positive and rounded to 1 decimal', () => {
    for (let i = 0; i < 50; i++) {
      const { max_pop } = getRandomPlanetProps(
        'yellow',
        0,
        TEST_STAR_TYPES,
        TEST_PLANET_ENVIRONMENTS,
        TEST_PLANET_SIZES
      );
      expect(max_pop).toBeGreaterThan(0);
      expect(max_pop).toBeCloseTo(Math.round(max_pop * 10) / 10);
    }
  });

  it('max_pop is consistent with the returned environment and size', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { environment, size, max_pop } = getRandomPlanetProps(
      'yellow',
      0,
      TEST_STAR_TYPES,
      TEST_PLANET_ENVIRONMENTS,
      TEST_PLANET_SIZES
    );
    const envEntry = TEST_PLANET_ENVIRONMENTS.find((e) => e.environment === environment)!;
    const sizeEntry = TEST_PLANET_SIZES.find((s) => s.size === size)!;
    expect(max_pop).toBe(
      Math.max(0.1, Math.round(sizeEntry.population * envEntry.population_factor * 10) / 10)
    );
    spy.mockRestore();
  });

  it('planet slot 3 (4th planet) receives a positive environment bonus', () => {
    // With a fixed random, slot 3 should bias toward better environments than slot 0
    // We run many trials and check the average envIdx is higher for slot 3
    const envNames = TEST_PLANET_ENVIRONMENTS.map((e) => e.environment);
    let sumSlot0 = 0,
      sumSlot3 = 0;
    const N = 200;
    for (let i = 0; i < N; i++) {
      const p0 = getRandomPlanetProps(
        'orange',
        0,
        TEST_STAR_TYPES,
        TEST_PLANET_ENVIRONMENTS,
        TEST_PLANET_SIZES
      ); // orange has 0 env bonus
      const p3 = getRandomPlanetProps(
        'orange',
        3,
        TEST_STAR_TYPES,
        TEST_PLANET_ENVIRONMENTS,
        TEST_PLANET_SIZES
      ); // slot 3 gets +10 env bonus
      sumSlot0 += envNames.indexOf(p0.environment);
      sumSlot3 += envNames.indexOf(p3.environment);
    }
    // On average, slot 3 should yield higher-index (better) environments
    expect(sumSlot3 / N).toBeGreaterThan(sumSlot0 / N);
  });

  it('works for all known star types without throwing', () => {
    for (const type of Object.keys(TEST_STAR_TYPES)) {
      expect(() =>
        getRandomPlanetProps(type, 0, TEST_STAR_TYPES, TEST_PLANET_ENVIRONMENTS, TEST_PLANET_SIZES)
      ).not.toThrow();
    }
  });

  it('works for unknown star type (graceful fallback)', () => {
    expect(() =>
      getRandomPlanetProps(
        'unknown',
        0,
        TEST_STAR_TYPES,
        TEST_PLANET_ENVIRONMENTS,
        TEST_PLANET_SIZES
      )
    ).not.toThrow();
    const { environment, size } = getRandomPlanetProps(
      'unknown',
      0,
      TEST_STAR_TYPES,
      TEST_PLANET_ENVIRONMENTS,
      TEST_PLANET_SIZES
    );
    const validEnvs = TEST_PLANET_ENVIRONMENTS.map((e) => e.environment);
    const validSizes = TEST_PLANET_SIZES.map((s) => s.size);
    expect(validEnvs).toContain(environment);
    expect(validSizes).toContain(size);
  });

  it('uses provided star type bonuses when injected', () => {
    const customStarTypes: StarTypesMap = {
      custom: {
        type: 'custom',
        prob: 1,
        prob_old: 1,
        prob_young: 1,
        gdp_bonus: 0,
        pop_growth_bonus: 0,
        research_bonus: 0,
        environment_bonus: -10000,
        size_bonus: -10000,
      },
    };
    const spy = vi.spyOn(Math, 'random').mockReturnValue(1);
    const props = getRandomPlanetProps(
      'custom',
      0,
      customStarTypes,
      TEST_PLANET_ENVIRONMENTS,
      TEST_PLANET_SIZES
    );
    expect(props.environment).toBe('radiated');
    expect(props.size).toBe('tiny');
    expect(props.max_pop).toBeCloseTo(0.6);
    spy.mockRestore();
  });
});

// ---- assignRandomSpecials ----

describe('assignRandomSpecials', () => {
  const env = 'terran';
  const sizes = TEST_PLANET_SIZES;
  const envs = TEST_PLANET_ENVIRONMENTS;
  const specials = TEST_PLANET_SPECIALS;
  const starTypes = TEST_STAR_TYPES;

  it('returns "none" or a comma-separated string of valid specials', () => {
    const validSpecials = specials.map((s) => s.special);
    for (let i = 0; i < 100; i++) {
      const result = assignRandomSpecials('yellow', env, sizes, envs, specials, starTypes);
      if (result === 'none') continue;
      for (const part of result.split(',')) {
        expect(validSpecials).toContain(part);
      }
    }
  });

  it('never returns an empty string', () => {
    for (let i = 0; i < 100; i++) {
      expect(
        assignRandomSpecials('yellow', env, sizes, envs, specials, starTypes).length
      ).toBeGreaterThan(0);
    }
  });

  it('specials are unique per bonus_target (at most one per category)', () => {
    for (let i = 0; i < 100; i++) {
      const result = assignRandomSpecials('orange', env, sizes, envs, specials, starTypes);
      if (result === 'none') continue;
      const parts = result.split(',');
      const seenTargets = new Set<string>();
      for (const part of parts) {
        const def = specials.find((s) => s.special === part);
        if (def) {
          expect(seenTargets.has(def.applied_to)).toBe(false);
          seenTargets.add(def.applied_to);
        }
      }
    }
  });

  it('works for unknown star type without throwing', () => {
    expect(() =>
      assignRandomSpecials('unknown', env, sizes, envs, specials, starTypes)
    ).not.toThrow();
  });

  it('high gdp bonus skews toward rich/ultra-rich specials', () => {
    // neutron: gdp_bonus=30; red-dwarf: gdp_bonus=-10
    // Run many trials and count gdp specials
    const gdpSpecials = specials
      .filter((s) => s.applied_to === 'gdp' && s.bonus_factor > 1)
      .map((s) => s.special);

    let richNeutron = 0,
      richRedDwarf = 0;
    const N = 500;
    for (let i = 0; i < N; i++) {
      const r1 = assignRandomSpecials('neutron', env, sizes, envs, specials, starTypes);
      const r2 = assignRandomSpecials('red-dwarf', env, sizes, envs, specials, starTypes);
      if (r1.split(',').some((s) => gdpSpecials.includes(s))) richNeutron++;
      if (r2.split(',').some((s) => gdpSpecials.includes(s))) richRedDwarf++;
    }
    expect(richNeutron).toBeGreaterThan(richRedDwarf);
  });

  it('uses provided star type bonuses when injected', () => {
    const customStarTypes: StarTypesMap = {
      custom: {
        type: 'custom',
        prob: 1,
        prob_old: 1,
        prob_young: 1,
        gdp_bonus: 10000,
        pop_growth_bonus: -10000,
        research_bonus: -10000,
        environment_bonus: 0,
        size_bonus: 0,
      },
    };
    const spy = vi.spyOn(Math, 'random').mockReturnValue(1);
    const result = assignRandomSpecials('custom', env, sizes, envs, specials, customStarTypes);
    expect(result.split(',')).toContain('ultra-rich');
    expect(result.split(',')).toContain('hostile');
    spy.mockRestore();
  });

  it('never assigns fertile to environments worse than minimal', () => {
    const harshEnvs = ['radiated', 'toxic', 'inferno', 'dead', 'tundra', 'barren'];
    const N = 200;
    for (const harshEnv of harshEnvs) {
      for (let i = 0; i < N; i++) {
        const result = assignRandomSpecials('yellow', harshEnv, sizes, envs, specials, starTypes);
        expect(result.split(',')).not.toContain('fertile');
      }
    }
  });

  it('can assign fertile to minimal and better environments', () => {
    const goodEnvs = ['minimal', 'desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia'];
    const N = 300;
    for (const goodEnv of goodEnvs) {
      let gotFertile = false;
      for (let i = 0; i < N; i++) {
        const result = assignRandomSpecials('yellow', goodEnv, sizes, envs, specials, starTypes);
        if (result.split(',').includes('fertile')) {
          gotFertile = true;
          break;
        }
      }
      expect(gotFertile).toBe(true);
    }
  });
});

// ---- buildDomains ----

describe('buildDomains', () => {
  it('returns ceil(sqrt(numPlayers))^2 domains', () => {
    expect(buildDomains(2, 100, 100)).toHaveLength(4); // ceil(sqrt(2))=2 → 4
    expect(buildDomains(4, 100, 100)).toHaveLength(4); // ceil(sqrt(4))=2 → 4
    expect(buildDomains(5, 100, 100)).toHaveLength(9); // ceil(sqrt(5))=3 → 9
  });

  it('all domain coordinates are within [0, xmax] and [0, ymax]', () => {
    const domains = buildDomains(4, 200, 150);
    for (const d of domains) {
      expect(d.x1).toBeGreaterThanOrEqual(0);
      expect(d.x2).toBeLessThanOrEqual(200);
      expect(d.y1).toBeGreaterThanOrEqual(0);
      expect(d.y2).toBeLessThanOrEqual(150);
    }
  });

  it('x1 < x2 and y1 < y2 for each domain', () => {
    for (const numPlayers of [1, 2, 4, 9]) {
      const domains = buildDomains(numPlayers, 500, 500);
      for (const d of domains) {
        expect(d.x1).toBeLessThan(d.x2);
        expect(d.y1).toBeLessThan(d.y2);
      }
    }
  });

  it('domains cover distinct non-overlapping areas in the grid', () => {
    // Centres of each domain should differ between grid cells
    const domains = buildDomains(4, 100, 100);
    const centres = domains.map((d) => ({
      cx: (d.x1 + d.x2) / 2,
      cy: (d.y1 + d.y2) / 2,
    }));
    // All centres should be unique
    const unique = new Set(centres.map((c) => `${c.cx},${c.cy}`));
    expect(unique.size).toBe(domains.length);
  });

  it('single player produces one domain covering most of the map', () => {
    const domains = buildDomains(1, 100, 100);
    expect(domains).toHaveLength(1);
    const d = domains[0];
    expect(d.x2 - d.x1).toBeGreaterThan(0);
    expect(d.y2 - d.y1).toBeGreaterThan(0);
  });
});

// ---- buildStartingCluster ----

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('buildStartingCluster', () => {
  it('places three distinct, close stars with irregular distances inside the domain', () => {
    for (const numPlayers of [2, 4, 8, 9]) {
      for (const domain of buildDomains(numPlayers, 80, 62)) {
        const cluster = buildStartingCluster(domain, 3);
        expect(cluster.stars).toHaveLength(3);
        for (const star of cluster.stars) {
          expect(star.x).toBeGreaterThanOrEqual(domain.x1);
          expect(star.x).toBeLessThanOrEqual(domain.x2);
          expect(star.y).toBeGreaterThanOrEqual(domain.y1);
          expect(star.y).toBeLessThanOrEqual(domain.y2);
        }
        const uniquePositions = new Set(cluster.stars.map((star) => `${star.x},${star.y}`));
        expect(uniquePositions.size).toBe(3);

        const distances: number[] = [];
        for (let i = 0; i < cluster.stars.length; i++) {
          for (let j = i + 1; j < cluster.stars.length; j++) {
            distances.push(
              Math.hypot(
                cluster.stars[i].x - cluster.stars[j].x,
                cluster.stars[i].y - cluster.stars[j].y
              )
            );
          }
        }
        distances.sort((a, b) => a - b);
        expect(distances[0]).toBeGreaterThan(0);
        expect(distances[1]).toBeGreaterThan(distances[0]);
        expect(distances[2]).toBeGreaterThan(distances[1]);
        expect(distances[2]).toBeLessThanOrEqual(cluster.radius * 2 + 0.001);
        expect(cluster.radius).toBeLessThanOrEqual(6);
      }
    }
  });

  it('produces varied layouts for the same domain and seed range', () => {
    const domain = buildDomains(8, 80, 62)[0];
    const signatures = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const cluster = buildStartingCluster(domain, 3, seededRng(seed));
      signatures.add(
        cluster.stars
          .map((star) => `${star.x},${star.y}`)
          .sort()
          .join(';')
      );
    }
    expect(signatures.size).toBeGreaterThan(1);
  });

  it('supports one or two systems and rejects invalid counts', () => {
    const domain = { x1: 10, x2: 50, y1: 10, y2: 50 };
    expect(buildStartingCluster(domain, 1).stars).toHaveLength(1);
    expect(buildStartingCluster(domain, 2).stars).toHaveLength(2);
    expect(() => buildStartingCluster(domain, 0)).toThrow();
    expect(() => buildStartingCluster(domain, 1.5)).toThrow();
  });
});

describe('pickStartingStarType', () => {
  const allowedTypes = ['yellow', 'orange', 'white'];

  it('maps random values across all allowed starting star types', () => {
    expect(pickStartingStarType(allowedTypes, () => 0)).toBe('yellow');
    expect(pickStartingStarType(allowedTypes, () => 0.34)).toBe('orange');
    expect(pickStartingStarType(allowedTypes, () => 0.67)).toBe('white');
    expect(pickStartingStarType(allowedTypes, () => 1)).toBe('white');
  });

  it('rejects an empty allowed-type list', () => {
    expect(() => pickStartingStarType([], () => 0.5)).toThrow();
  });
});

// ---- poissonSample ----

describe('poissonSample', () => {
  it('always returns a non-negative integer', () => {
    for (let i = 0; i < 200; i++) {
      const result = poissonSample(5);
      expect(Number.isInteger(result)).toBe(true);
      expect(result).toBeGreaterThanOrEqual(0);
    }
  });

  it('sample mean is approximately lambda over many trials', () => {
    const lambda = 5;
    const N = 5000;
    let sum = 0;
    for (let i = 0; i < N; i++) sum += poissonSample(lambda);
    const mean = sum / N;
    // Within 10% of lambda
    expect(mean).toBeGreaterThan(lambda * 0.9);
    expect(mean).toBeLessThan(lambda * 1.1);
  });

  it('can return 0 (zero planets risk without a clamp)', () => {
    // The loop exits when p ≤ L = e^-lambda.  If Math.random() returns a
    // value ≤ L on the very first call, the loop exits with k=1 and the
    // function returns k-1 = 0.
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(poissonSample(5)).toBe(0);
    spy.mockRestore();
  });
});

// ---- samplePlanetCount ----

describe('samplePlanetCount', () => {
  it('always returns at least 1', () => {
    for (let i = 0; i < 200; i++) {
      expect(samplePlanetCount(5)).toBeGreaterThanOrEqual(1);
    }
  });

  it('returns 1 when poissonSample would return 0', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(samplePlanetCount(5)).toBe(1);
    spy.mockRestore();
  });

  it('returns the poissonSample value when it is already ≥ 1', () => {
    // Control Math.random so poissonSample returns 2:
    // k=1: p = 1 * 0.9 = 0.9 > L → continue
    // k=2: p = 0.9 * 0.9 = 0.81 > L → continue
    // k=3: p = 0.81 * 0.001 ≈ 0.00081 < L → exit, return k-1 = 2
    vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.9)
      .mockReturnValueOnce(0.9)
      .mockReturnValueOnce(0.001);
    expect(samplePlanetCount(5)).toBe(2);
    vi.restoreAllMocks();
  });
});

// ---- isValidGalaxyAge ----

describe('isValidGalaxyAge', () => {
  it('accepts young, average, old', () => {
    expect(isValidGalaxyAge('young')).toBe(true);
    expect(isValidGalaxyAge('average')).toBe(true);
    expect(isValidGalaxyAge('old')).toBe(true);
  });

  it('rejects invalid values', () => {
    expect(isValidGalaxyAge('ancient')).toBe(false);
    expect(isValidGalaxyAge('')).toBe(false);
    expect(isValidGalaxyAge('medium')).toBe(false);
  });
});
