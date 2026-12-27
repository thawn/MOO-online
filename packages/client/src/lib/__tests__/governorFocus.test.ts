import { describe, expect, it } from 'vitest';
import {
  decodeEmpireChoice,
  decodeSystemChoice,
  getEmpireChoiceLabel,
  getEmpireChoiceValue,
  getSystemChoiceValue,
} from '../governorFocus.js';

describe('governor focus choices', () => {
  it('encodes and decodes system governor, focus, inherit, and none states', () => {
    expect(getSystemChoiceValue({ system_focus: null, governor: 'inherit' })).toBe('inherit');
    expect(getSystemChoiceValue({ system_focus: null, governor: 'none' })).toBe('none');
    expect(getSystemChoiceValue({ system_focus: 'researchResources', governor: 'none' })).toBe(
      'researchResources'
    );
    expect(getSystemChoiceValue({ system_focus: 'researchResources', governor: 'ship' })).toBe(
      'governor:ship'
    );

    expect(decodeSystemChoice('governor:research')).toEqual({ governor: 'research' });
    expect(decodeSystemChoice('inherit')).toEqual({ system_focus: null, governor: 'inherit' });
    expect(decodeSystemChoice('none')).toEqual({ system_focus: null, governor: 'none' });
    expect(decodeSystemChoice('industryResources')).toEqual({
      system_focus: 'industryResources',
      governor: 'none',
    });
  });

  it('encodes and decodes empire governor and manual focus states', () => {
    expect(
      getEmpireChoiceValue({ empire_focus: 'industryResources', empire_governor: 'none' })
    ).toBe('industryResources');
    expect(
      getEmpireChoiceValue({ empire_focus: 'industryResources', empire_governor: 'terraform' })
    ).toBe('governor:terraform');
    expect(
      getEmpireChoiceLabel({ empire_focus: 'industryResources', empire_governor: 'none' })
    ).toBe('Industry');
    expect(
      getEmpireChoiceLabel({ empire_focus: 'researchResources', empire_governor: 'ship' })
    ).toBe('Governor: Ship');

    expect(decodeEmpireChoice('governor:research')).toEqual({ empire_governor: 'research' });
    expect(decodeEmpireChoice('researchResources')).toEqual({
      empire_focus: 'researchResources',
      empire_governor: 'none',
    });
  });
});
