import { describe, it, expect } from 'vitest';
import type { Ship, ShipSpotted, ShipComponent, ShipDesign } from '@mooo/shared';
import {
  getShipCategory,
  getCategoryIndex,
  shipStarId,
  groupOwnShipsByStar,
  groupOwnShipsAllByStar,
  groupOwnShipsByStarCategory,
  buildCategoriesSetByStar,
  groupOwnShipsFirstByStar,
  groupDetectedShipsByStar,
  groupDetectedShipsByStarOwnerCat,
  buildDetectedCategoriesSetByStarOwner,
  groupSpottedShipsByStar,
  groupSpottedShipsByStarOwner,
  groupOwnTransitShips,
  groupDetectedTransitShips,
} from '../gameMap/shipCategories.js';
import type { ShipCategory } from '../gameMap/shipCategories.js';

function makeComponent(name: string, attack = 0): ShipComponent {
  return {
    id: 1,
    name,
    effects: { attack },
    production_cost: 10,
    slot_cost: 1,
    min_hull_size: null,
    tech_id: null,
  };
}

const WEAPON_LASER = makeComponent('weapon_laser', 5);
const FTL_DRIVE = makeComponent('ftl_drive', 0);
const ARMED_COMPONENTS = [WEAPON_LASER, FTL_DRIVE];
const EMPTY_COMPONENTS: ShipComponent[] = [];

function makeDesign(components: string[]): ShipDesign {
  return { id: 1, owner_id: 1, name: 'test', hull_size: 'small', components };
}

function makeShip(
  id: number,
  locationType: Ship['location_type'] = 'star',
  locationId: number = 1,
  extra: Partial<Ship> = {}
): Ship {
  return {
    id,
    owner_id: extra.owner_id ?? 1,
    name: `Ship ${id}`,
    location_type: locationType,
    location_id: locationId,
    dest_star_id: extra.dest_star_id ?? null,
    origin_x: extra.origin_x ?? 0.1,
    origin_y: extra.origin_y ?? 0.1,
    transit_progress: 0,
    dispatched_this_turn: 0,
    hp: 100,
    max_hp: 100,
    fleet_id: null,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    design_id: 0,
    design: extra.design ?? undefined,
    star_id: extra.star_id ?? null,
  };
}

function makeSpottedShip(
  id: number,
  locationType: 'star' | 'planet' | 'transit' = 'star',
  locationId: number = 1,
  extra: Partial<ShipSpotted> = {}
): ShipSpotted {
  return {
    id,
    owner_id: extra.owner_id ?? 2,
    name: `Spotted ${id}`,
    location_type: locationType,
    location_id: locationId,
    transit_dest_x: 0,
    transit_dest_y: 0,
    transit_progress: 0,
    design_name: 'unknown',
    hull_size: 'small',
    star_id: extra.star_id ?? null,
  } as ShipSpotted;
}

const emptyPlanetLookup: Record<number, number> = {};
function makePlanetLookup(entries: Array<[number, number]>): Record<number, number> {
  return Object.fromEntries(entries);
}

describe('getShipCategory', () => {
  it('returns unarmed when design is null', () => {
    expect(getShipCategory(makeShip(1, 'star', 5), ARMED_COMPONENTS)).toBe('unarmed');
  });

  it('returns colony when design has colony_base', () => {
    const ship = makeShip(2, 'star', 5, { design: makeDesign(['colony_base', 'ftl_drive']) });
    expect(getShipCategory(ship, ARMED_COMPONENTS)).toBe('colony');
  });

  it('returns armed when design has weapon with attack > 0', () => {
    const ship = makeShip(3, 'star', 5, { design: makeDesign(['weapon_laser', 'ftl_drive']) });
    expect(getShipCategory(ship, ARMED_COMPONENTS)).toBe('armed');
  });

  it('returns colony over armed (colony_base check is first)', () => {
    const ship = makeShip(4, 'star', 5, {
      design: makeDesign(['colony_base', 'weapon_laser', 'ftl_drive']),
    });
    expect(getShipCategory(ship, [WEAPON_LASER, FTL_DRIVE])).toBe('colony');
  });

  it('returns unarmed when design has no attack components', () => {
    const ship = makeShip(5, 'star', 5, { design: makeDesign(['ftl_drive']) });
    expect(getShipCategory(ship, EMPTY_COMPONENTS)).toBe('unarmed');
  });
});

