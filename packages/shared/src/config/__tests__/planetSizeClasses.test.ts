import { describe, it, expect } from 'vitest';
import {
  calculateMaxPop,
  getPlanetSizeClass,
  PLANET_SIZE_CLASS,
} from '../../config/planetSizeClasses.js';

describe('PLANET_SIZE_CLASS', () => {
  it('maps all known planet sizes to CSS classes', () => {
    expect(PLANET_SIZE_CLASS.tiny).toBe('planet-image-tiny');
    expect(PLANET_SIZE_CLASS.small).toBe('planet-image-small');
    expect(PLANET_SIZE_CLASS.medium).toBe('planet-image-medium');
    expect(PLANET_SIZE_CLASS.large).toBe('planet-image-large');
    expect(PLANET_SIZE_CLASS.huge).toBe('planet-image-huge');
  });

  it('has exactly 5 entries', () => {
    expect(Object.keys(PLANET_SIZE_CLASS)).toHaveLength(5);
  });
});

describe('calculateMaxPop', () => {
  it('calculates and rounds population capacity', () => {
    expect(calculateMaxPop(8, 1.2)).toBe(9.6);
    expect(calculateMaxPop(6, 0.8)).toBe(4.8);
    expect(calculateMaxPop(10, 1.1)).toBe(11);
  });

  it('never drops below the minimum population capacity', () => {
    expect(calculateMaxPop(1, 0.01)).toBe(0.1);
  });
});

describe('getPlanetSizeClass', () => {
  it('returns correct class for each known size', () => {
    expect(getPlanetSizeClass('tiny')).toBe('planet-image-tiny');
    expect(getPlanetSizeClass('small')).toBe('planet-image-small');
    expect(getPlanetSizeClass('medium')).toBe('planet-image-medium');
    expect(getPlanetSizeClass('large')).toBe('planet-image-large');
    expect(getPlanetSizeClass('huge')).toBe('planet-image-huge');
  });

  it('returns fallback class for unknown size', () => {
    expect(getPlanetSizeClass('unknown')).toBe('planet-image-medium');
    expect(getPlanetSizeClass('')).toBe('planet-image-medium');
    expect(getPlanetSizeClass('x')).toBe('planet-image-medium');
  });
});
