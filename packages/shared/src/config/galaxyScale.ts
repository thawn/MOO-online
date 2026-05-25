export const GALAXY_SCALE = 100;

export function formatKpc(value: number, galaxyScale?: number): string {
  const scale = galaxyScale ?? GALAXY_SCALE;
  return `${Math.round(scale * value)}kpc`;
}