describe('getCategoryIndex', () => {
  it('returns 0 when category is the only present one', () => {
    expect(getCategoryIndex('armed', new Set(['armed']))).toBe(0);
  });

  it('returns correct index with colony + armed', () => {
    const set = new Set<ShipCategory>(['colony', 'armed']);
    expect(getCategoryIndex('colony', set)).toBe(0);
    expect(getCategoryIndex('armed', set)).toBe(1);
  });

  it('returns correct index with all three present', () => {
    const set = new Set<ShipCategory>(['colony', 'armed', 'unarmed']);
    expect(getCategoryIndex('colony', set)).toBe(0);
    expect(getCategoryIndex('armed', set)).toBe(1);
    expect(getCategoryIndex('unarmed', set)).toBe(2);
  });

  it('skips missing categories', () => {
    const set = new Set<ShipCategory>(['colony', 'unarmed']);
    expect(getCategoryIndex('colony', set)).toBe(0);
    expect(getCategoryIndex('unarmed', set)).toBe(1);
  });
});

describe('shipStarId', () => {
  it('returns location_id for star-located ship', () => {
    expect(shipStarId(makeShip(1, 'star', 42), emptyPlanetLookup)).toBe(42);
  });

  it('returns location_id for transit-located ship', () => {
    expect(shipStarId(makeShip(2, 'transit', 10), emptyPlanetLookup)).toBe(10);
  });

  it('returns star_id from planet lookup', () => {
    expect(shipStarId(makeShip(3, 'planet', 5), makePlanetLookup([[5, 99]]))).toBe(99);
  });

  it('prefers server star_id over planet lookup', () => {
    expect(shipStarId(makeShip(4, 'planet', 5, { star_id: 77 }), makePlanetLookup([[5, 99]]))).toBe(
      77
    );
  });

  it('returns null when planet not in lookup', () => {
    expect(shipStarId(makeShip(5, 'planet', 999), emptyPlanetLookup)).toBe(null);
  });
});

describe('groupOwnShipsByStar', () => {
  it('counts ships per star', () => {
    const ships = [makeShip(1, 'star', 10), makeShip(2, 'star', 10), makeShip(3, 'star', 20)];
    expect(groupOwnShipsByStar(ships, emptyPlanetLookup)).toEqual({ 10: 2, 20: 1 });
  });

  it('includes planet-located ships via lookup', () => {
    const lookup = makePlanetLookup([[1, 5]]);
    expect(groupOwnShipsByStar([makeShip(1, 'star', 5), makeShip(2, 'planet', 1)], lookup)).toEqual(
      { 5: 2 }
    );
  });

  it('excludes transit ships', () => {
    expect(
      groupOwnShipsByStar([makeShip(1, 'star', 10), makeShip(2, 'transit', 10)], emptyPlanetLookup)
    ).toEqual({ 10: 1 });
  });

  it('returns empty for no ships', () => {
    expect(groupOwnShipsByStar([], emptyPlanetLookup)).toEqual({});
  });
});

describe('groupOwnShipsAllByStar', () => {
  it('groups ships at each star', () => {
    const result = groupOwnShipsAllByStar(
      [makeShip(1, 'star', 10), makeShip(2, 'star', 10), makeShip(3, 'star', 20)],
      emptyPlanetLookup
    );
    expect(result[10]).toHaveLength(2);
    expect(result[20]).toHaveLength(1);
  });

  it('excludes transit ships', () => {
    const result = groupOwnShipsAllByStar(
      [makeShip(1, 'star', 10), makeShip(2, 'transit', 10)],
      emptyPlanetLookup
    );
    expect(Object.keys(result)).toEqual(['10']);
  });
});

describe('groupOwnShipsByStarCategory', () => {
  it('groups by star and category', () => {
    const ships = [
      makeShip(1, 'star', 10, { design: makeDesign(['weapon_laser', 'ftl_drive']) }),
      makeShip(2, 'star', 10, { design: makeDesign(['colony_base', 'ftl_drive']) }),
      makeShip(3, 'star', 10, { design: makeDesign(['weapon_laser', 'ftl_drive']) }),
    ];
    const result = groupOwnShipsByStarCategory(ships, emptyPlanetLookup, ARMED_COMPONENTS);
    expect(result['10_armed']!.ships).toHaveLength(2);
    expect(result['10_colony']!.ships).toHaveLength(1);
  });

  it('handles unarmed ships without design', () => {
    const result = groupOwnShipsByStarCategory(
      [makeShip(1, 'star', 5)],
      emptyPlanetLookup,
      EMPTY_COMPONENTS
    );
    expect(result['5_unarmed']!.ships).toHaveLength(1);
  });

  it('excludes transit ships', () => {
    const result = groupOwnShipsByStarCategory(
      [makeShip(1, 'star', 10), makeShip(2, 'transit', 10)],
      emptyPlanetLookup,
      EMPTY_COMPONENTS
    );
    expect(Object.keys(result)).toEqual(['10_unarmed']);
  });
});

