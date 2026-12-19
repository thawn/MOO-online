import type { Ship, Fleet } from '../types/ship.js';

/** Groups of ships within a fleet at a location. */
export interface FleetGroup {
  fleet: Fleet;
  ships: Ship[];
}

/** Result of grouping ships by fleet. */
export interface ShipsByFleet {
  /** Fleet groups with at least one ship. */
  fleets: FleetGroup[];
  /** Ships not assigned to any fleet. */
  soloShips: Ship[];
}

/**
 * Group ships by fleet membership. Ships without a fleet_id, or whose
 * fleet_id references a fleet not present in `fleets`, are returned as
 * soloShips so no ship can disappear from the UI. Only fleets that have at
 * least one ship are included.
 */
export function groupShipsByFleet(ships: Ship[], fleets: Fleet[]): ShipsByFleet {
  const fleetsById = new Map(fleets.map((f) => [f.id, f]));
  const fleetGroups: FleetGroup[] = [];

  for (const [fleetId, fleet] of fleetsById) {
    const groupShips = ships.filter((s) => s.fleet_id === fleetId);
    if (groupShips.length > 0) {
      fleetGroups.push({ fleet, ships: groupShips });
    }
  }

  const soloShips = ships.filter((s) => s.fleet_id == null || !fleetsById.has(s.fleet_id));

  return { fleets: fleetGroups, soloShips };
}

/**
 * Group ships by fleet_id, returning entries for menu display.
 * Ships in a fleet appear as a single entry; solo ships individually.
 */
export interface ShipMenuEntry {
  /** Ship id or fleet id. */
  id: number;
  /** Display name. */
  name: string;
  /** Design id of the first ship (for icon). */
  design_id: number;
  /** True if this entry represents a fleet group. */
  isFleet: boolean;
  /** All ships in the fleet (only set when isFleet is true). */
  fleetShips?: Ship[];
  /** True if this is the special "All" combine-all entry. */
  isCombineAll?: boolean;
}

/**
 * Build menu entries for a list of ships, grouping by fleet_id.
 * Ships in a fleet appear as a single group entry; solo ships individually.
 */
export function buildShipMenuEntries(ships: Ship[], fleets: Fleet[]): ShipMenuEntry[] {
  const fleetMap = new Map<number, Ship[]>();
  const soloShips: Ship[] = [];
  const fleetNameBy = new Map(fleets.map((f) => [f.id, f.name]));

  for (const s of ships) {
    if (s.fleet_id != null) {
      if (!fleetMap.has(s.fleet_id)) fleetMap.set(s.fleet_id, []);
      fleetMap.get(s.fleet_id)!.push(s);
    } else {
      soloShips.push(s);
    }
  }

  const entries: ShipMenuEntry[] = [];

  for (const [fleetId, group] of fleetMap) {
    const fleetName = fleetNameBy.get(fleetId) ?? `Fleet ${fleetId}`;
    entries.push({
      id: fleetId,
      name: `${fleetName} (${group.length} ship${group.length > 1 ? 's' : ''})`,
      design_id: group[0].design_id,
      isFleet: true,
      fleetShips: group,
    });
  }

  for (const s of soloShips) {
    entries.push({
      id: s.id,
      name: s.name,
      design_id: s.design_id,
      isFleet: false,
    });
  }

  return entries;
}

/**
 * Check whether all ships in a fleet can move (every ship has FTL).
 * Takes an array of ships and a function that checks FTL for a single ship.
 */
export function canAllShipsMove(ships: Ship[], canMove: (ship: Ship) => boolean): boolean {
  return ships.length > 0 && ships.every(canMove);
}

/**
 * Build menu entries including an "All" entry at the top that combines
 * all FTL-capable ships (filtered by canMove predicate). Ships already
 * in fleets are included (merged into the mega-fleet on selection).
 */
export function buildShipMenuEntriesWithAll(
  ships: Ship[],
  fleets: Fleet[],
  canMove: (ship: Ship) => boolean
): ShipMenuEntry[] {
  const ftlShips = ships.filter(canMove);
  if (ftlShips.length === 0) {
    return buildShipMenuEntries(ships, fleets);
  }

  const allEntry: ShipMenuEntry = {
    id: -1,
    name: `All (${ftlShips.length} ship${ftlShips.length > 1 ? 's' : ''})`,
    design_id: ftlShips[0].design_id,
    isFleet: true,
    isCombineAll: true,
    fleetShips: ftlShips,
  };

  const rest = buildShipMenuEntries(ships, fleets);
  return [allEntry, ...rest];
}
