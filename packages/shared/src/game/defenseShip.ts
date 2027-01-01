import type { Ship } from '../types/ship.js';

/** Synthetic planetary-defense ship with scaled combat stats. */
export interface DefenseShip extends Ship {
  _defensePlanetId: number;
  _defenseScaledAttack: number;
  _defenseScaledShield: number;
  _defenseShotDamage: number;
  _defenseShotCount: number;
  _defenseOriginalHp: number;
  _defenseScale: number;
}

export function isDefenseShip(ship: Ship): ship is DefenseShip {
  return ship.id < 0 && '_defenseScaledAttack' in ship;
}
