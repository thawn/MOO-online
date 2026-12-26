import { describe, it, expect } from 'vitest';
import {
  ADVANCED_CRUISER_DESIGN,
  ADVANCED_EMPIRE,
  GALAXY_MODES,
  isGalaxyMode,
} from '../../config/advancedEmpire.js';

describe('Advanced Empire configuration', () => {
  it('exposes the galaxy mode validator', () => {
    expect(GALAXY_MODES).toEqual(['standard', 'combat_arena', 'advanced_empire']);
    expect(isGalaxyMode('advanced_empire')).toBe(true);
    expect(isGalaxyMode('standard')).toBe(true);
    expect(isGalaxyMode('normal')).toBe(false);
  });

  it('defines three systems with five planets and the required specials', () => {
    expect(ADVANCED_EMPIRE.systemsPerPlayer).toBe(3);
    expect(ADVANCED_EMPIRE.systems).toHaveLength(3);
    const specials = ADVANCED_EMPIRE.systems.flatMap((system) => system.specials);
    expect(specials).toHaveLength(5);
    expect(specials.filter((special) => special === 'ultra-rich')).toHaveLength(1);
    expect(specials.filter((special) => special === 'inspiring')).toHaveLength(1);
    expect(specials.filter((special) => special === 'none')).toHaveLength(3);
    expect(ADVANCED_EMPIRE.planetSize).toBe('medium');
    expect(ADVANCED_EMPIRE.planetEnvironment).toBe('terran');
    expect(ADVANCED_EMPIRE.startingStarTypes).toEqual(['yellow', 'orange', 'white']);
  });

  it('starts players with three scouts, a colony ship, and an advanced cruiser', () => {
    expect(ADVANCED_EMPIRE.researchLevel).toBe(3);
    expect(ADVANCED_EMPIRE.startingFleet).toEqual([
      { designName: 'Scout', count: 3 },
      { designName: 'Colony Ship', count: 1 },
      { designName: ADVANCED_CRUISER_DESIGN.name, count: 1 },
    ]);
  });

  it('defines an advanced cruiser using level-3 defense components', () => {
    expect(ADVANCED_CRUISER_DESIGN.name).toBe('Advanced Cruiser');
    expect(ADVANCED_CRUISER_DESIGN.hullSize).toBe('large');
    expect(ADVANCED_CRUISER_DESIGN.components).toEqual([
      'ftl_drive',
      'weapon_plasma',
      'weapon_plasma',
      'weapon_plasma',
      'weapon_plasma',
      'armor_improved',
      'armor_improved',
      'shield_deflector',
    ]);
  });
});
