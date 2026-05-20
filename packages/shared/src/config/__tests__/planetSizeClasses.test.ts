import { describe, it, expect } from 'vitest';
import { getPlanetSizeClass, PLANET_SIZE_CLASS } from '../../config/planetSizeClasses.js';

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