describe('buildCategoriesSetByStar', () => {
  it('builds correct sets per star', () => {
    const groups: Record<string, { ships: Ship[]; category: ShipCategory }> = {
      '10_colony': { ships: [], category: 'colony' },
      '10_armed': { ships: [], category: 'armed' },
      '20_unarmed': { ships: [], category: 'unarmed' },
    };
    const result = buildCategoriesSetByStar(groups);
    expect(result[10]).toEqual(new Set(['colony', 'armed']));
    expect(result[20]).toEqual(new Set(['unarmed']));
  });

  it('returns empty for no groups', () => {
    const emptyGroups: Record<string, { ships: Ship[]; category: ShipCategory }> = {};
    expect(buildCategoriesSetByStar(emptyGroups)).toEqual({});
  });
});

describe('groupOwnShipsFirstByStar', () => {
  it('returns first ship at each star', () => {
    const result = groupOwnShipsFirstByStar(
      [makeShip(1, 'star', 10), makeShip(2, 'star', 10), makeShip(3, 'star', 20)],
      emptyPlanetLookup
    );
    expect(result[10].id).toBe(1);
    expect(result[20].id).toBe(3);
  });

  it('excludes transit ships', () => {
    const result = groupOwnShipsFirstByStar(
      [makeShip(1, 'star', 10), makeShip(2, 'transit', 10)],
      emptyPlanetLookup
    );
    expect(Object.keys(result)).toEqual(['10']);
  });
});

describe('groupDetectedShipsByStar', () => {
  it('counts detected ships per star', () => {
    expect(
      groupDetectedShipsByStar(
        [makeShip(1, 'star', 10, { owner_id: 2 }), makeShip(2, 'star', 10, { owner_id: 2 })],
        emptyPlanetLookup
      )
    ).toEqual({ 10: 2 });
  });

  it('excludes transit ships', () => {
    expect(
      groupDetectedShipsByStar(
        [makeShip(1, 'star', 10, { owner_id: 2 }), makeShip(2, 'transit', 10, { owner_id: 2 })],
        emptyPlanetLookup
      )
    ).toEqual({ 10: 1 });
  });
});

describe('groupDetectedShipsByStarOwnerCat', () => {
  it('groups by star, owner, and category', () => {
    const ships = [
      makeShip(1, 'star', 10, { owner_id: 2, design: makeDesign(['weapon_laser', 'ftl_drive']) }),
      makeShip(2, 'star', 10, { owner_id: 2, design: makeDesign(['weapon_laser', 'ftl_drive']) }),
      makeShip(3, 'star', 10, { owner_id: 3, design: makeDesign(['colony_base', 'ftl_drive']) }),
    ];
    const colors: Record<number, string> = { 2: '#ff0000', 3: '#00ff00' };
    const result = groupDetectedShipsByStarOwnerCat(
      ships,
      emptyPlanetLookup,
      colors,
      ARMED_COMPONENTS
    );
    expect(result['10_2_armed']!.ships).toHaveLength(2);
    expect(result['10_2_armed']!.color).toBe('#ff0000');
    expect(result['10_3_colony']!.ships).toHaveLength(1);
  });

  it('uses default color when owner not in map', () => {
    const result = groupDetectedShipsByStarOwnerCat(
      [makeShip(1, 'star', 10, { owner_id: 99 })],
      emptyPlanetLookup,
      {},
      EMPTY_COMPONENTS
    );
    expect(result['10_99_unarmed']!.color).toBe('#ff8800');
  });
});

describe('buildDetectedCategoriesSetByStarOwner', () => {
  it('builds correct sets per (star, owner)', () => {
    const groups: Record<string, { ships: Ship[]; color: string; category: ShipCategory }> = {
      '10_2_armed': { ships: [], color: '#f00', category: 'armed' },
      '10_2_colony': { ships: [], color: '#f00', category: 'colony' },
      '10_3_unarmed': { ships: [], color: '#0f0', category: 'unarmed' },
    };
    const result = buildDetectedCategoriesSetByStarOwner(groups);
    expect(result['10_2']).toEqual(new Set(['armed', 'colony']));
    expect(result['10_3']).toEqual(new Set(['unarmed']));
  });
});

