/**
 * Pure planet slider key definitions shared by game logic and schema codegen.
 * Must not import generated constants or other generated output.
 */
export type SliderKey =
  'shipResources' | 'defenseResources' | 'industryResources' | 'ecoResources' | 'researchResources';

export const SLIDER_KEYS: SliderKey[] = [
  'shipResources',
  'defenseResources',
  'industryResources',
  'ecoResources',
  'researchResources',
];
