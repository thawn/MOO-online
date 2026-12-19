import { describe, it, expect } from 'vitest';
import { canIntercept, isWithinInterceptRange, resolveInterception } from '../interception.js';
import { transitShipPosition } from '../shipMovement.js';
import type { Ship, ShipComponent, Star, ShipDesign } from '../../types';

const STARS: Star[] = [
  {
    id: 1,
    name: 'Alpha',
    x: 0.1,
    y: 0.1,
    type: 'G',
    system_focus: null,
    deployment_target_star_id: null,
    defend_only_owners: '',
  },
  {
    id: 2,
    name: 'Beta',
    x: 0.13,
    y: 0.13,
    type: 'G',
    system_focus: null,
    deployment_target_star_id: null,
    defend_only_owners: '',
  },
  {
    id: 3,
    name: 'Gamma',
    x: 0.9,
    y: 0.9,
    type: 'M',
    system_focus: null,
    deployment_target_star_id: null,
    defend_only_owners: '',
  },
];
const STARS_BY_ID = new Map(STARS.map((s) => [s.id, s]));

const COMPONENT_CONFIGS: ShipComponent[] = [
  {
    id: 1,
    name: 'ftl_drive',
    effects: { ftl: true },
    production_cost: 1,
    slot_cost: 1,
    tech_name: null,
    min_hull_size: null,
  },
  {
    id: 2,
    name: 'weapon_laser',
    effects: { attack: 1 },
    production_cost: 1,
    slot_cost: 1,
    tech_name: null,
    min_hull_size: null,
  },
];

const designWithFtlWeapon: ShipDesign = {
  id: 1,
  owner_id: 1,
  name: 'Scout',
  hull_size: 'small',
  components: ['ftl_drive', 'weapon_laser'],
};

const designFtlOnly: ShipDesign = {
  id: 2,
  owner_id: 2,
  name: 'ScoutNoWeapon',
  hull_size: 'small',
  components: ['ftl_drive'],
};

describe('interception', () => {
  describe('canIntercept', () => {
    it('returns true when ship design has FTL and weapon', () => {
      const ship: Ship = {
        id: 1,
        name: 'Scout',
        owner_id: 1,
        design_id: 1,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };
      expect(canIntercept(ship, COMPONENT_CONFIGS)).toBe(true);
    });

    it('returns false when ship design has FTL but no weapon', () => {
      const ship: Ship = {
        id: 2,
        name: 'Scout',
        owner_id: 2,
        design_id: 2,
        location_type: 'star',
        location_id: 2,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designFtlOnly,
      };
      expect(canIntercept(ship, COMPONENT_CONFIGS)).toBe(false);
    });

    it('returns false when ship has no design', () => {
      const ship: Ship = {
        id: 3,
        name: 'Orphan',
        owner_id: 1,
        design_id: 99,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
      };
      expect(canIntercept(ship, COMPONENT_CONFIGS)).toBe(false);
    });
  });

  describe('transitShipPosition', () => {
    it('interpolates position for transit ship', () => {
      const ship: Ship = {
        id: 1,
        name: 'Scout',
        owner_id: 1,
        design_id: 1,
        location_type: 'transit',
        location_id: 1,
        dest_star_id: 3,
        transit_progress: 0.5,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };
      const pos = transitShipPosition(ship, STARS_BY_ID);
      expect(pos).toEqual({ x: 0.5, y: 0.5 });
    });

    it('returns null for non-transit ship', () => {
      const ship: Ship = {
        id: 1,
        name: 'Scout',
        owner_id: 1,
        design_id: 1,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };
      expect(transitShipPosition(ship, STARS_BY_ID)).toBeNull();
    });
  });

  describe('getInterceptorPosition (internal, tested via isWithinInterceptRange)', () => {
    it('resolves interceptor at star coords, checked via range test', () => {
      const interceptor: Ship = {
        id: 1,
        name: 'Interceptor',
        owner_id: 1,
        design_id: 1,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };
      const target: Ship = {
        id: 2,
        name: 'Target',
        owner_id: 2,
        design_id: 2,
        location_type: 'transit',
        location_id: 1,
        dest_star_id: 2,
        transit_progress: 0.01,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designFtlOnly,
      };
      expect(isWithinInterceptRange(interceptor, target, STARS, 0.05, 0.05)).toBe(true);
    });
  });

  describe('isWithinInterceptRange', () => {
    it('returns true when interceptor is within combined detection range', () => {
      const interceptor: Ship = {
        id: 1,
        name: 'Interceptor',
        owner_id: 1,
        design_id: 1,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };

      const target: Ship = {
        id: 2,
        name: 'Target',
        owner_id: 2,
        design_id: 2,
        location_type: 'transit',
        location_id: 1,
        dest_star_id: 2,
        transit_progress: 0.3,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designFtlOnly,
      };

      expect(isWithinInterceptRange(interceptor, target, STARS, 0.05, 0.05)).toBe(true);
    });

    it('returns false when interceptor is beyond combined detection range', () => {
      const interceptor: Ship = {
        id: 1,
        name: 'Interceptor',
        owner_id: 1,
        design_id: 1,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };

      const target: Ship = {
        id: 2,
        name: 'Target',
        owner_id: 2,
        design_id: 2,
        location_type: 'transit',
        location_id: 3,
        dest_star_id: 1,
        transit_progress: 0.1,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designFtlOnly,
      };

      expect(isWithinInterceptRange(interceptor, target, STARS, 0.05, 0.05)).toBe(false);
    });
  });

  describe('resolveInterception', () => {
    it('resolves combat and returns battle with interceptingPlayerId', () => {
      const interceptor: Ship = {
        id: 1,
        name: 'Interceptor',
        owner_id: 1,
        design_id: 1,
        location_type: 'star',
        location_id: 1,
        dest_star_id: null,
        transit_progress: 0,
        hp: 100,
        max_hp: 100,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designWithFtlWeapon,
      };

      const target: Ship = {
        id: 2,
        name: 'Target',
        owner_id: 2,
        design_id: 2,
        location_type: 'transit',
        location_id: 1,
        dest_star_id: 2,
        transit_progress: 0.5,
        hp: 50,
        max_hp: 50,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        dispatched_this_turn: 0,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        design: designFtlOnly,
      };

      const result = resolveInterception(
        interceptor,
        target,
        COMPONENT_CONFIGS,
        STARS_BY_ID,
        'Alien',
        'Human',
        1
      );

      expect(result.battleResult).toBeDefined();
      expect(result.battleResult.interceptingPlayerId).toBe(1);
      expect(result.battleResult.star_id).toBe(2);
      expect(result.battleResult.starName).toBe('Beta');
    });
  });
});
