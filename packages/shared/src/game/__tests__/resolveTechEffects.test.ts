import { describe, it, expect } from 'vitest';
import { resolveTechEffects } from '../resolveTechEffects.js';
import type { Tech } from '../../types/tech.js';

function makeTech(overrides: Partial<Tech>): Tech {
  return {
    id: 1,
    name: 'Test',
    description: 'none',
    category: 'propulsion',
    level: 1,
    cost: 10,
    operation: 'set',
    target_table: 'players',
    target_column: 'ftl_speed',
    target_value: '0.1',
    effect: 'test',
    ...overrides,
  };
}

const speciesBase = {
  detectionRange: 0.05,
  shipDetectionRange: 0.01,
};

describe('resolveTechEffects', () => {
  it('resolves {{range}} for set max_ship_range', () => {
    const techs = [
      makeTech({
        operation: 'set',
        target_column: 'max_ship_range',
        target_value: '0.3',
        effect: '3x range ({{range}})',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    expect(resolved[0].effect).toBe('3x range (30kpc)');
  });

  it('resolves {{speed}} for set ftl_speed', () => {
    const techs = [
      makeTech({
        operation: 'set',
        target_column: 'ftl_speed',
        target_value: '0.025',
        effect: '2x FTL speed ({{speed}}/turn)',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    expect(resolved[0].effect).toBe('2x FTL speed (3kpc/turn)');
  });

  it('resolves {{detection}} for set detection_range', () => {
    const techs = [
      makeTech({
        operation: 'set',
        target_column: 'detection_range',
        target_value: '0.06',
        effect: 'Detection range ({{detection}})',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    // 0.06 * 100 = 6 → 6kpc
    expect(resolved[0].effect).toBe('Detection range (6kpc)');
  });

  it('resolves {{ship_detection}} for set ship_detection_range', () => {
    const techs = [
      makeTech({
        operation: 'set',
        target_column: 'ship_detection_range',
        target_value: '0.015',
        effect: 'Ship detection range ({{ship_detection}})',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    // 0.015 * 100 = 1.5 → rounds to 2
    expect(resolved[0].effect).toBe('Ship detection range (2kpc)');
  });

  it('resolves {{detection}} for multiply detection_range', () => {
    const techs = [
      makeTech({
        operation: 'multiply',
        target_column: 'detection_range',
        target_value: '1.25',
        effect: '+25% detection range ({{detection}})',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    // 0.05 * 1.25 * 100 = 6.25 → rounds to 6
    expect(resolved[0].effect).toBe('+25% detection range (6kpc)');
  });

  it('resolves {{ship_detection}} for multiply ship_detection_range', () => {
    const techs = [
      makeTech({
        operation: 'multiply',
        target_column: 'ship_detection_range',
        target_value: '1.5',
        effect: '+50% ship detection range ({{ship_detection}})',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    // 0.01 * 1.5 * 100 = 1.5 → rounds to 2
    expect(resolved[0].effect).toBe('+50% ship detection range (2kpc)');
  });

  it('passes through tech with no placeholders unchanged', () => {
    const techs = [
      makeTech({
        effect: '+20% GDP',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    expect(resolved[0].effect).toBe('+20% GDP');
  });

  it('uses custom galaxy scale', () => {
    const techs = [
      makeTech({
        operation: 'set',
        target_column: 'max_ship_range',
        target_value: '0.5',
        effect: '5x range ({{range}})',
      }),
    ];
    const resolved = resolveTechEffects(techs, 200, speciesBase);
    expect(resolved[0].effect).toBe('5x range (100kpc)');
  });

  it('does not resolve placeholder for mismatched operation', () => {
    const techs = [
      makeTech({
        operation: 'multiply',
        target_column: 'max_ship_range',
        target_value: '0.5',
        effect: '{{range}}',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    expect(resolved[0].effect).toBe('{{range}}');
  });

  it('does not resolve placeholder for mismatched column', () => {
    const techs = [
      makeTech({
        operation: 'set',
        target_column: 'ftl_speed',
        target_value: '0.1',
        effect: '{{range}}',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    expect(resolved[0].effect).toBe('{{range}}');
  });

  it('handles multiple techs at once', () => {
    const techs = [
      makeTech({
        id: 1,
        operation: 'set',
        target_column: 'max_ship_range',
        target_value: '0.15',
        effect: '+50% range ({{range}})',
      }),
      makeTech({
        id: 2,
        operation: 'set',
        target_column: 'ftl_speed',
        target_value: '0.05',
        effect: '4x FTL speed ({{speed}}/turn)',
      }),
    ];
    const resolved = resolveTechEffects(techs, 100, speciesBase);
    expect(resolved[0].effect).toBe('+50% range (15kpc)');
    expect(resolved[1].effect).toBe('4x FTL speed (5kpc/turn)');
  });
});
