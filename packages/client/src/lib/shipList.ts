import type { Ship } from '@mooo/shared';

export type ShipSortKey = 'name' | 'design' | 'hp' | 'location' | 'upkeep';
export type LocationFilter = 'all' | 'star' | 'planet' | 'transit';

/**
 * Filter ships by owner and location, then sort by the given key and direction.
 * Returns a new array without mutating the input.
 */
export function filterAndSortShips(
  ships: Ship[],
  currentPlayer: number,
  locationFilter: LocationFilter,
  sortKey: ShipSortKey,
  sortAsc: boolean,
  getLocation: (ship: Ship) => string,
  getUpkeep: (ship: Ship) => number,
): Ship[] {
  let result = ships.filter((s) => s.owner_id === currentPlayer);

  if (locationFilter !== 'all') {
    result = result.filter((s) => s.location_type === locationFilter);
  }

  result = [...result].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'name':
        cmp = a.name.localeCompare(b.name);
        break;
      case 'design':
        cmp = (a.design?.hull_size ?? '').localeCompare(b.design?.hull_size ?? '');
        break;
      case 'hp': {
        const aPct = a.max_hp > 0 ? a.hp / a.max_hp : 0;
        const bPct = b.max_hp > 0 ? b.hp / b.max_hp : 0;
        cmp = aPct - bPct;
        break;
      }
      case 'location':
        cmp = getLocation(a).localeCompare(getLocation(b));
        break;
      case 'upkeep':
        cmp = getUpkeep(a) - getUpkeep(b);
        break;
    }
    return sortAsc ? cmp : -cmp;
  });

  return result;
}

/**
 * Given current sort state and a clicked column key, return the new sort key
 * and direction. Clicking the same column toggles direction; clicking a
 * different column resets to ascending.
 */
export function toggleSort(
  currentKey: ShipSortKey,
  currentAsc: boolean,
  clickedKey: ShipSortKey,
): { key: ShipSortKey; asc: boolean } {
  if (currentKey === clickedKey) {
    return { key: currentKey, asc: !currentAsc };
  }
  return { key: clickedKey, asc: true };
}