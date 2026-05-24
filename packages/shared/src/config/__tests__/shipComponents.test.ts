import { describe, it, expect } from 'vitest';
import { designHasColonyBaseForEnv, designHasAnyColonyBase } from '../shipComponents.js';
import type { ShipDesign } from '../../types/ship.js';

function makeDesign(components: string[]): ShipDesign {
  return {
    id: 1,
    name: 'Test Ship',
    hull_size: 'medium',
    components,
    is_predefined: 1,
    owner_id: null,
  };
}

describe('designHasColonyBaseForEnv', () => {
  it('returns true for safe environment with standard colony_base', () => {
    const design = makeDesign(['ftl_drive', 'colony_base']);
    expect(designHasColonyBaseForEnv(design, 'terran')).toBe(true);
    expect(designHasColonyBaseForEnv(design, 'gaia')).toBe(true);
    expect(designHasColonyBaseForEnv(design, 'desert')).toBe(true);
  });

  it('returns false for standard colony_base on harsh environment', () => {
    const design = makeDesign(['ftl_drive', 'colony_base']);
    expect(designHasColonyBaseForEnv(design, 'toxic')).toBe(false);
    expect(designHasColonyBaseForEnv(design, 'barren')).toBe(false);
  });

  it('returns true for correct environment-specific colony base', () => {
    const design = makeDesign(['ftl_drive', 'colony_base_minimal']);
    expect(designHasColonyBaseForEnv(design, 'minimal')).toBe(true);
  });

  it('returns false for wrong environment-specific colony base', () => {
    const design = makeDesign(['ftl_drive', 'colony_base_minimal']);
    expect(designHasColonyBaseForEnv(design, 'toxic')).toBe(false);
    expect(designHasColonyBaseForEnv(design, 'terran')).toBe(false);
  });

  it('returns false when no colony base at all', () => {
    const design = makeDesign(['ftl_drive', 'weapon_laser']);
    expect(designHasColonyBaseForEnv(design, 'terran')).toBe(false);
    expect(designHasColonyBaseForEnv(design, 'toxic')).toBe(false);
  });
});

describe('designHasAnyColonyBase', () => {
  it('returns true for standard colony_base', () => {
    expect(designHasAnyColonyBase(makeDesign(['colony_base']))).toBe(true);
  });

  it('returns true for environment-specific colony base', () => {
    expect(designHasAnyColonyBase(makeDesign(['colony_base_toxic']))).toBe(true);
  });

  it('returns false when no colony base', () => {
    expect(designHasAnyColonyBase(makeDesign(['ftl_drive', 'weapon_laser']))).toBe(false);
  });
});
