/**
 * Unit tests for shipUpkeep — computeShipUpkeep and computeShipUpkeepFactor.
 */
import { describe, it, expect } from 'vitest';
import { computeShipUpkeep, computeShipUpkeepFactor, SHIP_UPKEEP_CONFIG } from '../shipUpkeep.js';
import type { Ship, ShipComponent, ShipHullSize, ShipDesign } from '../../types';

const HULLSIZES: ShipHullSize[] = [
  { id: 1, name: 'tiny', base_cost: 50, base_hp: 10, slots: 1 },
  { id: 2, name: 'small', base_cost: 100, base_hp: 20, slots: 2 },
];

const COMPONENTS: ShipComponent[] = [
  {
    id: 1,
    name: 'ftl_drive',
    effects: { ftl: true },
    production_cost: 50,
    slot_cost: 1,
    tech_name: null,
    min_hull_size: null,
  },
  {
    id: 2,
    name: 'weapon_laser',
    effects: { attack: 1 },
    production_cost: 40,
    slot_cost: 1,
    tech_name: null,
    min_hull_size: null,
  },
];

function makeDesign(overrides: Partial<ShipDesign> = {}): ShipDesign {
  return {
    id: 1,
    name: 'Scout',
    hull_size: 'tiny',
    components: ['ftl_drive'],
    owner_id: 1,
    ...overrides,
  };
}

function makeShip(
  overrides: Partial<Ship & { design?: ShipDesign }> = {}
): Ship & { design?: ShipDesign } {
  const design = makeDesign();
  return {
    id: 1,
    name: 'TestShip',
    owner_id: 1,
    design_id: 1,
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
    design,
    ...overrides,
  };
}

describe('computeShipUpkeep', () => {
  it('returns 0 when ship has no design', () => {
    const ship = makeShip({ design: undefined });
    const cost = computeShipUpkeep(ship, true, false, false, false, HULLSIZES, COMPONENTS);
    expect(cost).toBe(0);
  });

  it('computes base upkeep at own star', () => {
    // tiny hull cost = 50, ftl_drive = 50, total = 100
    // base = 0.05 * 100 = 5
    // own star multiplier = 0.5
    // expected = 5 * 0.5 = 2.5
    const ship = makeShip();
    const cost = computeShipUpkeep(ship, true, false, false, false, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(2.5);
  });

  it('computes base upkeep in transit', () => {
    // base = 5, transit multiplier = 1.5
    // expected = 7.5
    const ship = makeShip();
    const cost = computeShipUpkeep(ship, false, false, true, false, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(7.5);
  });

  it('computes upkeep at opponent star', () => {
    // base = 5, opponent multiplier = 2
    // expected = 10
    const ship = makeShip();
    const cost = computeShipUpkeep(ship, false, false, false, false, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(10);
  });

  it('computes upkeep at neutral star', () => {
    // base = 5, neutral multiplier = 1
    // expected = 5
    const ship = makeShip();
    const cost = computeShipUpkeep(ship, false, true, false, false, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(5);
  });

  it('applies blockading multiplier', () => {
    // base = 5, own = 0.5, blockading = 2x of that
    // expected = 5 * 0.5 * 2 = 5
    const ship = makeShip();
    const cost = computeShipUpkeep(ship, true, false, false, true, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(5);
  });

  it('applies blockading multiplier in transit', () => {
    // base = 5, transit = 1.5, blockading = 2x
    // expected = 15
    const ship = makeShip();
    const cost = computeShipUpkeep(ship, false, false, true, true, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(15);
  });

  it('uses design components for cost calculation', () => {
    // tiny hull + weapon_laser = 50 + 40 = 90
    // base = 0.05 * 90 = 4.5
    // own star multiplier = 0.5
    // expected = 4.5 * 0.5 = 2.25
    const ship = makeShip({ design: makeDesign({ components: ['weapon_laser'] }) });
    const cost = computeShipUpkeep(ship, true, false, false, false, HULLSIZES, COMPONENTS);
    expect(cost).toBeCloseTo(2.25);
  });
});

describe('computeShipUpkeepFactor', () => {
  it('returns own star factor', () => {
    const { factor, reason } = computeShipUpkeepFactor(true, false, false, false);
    expect(factor).toBe(SHIP_UPKEEP_CONFIG.MULTIPLIER_OWN);
    expect(reason).toBe('at home');
  });

  it('returns transit factor', () => {
    const { factor, reason } = computeShipUpkeepFactor(false, false, true, false);
    expect(factor).toBe(SHIP_UPKEEP_CONFIG.MULTIPLIER_TRANSIT);
    expect(reason).toBe('in transit');
  });

  it('returns opponent factor', () => {
    const { factor, reason } = computeShipUpkeepFactor(false, false, false, false);
    expect(factor).toBe(SHIP_UPKEEP_CONFIG.MULTIPLIER_OPPONENT);
    expect(reason).toBe('enemy space');
  });

  it('returns neutral star factor', () => {
    const { factor, reason } = computeShipUpkeepFactor(false, true, false, false);
    expect(factor).toBe(SHIP_UPKEEP_CONFIG.MULTIPLIER_NEUTRAL);
    expect(reason).toBe('neutral space');
  });

  it('applies blockading multiplier to reason', () => {
    const { factor, reason } = computeShipUpkeepFactor(true, false, false, true);
    expect(factor).toBe(
      SHIP_UPKEEP_CONFIG.MULTIPLIER_OWN * SHIP_UPKEEP_CONFIG.MULTIPLIER_BLOCKADING
    );
    expect(reason).toBe('at home + blockading');
  });

  it('applies blockading in enemy space', () => {
    const { factor, reason } = computeShipUpkeepFactor(false, false, false, true);
    expect(factor).toBe(
      SHIP_UPKEEP_CONFIG.MULTIPLIER_OPPONENT * SHIP_UPKEEP_CONFIG.MULTIPLIER_BLOCKADING
    );
    expect(reason).toBe('enemy space + blockading');
  });
});
