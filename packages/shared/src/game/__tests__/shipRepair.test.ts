/**
 * Unit tests for ship repair logic.
 */

import { describe, it, expect } from 'vitest';
import { computeShipRepairCost } from '../../config/shipComponents.js';
import { applyShipRepairs } from '../shipRepair.js';
import type { ShipDesign, Ship, ShipHullSize, ShipComponent } from '../../types/ship.js';

// ── Test data ──────────────────────────────────────────────────────────────────

const hullConfigs: ShipHullSize[] = [
  { id: 1, name: 'tiny', slots: 2, base_cost: 50, base_hp: 10 },
  { id: 2, name: 'small', slots: 4, base_cost: 100, base_hp: 20 },
  { id: 3, name: 'medium', slots: 8, base_cost: 200, base_hp: 40 },
  { id: 4, name: 'large', slots: 16, base_cost: 400, base_hp: 80 },
];

const componentConfigs: ShipComponent[] = [
  {
    id: 1,
    name: 'ftl_drive',
    slot_cost: 2,
    production_cost: 100,
    min_hull_size: 'small',
    effects: { ftl: true },
    tech_name: null,
  },
  {
    id: 2,
    name: 'weapon_laser',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { attack: 2 },
    tech_name: null,
  },
  {
    id: 3,
    name: 'armor_plating',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { hp_bonus: 20 },
    tech_name: null,
  },
];

function makeDesign(
  hull: string,
  components: string[],
  overrides?: Partial<ShipDesign>
): ShipDesign {
  return {
    id: 1,
    name: 'Test',
    hull_size: hull,
    components,
    owner_id: 1,
    ...overrides,
  };
}

function makeShip(hp: number, maxHp: number, design: ShipDesign, overrides?: Partial<Ship>): Ship {
  return {
    id: 1,
    name: design.name,
    owner_id: 1,
    design_id: design.id,
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp,
    max_hp: maxHp,
    is_retreating: false,
    is_stand_down: false,
    dispatched_this_turn: 0,
    is_blockading: false,
    fleet_id: null,
    design,
    star_id: null,
    ...overrides,
  };
}

// ── computeShipRepairCost tests ────────────────────────────────────────────────

describe('computeShipRepairCost', () => {
  it('returns 0 when ship is at full HP', () => {
    const cost = computeShipRepairCost(
      20,
      20,
      'small',
      ['ftl_drive'],
      hullConfigs,
      componentConfigs
    );
    expect(cost).toBe(0);
  });

  it('returns 0 when HP exceeds max (edge case)', () => {
    const cost = computeShipRepairCost(
      25,
      20,
      'small',
      ['ftl_drive'],
      hullConfigs,
      componentConfigs
    );
    expect(cost).toBe(0);
  });

  it('computes correct cost for half damage — tiny hull', () => {
    // tiny hull: cost=50, hp=10, damage=5 → cost = 0.5 * (5/10) * 50 = 12.5
    const cost = computeShipRepairCost(5, 10, 'tiny', [], hullConfigs, componentConfigs);
    expect(cost).toBe(12.5);
  });

  it('computes correct cost for 20% damage — small + ftl_drive', () => {
    // cost = 100 + 100 = 200, hp = 20, damage = 4
    // repair = 0.5 * (4/20) * 200 = 0.5 * 0.2 * 200 = 20
    const cost = computeShipRepairCost(
      16,
      20,
      'small',
      ['ftl_drive'],
      hullConfigs,
      componentConfigs
    );
    expect(cost).toBe(20);
  });

  it('computes correct cost for full replacement — medium + ftl_drive + laser', () => {
    // cost = 200 + 400 + 40 = 640, hp = 40, damage = 40 (fully destroyed)
    // repair = 0.5 * (40/40) * 640 = 320
    const cost = computeShipRepairCost(
      0,
      40,
      'medium',
      ['ftl_drive', 'weapon_laser'],
      hullConfigs,
      componentConfigs
    );
    expect(cost).toBe(320);
  });
});

// ── applyShipRepairs tests ──────────────────────────────────────────────────────

