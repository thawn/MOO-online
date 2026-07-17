/**
 * Unit tests for ship visibility computation.
 */

import { describe, it, expect } from 'vitest';
import { computeVisibleShips, canDetectStar } from '../visibility.js';
import type { Ship } from '../../types/ship.js';
import type { Star } from '../../types/star.js';
import type { Planet } from '../../types/planet.js';

function makeStar(id: number, x: number, y: number): Star {
  return {
    id,
    name: `Star${id}`,
    type: 'yellow',
    x,
    y,
    system_focus: null,
    deployment_target_star_id: null,
    defend_only_owners: '',
  };
}

function makeShip(id: number, owner: number, starId: number): Ship {
  return {
    id,
    owner_id: owner,
    design_id: 1,
    name: `Ship${id}`,
    location_type: 'star',
    location_id: starId,
    star_id: starId,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp: 10,
    max_hp: 10,
    is_blockading: false,
    is_retreating: false,
    is_stand_down: false,
    dispatched_this_turn: 0,
    fleet_id: null,
  };
}

function makePlanet(id: number, starId: number, ownerId: number): Planet {
  return {
    id,
    star_id: starId,
    name: 'TestPlanet',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: ownerId,
    industry: 20,
    population: 2,
    defense: 0,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 0,
    defenseResources: 0,
    industryResources: 50,
    ecoResources: 50,
    researchResources: 0,
    terraform_progress: 0,
    terraform_count: 0,
    troops: 0,
  };
}

const DETECTION_RANGE = 0.05;
const SHIP_DETECTION_RANGE = 0.01;

