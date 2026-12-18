import type { SliderKey } from '@mooo/shared';

export const SLIDER_LABELS: Record<SliderKey, string> = {
  shipResources: 'Ships',
  defenseResources: 'Defense',
  industryResources: 'Industry',
  ecoResources: 'Ecology',
  researchResources: 'Research',
};

export const FOCUS_LABELS: Record<string, string> = {
  shipResources: 'Ships',
  defenseResources: 'Defense',
  industryResources: 'Industry',
  ecoResources: 'Ecology',
  researchResources: 'Research',
};

export const EMPIRE_FOCUS_OPTIONS = [
  { value: 'industryResources', label: 'Industry' },
  { value: 'ecoResources', label: 'Ecology' },
  { value: 'researchResources', label: 'Research' },
  { value: 'shipResources', label: 'Ships' },
  { value: 'defenseResources', label: 'Defense' },
] as const;