describe('applyShipRepairs', () => {
  it('returns all ships unrepaired when budget is 0', () => {
    const scout = makeShip(10, 20, makeDesign('small', ['ftl_drive']));
    const { repaired, unrepaired, pointsUsed } = applyShipRepairs(
      [scout],
      0,
      hullConfigs,
      componentConfigs
    );
    expect(repaired).toHaveLength(0);
    expect(unrepaired).toHaveLength(1);
    expect(pointsUsed).toBe(0);
  });

  it('fully repairs a ship when budget is sufficient', () => {
    // tiny hull, hp=5/10, repair cost = 12.5
    const ship = makeShip(5, 10, makeDesign('tiny', []));
    const { repaired, unrepaired, pointsUsed } = applyShipRepairs(
      [ship],
      50,
      hullConfigs,
      componentConfigs
    );
    expect(repaired).toHaveLength(1);
    expect(repaired[0].hp).toBe(10);
    expect(repaired[0].max_hp).toBe(10);
    expect(unrepaired).toHaveLength(0);
    expect(pointsUsed).toBeCloseTo(12.5);
  });

  it('partially repairs a ship when budget is insufficient', () => {
    // tiny hull, hp=5/10, full repair cost = 12.5, budget = 6.25 (half)
    // healRatio = 6.25 / 12.5 = 0.5, healPoints = floor(0.5 * 5) = 2
    const ship = makeShip(5, 10, makeDesign('tiny', []));
    const { repaired, pointsUsed } = applyShipRepairs([ship], 6.25, hullConfigs, componentConfigs);
    expect(repaired).toHaveLength(1);
    expect(repaired[0].hp).toBe(7); // 5 + 2
    expect(pointsUsed).toBeCloseTo(6.25);
  });

  it('repairs most damaged ship first', () => {
    // Ship A: hp=2, max=20 (10% HP). Ship B: hp=15, max=20 (75% HP)
    // design: small + ftl_drive, cost=200, maxHP=20
    const design = makeDesign('small', ['ftl_drive']);
    const shipA = makeShip(2, 20, design, { id: 1 });
    const shipB = makeShip(15, 20, design, { id: 2 });

    // Full repair cost for A: 0.5 * (18/20) * 200 = 0.5 * 0.9 * 200 = 90
    // Full repair cost for B: 0.5 * (5/20) * 200 = 0.5 * 0.25 * 200 = 25
    // Budget = 95 → repairs A fully (90), then B with remaining 5 → partial
    const { repaired } = applyShipRepairs([shipA, shipB], 95, hullConfigs, componentConfigs);
    expect(repaired).toHaveLength(2);
    expect(repaired[0].id).toBe(1);
    expect(repaired[0].hp).toBe(20);
    // Ship B: cost 25, available 5, healRatio = 5/25 = 0.2, healPoints = floor(0.2*5) = 1
    expect(repaired[1].id).toBe(2);
    expect(repaired[1].hp).toBe(16);
  });

  it('skips ships without design', () => {
    const ship = makeShip(5, 10, makeDesign('tiny', []));
    delete (ship as any).design;
    const { repaired, unrepaired, pointsUsed } = applyShipRepairs(
      [ship],
      50,
      hullConfigs,
      componentConfigs
    );
    expect(repaired).toHaveLength(0);
    expect(unrepaired).toHaveLength(0);
    expect(pointsUsed).toBe(0);
  });

  it('handles fully destroyed ship', () => {
    const ship = makeShip(0, 20, makeDesign('small', ['ftl_drive']));
    // repair cost = 0.5 * (20/20) * 200 = 100
    const { repaired, pointsUsed } = applyShipRepairs([ship], 200, hullConfigs, componentConfigs);
    expect(repaired).toHaveLength(1);
    expect(repaired[0].hp).toBe(20);
    expect(pointsUsed).toBeCloseTo(100);
  });

  it('handles empty ship list', () => {
    const { repaired, unrepaired, pointsUsed } = applyShipRepairs(
      [],
      50,
      hullConfigs,
      componentConfigs
    );
    expect(repaired).toHaveLength(0);
    expect(unrepaired).toHaveLength(0);
    expect(pointsUsed).toBe(0);
  });

  it('handles multiple ships with exact budget', () => {
    const design1 = makeDesign('tiny', []);
    const design2 = makeDesign('tiny', []);
    // ship1: hp=5/10, cost=12.5
    // ship2: hp=0/10, cost=0.5 * (10/10) * 50 = 25
    const ship1 = makeShip(5, 10, design1, { id: 1 });
    const ship2 = makeShip(0, 10, design2, { id: 2 });
    const { repaired, pointsUsed } = applyShipRepairs(
      [ship1, ship2],
      37.5,
      hullConfigs,
      componentConfigs
    );
    expect(repaired).toHaveLength(2);
    expect(pointsUsed).toBeCloseTo(37.5);
  });

  it('does not repair when partial heal rounds to 0', () => {
    const ship = makeShip(5, 10, makeDesign('tiny', []));
    // full repair cost = 12.5, damageHP = 5
    // budget = 0.01, healRatio = 0.01/12.5 = 0.0008, healPoints = floor(0.004) = 0
    const { repaired, unrepaired } = applyShipRepairs([ship], 0.01, hullConfigs, componentConfigs);
    expect(repaired).toHaveLength(0);
    expect(unrepaired).toHaveLength(1);
  });
});