describe('groupSpottedShipsByStar', () => {
  it('counts spotted ships per star', () => {
    expect(
      groupSpottedShipsByStar(
        [makeSpottedShip(1, 'star', 10), makeSpottedShip(2, 'star', 10)],
        emptyPlanetLookup
      )
    ).toEqual({ 10: 2 });
  });

  it('excludes transit ships', () => {
    expect(
      groupSpottedShipsByStar(
        [makeSpottedShip(1, 'star', 10), makeSpottedShip(2, 'transit', 10)],
        emptyPlanetLookup
      )
    ).toEqual({ 10: 1 });
  });
});

describe('groupSpottedShipsByStarOwner', () => {
  it('groups by star and owner', () => {
    const result = groupSpottedShipsByStarOwner(
      [
        makeSpottedShip(1, 'star', 10, { owner_id: 2 }),
        makeSpottedShip(2, 'star', 10, { owner_id: 3 }),
      ],
      emptyPlanetLookup
    );
    expect(result['10_2']!.ships).toHaveLength(1);
    expect(result['10_3']!.ships).toHaveLength(1);
  });
});

describe('groupOwnTransitShips', () => {
  it('groups transit ships by route', () => {
    const ships = [
      makeShip(1, 'transit', 10, {
        dest_star_id: 20,
        origin_x: 0.1,
        origin_y: 0.1,
        transit_progress: 0.5,
      }),
      makeShip(2, 'transit', 10, {
        dest_star_id: 20,
        origin_x: 0.1,
        origin_y: 0.1,
        transit_progress: 0.5,
      }),
    ];
    const result = groupOwnTransitShips(ships, EMPTY_COMPONENTS);
    expect(result).toHaveLength(1);
    expect(result[0].ships).toHaveLength(2);
  });

  it('separates ships on different routes', () => {
    const ships = [
      makeShip(1, 'transit', 10, {
        dest_star_id: 20,
        origin_x: 0.1,
        origin_y: 0.1,
        transit_progress: 0.5,
      }),
      makeShip(2, 'transit', 10, {
        dest_star_id: 30,
        origin_x: 0.1,
        origin_y: 0.1,
        transit_progress: 0.5,
      }),
    ];
    expect(groupOwnTransitShips(ships, EMPTY_COMPONENTS)).toHaveLength(2);
  });

  it('picks highest-priority category for group', () => {
    const ships = [
      makeShip(1, 'transit', 10, {
        dest_star_id: 20,
        transit_progress: 0.5,
        design: makeDesign(['colony_base', 'ftl_drive']),
      }),
      makeShip(2, 'transit', 10, {
        dest_star_id: 20,
        transit_progress: 0.5,
        design: makeDesign(['weapon_laser', 'ftl_drive']),
      }),
    ];
    const result = groupOwnTransitShips(ships, ARMED_COMPONENTS);
    expect(result[0].category).toBe('armed');
    expect(result[0].ships).toHaveLength(2);
  });

  it('excludes non-transit ships', () => {
    const result = groupOwnTransitShips(
      [makeShip(1, 'star', 10), makeShip(2, 'transit', 10, { dest_star_id: 20 })],
      EMPTY_COMPONENTS
    );
    expect(result).toHaveLength(1);
    expect(result[0].ships[0].id).toBe(2);
  });
});

describe('groupDetectedTransitShips', () => {
  it('groups by owner and route', () => {
    const ships = [
      makeShip(1, 'transit', 10, {
        owner_id: 2,
        dest_star_id: 20,
        transit_progress: 0.5,
        design: makeDesign(['weapon_laser']),
      }),
      makeShip(2, 'transit', 10, {
        owner_id: 2,
        dest_star_id: 20,
        transit_progress: 0.5,
        design: makeDesign(['weapon_laser']),
      }),
      makeShip(3, 'transit', 10, { owner_id: 3, dest_star_id: 20, transit_progress: 0.5 }),
    ];
    const result = groupDetectedTransitShips(ships, ARMED_COMPONENTS);
    expect(result).toHaveLength(2);
  });

  it('picks highest-priority category per group', () => {
    const ships = [
      makeShip(1, 'transit', 10, {
        owner_id: 2,
        dest_star_id: 20,
        transit_progress: 0.5,
        design: makeDesign(['colony_base', 'ftl_drive']),
      }),
      makeShip(2, 'transit', 10, {
        owner_id: 2,
        dest_star_id: 20,
        transit_progress: 0.5,
        design: makeDesign(['weapon_laser', 'ftl_drive']),
      }),
    ];
    expect(groupDetectedTransitShips(ships, ARMED_COMPONENTS)[0].category).toBe('armed');
  });
});
