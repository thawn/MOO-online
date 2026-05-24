import { describe, it, expect } from 'vitest';
import { designHasColonyBase } from '../shipComponents.js';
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

describe('designHasColonyBase', () => {
  it('returns true for standard colony_base', () => {
    expect(designHasColonyBase(makeDesign(['colony_base']))).toBe(true);
  });

  it('returns true with other components', () => {
    expect(designHasColonyBase(makeDesign(['ftl_drive', 'colony_base']))).toBe(true);
  });

  it('returns false when no colony base', () => {
    expect(designHasColonyBase(makeDesign(['ftl_drive', 'weapon_laser']))).toBe(false);
  });
});
