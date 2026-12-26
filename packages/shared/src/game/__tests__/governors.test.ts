import { describe, expect, it } from 'vitest';
import type { Star } from '../../types/star.js';
import {
  computeGovernorAllocation,
  resolveEffectiveGovernor,
  type GovernorType,
} from '../governors.js';
import { DEFAULT_PLANET_SPECIALS, planet, player } from './fixtures.js';

const enabledPlayer = player({ governors_enabled: 1, empire_governor: 'none' });
const star = (governor?: GovernorType | 'inherit' | 'none'): Pick<Star, 'governor'> => ({
  governor,
});

describe('resolveEffectiveGovernor', () => {
  it('returns null when governors are not enabled', () => {
    expect(
      resolveEffectiveGovernor(
        planet({ governor: 'ship' }),
        star('research'),
        player({ governors_enabled: 0, empire_governor: 'terraform' })
      )
    ).toBeNull();
  });

  it('uses planet, then system, then empire precedence', () => {
    const empire = player({ governors_enabled: 1, empire_governor: 'terraform' });
    expect(resolveEffectiveGovernor(planet({ governor: 'ship' }), star('research'), empire)).toBe(
      'ship'
    );
    expect(
      resolveEffectiveGovernor(planet({ governor: 'inherit' }), star('research'), empire)
    ).toBe('research');
    expect(resolveEffectiveGovernor(planet({ governor: 'inherit' }), star('inherit'), empire)).toBe(
      'terraform'
    );
  });

  it('allows explicit none to stop inheritance', () => {
    const empire = player({ governors_enabled: 1, empire_governor: 'terraform' });
    expect(resolveEffectiveGovernor(planet({ governor: 'none' }), star('ship'), empire)).toBeNull();
    expect(
      resolveEffectiveGovernor(planet({ governor: 'inherit' }), star('none'), empire)
    ).toBeNull();
  });
});

describe('computeGovernorAllocation', () => {
  it('ship governor builds industry until capped, then ships', () => {
    const growing = computeGovernorAllocation(
      planet({ governor: 'ship', industry: 50 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(growing?.focus).toBe('industryResources');
    expect(growing?.sliders.industryResources).toBeGreaterThan(0);
    expect(growing?.sliders.ecoResources).toBeGreaterThanOrEqual(0);
    expect(
      (growing?.sliders.industryResources ?? 0) + (growing?.sliders.ecoResources ?? 0)
    ).toBeCloseTo(100);

    const capped = computeGovernorAllocation(
      planet({ governor: 'ship', industry: 200 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(capped?.focus).toBe('shipResources');
    expect(capped?.sliders.shipResources).toBeGreaterThan(0);
    expect(capped?.sliders.industryResources).toBe(0);
  });

  it('research governor uses ecology at or below 60% population, then research', () => {
    const growing = computeGovernorAllocation(
      planet({ governor: 'research', max_pop: 10, population: 6 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(growing?.focus).toBe('ecoResources');
    expect(growing?.sliders.ecoResources).toBe(100);

    const researching = computeGovernorAllocation(
      planet({ governor: 'research', max_pop: 10, population: 6.1 }),
      enabledPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(researching?.focus).toBe('researchResources');
    expect(researching?.sliders.researchResources).toBeGreaterThan(0);
    expect(researching?.sliders.ecoResources).toBeGreaterThan(0);
  });

  it('terraform governor builds industry, then ecology until no further terraforming is possible', () => {
    const terraformPlayer = player({
      governors_enabled: 1,
      empire_governor: 'terraform',
      terraform_level: 2,
    });
    const industryPhase = computeGovernorAllocation(
      planet({ governor: 'inherit', environment: 'barren', industry: 50 }),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(industryPhase?.sliders.industryResources).toBeGreaterThan(0);
    expect(industryPhase?.sliders.ecoResources).toBeGreaterThan(0);

    const ecoPhase = computeGovernorAllocation(
      planet({ governor: 'inherit', environment: 'barren', industry: 200 }),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(ecoPhase?.sliders.ecoResources).toBe(100);

    const finished = computeGovernorAllocation(
      planet({ governor: 'inherit', environment: 'gaia', industry: 50 }),
      terraformPlayer,
      DEFAULT_PLANET_SPECIALS
    );
    expect(finished?.focus).toBe('industryResources');
    expect(finished?.sliders.shipResources).toBe(0);
    expect(finished?.sliders.industryResources).toBeGreaterThan(0);
  });
});