describe('computeVisibleShips', () => {
  it('own ships are always visible', () => {
    const stars = [makeStar(1, 0.5, 0.5)];
    const ownShip = makeShip(1, 1, 1);
    const result = computeVisibleShips(
      1,
      [ownShip],
      [],
      [],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.own).toHaveLength(1);
    expect(result.detected).toHaveLength(0);
    expect(result.spotted).toHaveLength(0);
  });

  it('enemy ship within planet detection range is detected', () => {
    const stars = [
      makeStar(1, 0.5, 0.5), // player 1's star
      makeStar(2, 0.52, 0.5), // enemy star, 0.02 away (within 0.05)
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const enemyShip = makeShip(2, 2, 2); // at star 2, 0.02 away
    const result = computeVisibleShips(
      1,
      [enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
    expect(result.spotted).toHaveLength(0);
  });

  it('enemy ship within 2× planet detection range is spotted', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.58, 0.5), // 0.08 away: beyond 0.05 but within 0.10
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const enemyShip = makeShip(2, 2, 2);
    const result = computeVisibleShips(
      1,
      [enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(0);
    expect(result.spotted).toHaveLength(1);
    expect(result.spotted[0].id).toBe(2);
    expect(result.spotted[0]).not.toHaveProperty('hp');
  });

  it('spotted transit ship has dest coords but not star id', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.65, 0.5), // 0.15 away from star 1
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const transitShip: Ship = {
      id: 99,
      owner_id: 2,
      design_id: 1,
      name: 'Enemy',
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      star_id: null,
      transit_progress: 0.5,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      is_stand_down: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    };
    // Interpolated at (0.575, 0.5), 0.075 from star 1 → past 0.05, within 0.10 spotted
    const result = computeVisibleShips(
      1,
      [transitShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.spotted).toHaveLength(1);
    const spotted = result.spotted[0];
    expect(spotted.transit_dest_x).toBe(0.65);
    expect(spotted.transit_dest_y).toBe(0.5);
    expect(spotted.transit_progress).toBe(0.5);
    expect(spotted).not.toHaveProperty('hp');
  });

  it('spotted stationary ship has null transit fields', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.58, 0.5)];
    const ownPlanet = makePlanet(1, 1, 1);
    const enemyShip = makeShip(2, 2, 2);
    const result = computeVisibleShips(
      1,
      [enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.spotted).toHaveLength(1);
    expect(result.spotted[0].transit_dest_x).toBeNull();
    expect(result.spotted[0].transit_dest_y).toBeNull();
    expect(result.spotted[0].transit_progress).toBe(0);
  });

  it('spotted ship hull_size and design_name fall back when design is missing', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.58, 0.5)];
    const ownPlanet = makePlanet(1, 1, 1);
    const enemyShip = { ...makeShip(2, 2, 2), design: undefined };
    const result = computeVisibleShips(
      1,
      [enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.spotted[0].hull_size).toBe('unknown');
    expect(result.spotted[0].design_name).toBe('Unknown');
  });

  it('detected ship retains full Ship shape with hp', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.52, 0.5)];
    const ownPlanet = makePlanet(1, 1, 1);
    const enemyShip = makeShip(2, 2, 2);
    const result = computeVisibleShips(
      1,
      [enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
    expect(result.detected[0]).toHaveProperty('hp', 10);
    expect(result.detected[0]).toHaveProperty('max_hp', 10);
    expect(result.detected[0]).toHaveProperty('design_id', 1);
  });

  it('enemy satisfying both detection criteria appears only once in detected', () => {
    const stars = [makeStar(1, 0.5, 0.5)];
    const ownPlanet = makePlanet(1, 1, 1);
    const ownShip = makeShip(1, 1, 1);
    const enemyShip = makeShip(2, 2, 1); // same star: both planet + ship detection
    const result = computeVisibleShips(
      1,
      [ownShip, enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
  });

  it('enemy ship beyond 2× detection range is invisible', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.9, 0.5), // 0.4 away: well beyond 2× = 0.10
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const enemyShip = makeShip(2, 2, 2);
    const result = computeVisibleShips(
      1,
      [enemyShip],
      [ownPlanet],
      [ownPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(0);
    expect(result.spotted).toHaveLength(0);
  });

  it('enemy ship within own ship detection range is detected', () => {
    const stars = [
      makeStar(1, 0.5, 0.5), // player 1 star
      makeStar(2, 0.505, 0.5), // 0.005 away from star 1 (within ship_detection = 0.01)
    ];
    const ownShip = makeShip(1, 1, 1); // own ship at star 1
    const enemyShip = makeShip(2, 2, 2); // enemy at star 2
    // No owned planets
    const result = computeVisibleShips(
      1,
      [ownShip, enemyShip],
      [],
      [],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
  });

  it('enemy ships at same star as own ships are detected', () => {
    const stars = [makeStar(1, 0.5, 0.5)];
    const ownShip = makeShip(1, 1, 1);
    const enemyShip = makeShip(2, 2, 1); // same star — distance 0
    const result = computeVisibleShips(
      1,
      [ownShip, enemyShip],
      [],
      [],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
  });

  it('maps planet-located ships to their parent star for visibility', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.505, 0.5)];
    const ownPlanet = makePlanet(10, 1, 1);
    const enemyPlanet = makePlanet(20, 2, 2);
    const ownShipAtPlanet: Ship = {
      ...makeShip(1, 1, 1),
      location_type: 'planet',
      location_id: ownPlanet.id,
    };
    const enemyShipAtPlanet: Ship = {
      ...makeShip(2, 2, 2),
      location_type: 'planet',
      location_id: enemyPlanet.id,
    };
    const result = computeVisibleShips(
      1,
      [ownShipAtPlanet, enemyShipAtPlanet],
      [ownPlanet],
      [ownPlanet, enemyPlanet],
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
    expect(result.detected[0].id).toBe(enemyShipAtPlanet.id);
  });

  it('interpolates transit ship position for visibility', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.58, 0.5), // 0.08 away from star 1
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    // Enemy ship in transit from star 1 to star 2 at 25% progress
    // Interpolated position = (0.52, 0.5) — 0.02 from star 1, within detection range
    const transitShip: Ship = {
      id: 99,
      owner_id: 2,
      design_id: 1,
      name: 'TransitShip',
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      star_id: null,
      transit_progress: 0.25,
      hp: 10,
      max_hp: 10,
      is_blockading: false,
      is_retreating: false,
      is_stand_down: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    };
    const allPlanets: Planet[] = [ownPlanet];
    const result = computeVisibleShips(
      1,
      [transitShip],
      [ownPlanet],
      allPlanets,
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(1);
    expect(result.detected[0].id).toBe(99);
  });

  it('transit ship beyond detection is spotted within 2x range', () => {
    const stars = [makeStar(1, 0.5, 0.5), makeStar(2, 0.7, 0.5)];
    const ownPlanet = makePlanet(1, 1, 1);
    const transitShip: Ship = {
      id: 99,
      owner_id: 2,
      design_id: 1,
      name: 'TransitShip',
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      star_id: null,
      transit_progress: 0.5,
      hp: 10,
      max_hp: 10,
      is_blockading: false,
      is_retreating: false,
      is_stand_down: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    };
    // interpolated position (0.6, 0.5) is 0.1 from star 1 — beyond 0.05 but within 0.10
    const allPlanets: Planet[] = [ownPlanet];
    const result = computeVisibleShips(
      1,
      [transitShip],
      [ownPlanet],
      allPlanets,
      stars,
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result.detected).toHaveLength(0);
    expect(result.spotted).toHaveLength(1);
  });
});

