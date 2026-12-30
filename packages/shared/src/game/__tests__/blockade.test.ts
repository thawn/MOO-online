/**
 * Unit tests for blockade mechanics.
 */

import { describe, it, expect } from 'vitest';
import { getBlockadingPlayerIds, isPlayerBlockadedAtStar } from '../blockade.js';
import type { Ship, ShipComponent, ShipDesign } from '../../types/ship.js';

function makeDesign(components: string[]): ShipDesign {
  return { id: 1, name: 'Test', hull_size: 'small', components, owner_id: 1 };
}

function makeShip(
  id: number,
  owner: number,
  starId: number,
  components: string[],
  isBlockading = false,
  locationType: 'star' | 'transit' | 'planet' = 'star'
): Ship {
  return {
    id,
    owner_id: owner,
    design_id: 1,
    name: `Ship${id}`,
    location_type: locationType,
    location_id: starId,
    star_id: locationType === 'transit' ? null : starId,
    dest_star_id: locationType === 'transit' ? 99 : null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp: 20,
    max_hp: 20,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: isBlockading,
    dispatched_this_turn: 0,
    fleet_id: null,
    design: makeDesign(components),
  };
}

const COMPONENT_CONFIGS: ShipComponent[] = [
  {
    id: 1,
    name: 'weapon_laser',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { attack: 2 },
    tech_name: null,
  },
  {
    id: 2,
    name: 'ftl_drive',
    slot_cost: 2,
    production_cost: 100,
    min_hull_size: 'small',
    effects: { ftl: true },
    tech_name: null,
  },
  {
    id: 3,
    name: 'colony_base',
    slot_cost: 8,
    production_cost: 500,
    min_hull_size: 'medium',
    effects: { colonize: true, pop: 0.1, factories: 2 },
    tech_name: null,
  },
];

describe('getBlockadingPlayerIds', () => {
  it('returns empty set when no active blockades', () => {
    const ships = [makeShip(1, 1, 1, ['weapon_laser'], false)];
    expect(getBlockadingPlayerIds(ships, 1, COMPONENT_CONFIGS).size).toBe(0);
  });

  it('returns blockading player id', () => {
    const ships = [makeShip(1, 2, 1, ['weapon_laser'], true)];
    const ids = getBlockadingPlayerIds(ships, 1, COMPONENT_CONFIGS);
    expect(ids.has(2)).toBe(true);
    expect(ids.size).toBe(1);
  });

  it('returns multiple blockading player ids', () => {
    const ships = [
      makeShip(1, 2, 1, ['weapon_laser'], true),
      makeShip(2, 3, 1, ['weapon_laser'], true),
    ];
    const ids = getBlockadingPlayerIds(ships, 1, COMPONENT_CONFIGS);
    expect(ids.has(2)).toBe(true);
    expect(ids.has(3)).toBe(true);
    expect(ids.size).toBe(2);
  });
});

describe('isPlayerBlockadedAtStar', () => {
  it('returns false when no opponents are blockading', () => {
    const ships = [makeShip(1, 1, 1, ['weapon_laser'], true)]; // player 1 blockading themselves
    // Player 1 checking if they are blockaded — should be false (own blockade doesn't count)
    expect(isPlayerBlockadedAtStar(ships, 1, 1, COMPONENT_CONFIGS)).toBe(false);
  });

  it('returns true when an opponent is blockading', () => {
    const ships = [makeShip(1, 2, 1, ['weapon_laser'], true)]; // player 2 blockading
    // Player 1 checking if they are blockaded by player 2 — yes
    expect(isPlayerBlockadedAtStar(ships, 1, 1, COMPONENT_CONFIGS)).toBe(true);
  });

  it('returns false when the blocking ship is in transit', () => {
    const ships = [makeShip(1, 2, 1, ['weapon_laser'], true, 'transit')];
    expect(isPlayerBlockadedAtStar(ships, 1, 1, COMPONENT_CONFIGS)).toBe(false);
  });

  it('ignores blockaders that are not opponents', () => {
    const ships = [makeShip(1, 2, 1, ['weapon_laser'], true)];
    expect(
      isPlayerBlockadedAtStar(ships, 1, 1, COMPONENT_CONFIGS, (ownerId) => ownerId !== 2)
    ).toBe(false);
  });
});
