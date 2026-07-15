import { describe, it, expect } from 'vitest';
import { validateSliderValue, validateLockedSliders } from '../userInputValidation.js';

describe('validateSliderValue', () => {
  it('accepts 0', () => {
    expect(validateSliderValue('ecoResources', 0)).toBeNull();
  });

  it('accepts 100', () => {
    expect(validateSliderValue('ecoResources', 100)).toBeNull();
  });

  it('accepts values in range', () => {
    expect(validateSliderValue('shipResources', 50)).toBeNull();
    expect(validateSliderValue('industryResources', 75.5)).toBeNull();
  });

  it('rejects negative values', () => {
    const err = validateSliderValue('shipResources', -1);
    expect(err).not.toBeNull();
    expect(err).toContain('shipResources');
    expect(err).toContain('0 and 100');
  });

  it('rejects values above 100', () => {
    const err = validateSliderValue('ecoResources', 101);
    expect(err).not.toBeNull();
    expect(err).toContain('ecoResources');
    expect(err).toContain('0 and 100');
  });

  it('rejects non-number types', () => {
    expect(validateSliderValue('test', '50' as unknown as number)).not.toBeNull();
    expect(validateSliderValue('test', null as unknown as number)).not.toBeNull();
    expect(validateSliderValue('test', undefined as unknown as number)).not.toBeNull();
    expect(validateSliderValue('test', NaN)).not.toBeNull();
    expect(validateSliderValue('test', Infinity)).not.toBeNull();
    expect(validateSliderValue('test', -Infinity)).not.toBeNull();
  });

  it('includes column name in error message', () => {
    const err = validateSliderValue('defenseResources', 'bad');
    expect(err).toContain('defenseResources');
  });
});

describe('validateLockedSliders', () => {
  it('accepts empty string', () => {
    expect(validateLockedSliders('')).toBeNull();
  });

  it('accepts valid single key', () => {
    expect(validateLockedSliders('industryResources')).toBeNull();
  });

  it('accepts multiple valid keys', () => {
    expect(validateLockedSliders('ecoResources,industryResources,researchResources')).toBeNull();
  });

  it('trims whitespace from keys', () => {
    expect(validateLockedSliders('ecoResources , industryResources ')).toBeNull();
  });

  it('rejects non-string values', () => {
    expect(validateLockedSliders(123 as unknown as string)).not.toBeNull();
    expect(validateLockedSliders(null as unknown as string)).not.toBeNull();
    expect(validateLockedSliders(undefined as unknown as string)).not.toBeNull();
    expect(validateLockedSliders([] as unknown as string)).not.toBeNull();
  });

  it('rejects invalid key names', () => {
    const err = validateLockedSliders('invalidKey');
    expect(err).not.toBeNull();
    expect(err).toContain('invalidKey');
  });

  it('rejects when one key in list is invalid', () => {
    const err = validateLockedSliders('ecoResources, badKey, industryResources');
    expect(err).not.toBeNull();
    expect(err).toContain('badKey');
  });

  it('accepts all five slider keys', () => {
    expect(
      validateLockedSliders(
        'shipResources,defenseResources,industryResources,ecoResources,researchResources'
      )
    ).toBeNull();
  });
});
