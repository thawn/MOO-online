import type { Ship } from '../types/ship.js';

const FLEET_NAMES = [
  'Alpha',
  'Beta',
  'Gamma',
  'Delta',
  'Epsilon',
  'Zeta',
  'Eta',
  'Theta',
  'Iota',
  'Kappa',
  'Lambda',
  'Mu',
  'Nu',
  'Xi',
  'Omicron',
  'Pi',
  'Rho',
  'Sigma',
  'Tau',
  'Upsilon',
  'Phi',
  'Chi',
  'Psi',
  'Omega',
];

/**
 * Generate an auto-name for a fleet based on how many the player already has.
 * "Fleet Alpha", "Fleet Beta", etc. Wraps with a numeric suffix after Omega.
 */
export function autoFleetName(fleetCount: number): string {
  if (fleetCount < FLEET_NAMES.length) {
    return `Fleet ${FLEET_NAMES[fleetCount]}`;
  }
  const idx = fleetCount - FLEET_NAMES.length + 1;
  return `Fleet ${idx}`;
}

/** Returns a copy of the ship with fleet_id cleared. */
export function removeFromFleet(ship: Ship): Ship {
  return { ...ship, fleet_id: null };
}
