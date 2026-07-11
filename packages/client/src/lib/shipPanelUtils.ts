import type { Ship } from '@mooo/shared';

export function canCancelTransit(ship: Ship, currentPlayer: number, canRedirect: boolean): boolean {
  if (ship.owner_id !== currentPlayer) return false;
  if (ship.location_type !== 'transit') return false;
  if (ship.dispatched_this_turn !== 1 && !canRedirect) return false;
  return true;
}
