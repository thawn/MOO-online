import type { Ship } from '@mooo/shared';

export function canCancelTransit(ship: Ship, currentPlayer: number): boolean {
  if (ship.owner_id !== currentPlayer) return false;
  if (ship.location_type !== 'transit') return false;
  return ship.dispatched_this_turn === 1 || ship.transit_progress >= 0;
}