describe('canDetectStar', () => {
  it('returns detected when star is within planet detection range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.52, 0.5), // 0.02 away
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const result = canDetectStar(
      1,
      stars[1],
      [ownPlanet],
      [],
      stars,
      [ownPlanet],
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result).toBe('detected');
  });

  it('returns spotted when star is within 2x planet detection range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.58, 0.5), // 0.08 away — within 2x but not 1x
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const result = canDetectStar(
      1,
      stars[1],
      [ownPlanet],
      [],
      stars,
      [ownPlanet],
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result).toBe('spotted');
  });

  it('returns none when star is beyond 2x detection range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.9, 0.5), // 0.4 away
    ];
    const ownPlanet = makePlanet(1, 1, 1);
    const result = canDetectStar(
      1,
      stars[1],
      [ownPlanet],
      [],
      stars,
      [ownPlanet],
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result).toBe('none');
  });

  it('returns detected when star is within ship detection range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.505, 0.5), // 0.005 away
    ];
    const ownShip = makeShip(1, 1, 1);
    const result = canDetectStar(
      1,
      stars[1],
      [],
      [ownShip],
      stars,
      [],
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result).toBe('detected');
  });

  it('returns spotted when star is within 2x ship detection range', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.515, 0.5), // 0.015 away — within 2x but not 1x ship detection
    ];
    const ownShip = makeShip(1, 1, 1);
    const result = canDetectStar(
      1,
      stars[1],
      [],
      [ownShip],
      stars,
      [],
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result).toBe('spotted');
  });

  it('returns detected over spotted when both criteria match', () => {
    const stars = [
      makeStar(1, 0.5, 0.5),
      makeStar(2, 0.06, 0.5), // 0.06 away: beyond planet detect (0.05) but within ship 2x (0.02 * 2 = 0.04)... no
      // Let's use: star at 0.501 — within both planet detect AND ship 2x
    ];
    stars[1] = makeStar(2, 0.501, 0.5);
    const ownPlanet = makePlanet(1, 1, 1);
    const ownShip = makeShip(1, 1, 1);
    const result = canDetectStar(
      1,
      stars[1],
      [ownPlanet],
      [ownShip],
      stars,
      [ownPlanet],
      DETECTION_RANGE,
      SHIP_DETECTION_RANGE
    );
    expect(result).toBe('detected');
  });
});
