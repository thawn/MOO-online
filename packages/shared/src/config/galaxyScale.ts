import { GALAXY_SCALE as _GALAXY_SCALE } from './generatedConstants.js';

export const GALAXY_SCALE = _GALAXY_SCALE;

export function formatKpc(value: number, galaxyScale?: number): string {
  const scale = galaxyScale ?? GALAXY_SCALE;
  return `${Math.round(scale * value)}kpc`;
}
