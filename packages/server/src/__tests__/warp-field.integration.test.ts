import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  PlayersRepo,
  StarsRepo,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  FleetsRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { loadConfigSnapshot } from '../services/configSnapshot.js';
import { advanceShipMovement } from '../services/nextTurn/shipMovement.js';
import { moveShip } from '../services/moveShip.js';
import { buildGameStateResponse } from '../services/gameState.js';
import type { SharedConfig } from '../services/nextTurn/types.js';
import type { TreatyType } from '@mooo/shared';
import type { RowDataPacket } from 'mysql2/promise';

let currentDb: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentDb;
  },
  async resetAutoIncrement(tableName: string) {
    await currentDb.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

async function loadSharedConfig(): Promise<SharedConfig> {
  const config = await loadConfigSnapshot();
  const stars = await StarsRepo.getAll();
  return {
    ...config,
    stars,
    starsById: new Map(stars.map((s) => [s.id, s])),
    allDesigns: [],
    allDesignsById: new Map(),
  };
}

async function setupDefendedTransit(options?: {
  disruptorTech?: boolean;
  defense?: number;
  treaty?: TreatyType;
  shipOwnerId?: number;
  deepWarpBubble?: boolean;
  flyby?: boolean;
  canRedirect?: boolean;
  transitProgress?: number;
}) {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);

  const [star1, star2, star3] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.2,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Alpha',
      x: 0.8,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Beta',
      x: 0.85,
      y: 0.5,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);

  await PlanetsRepo.insertMany([
    {
      star_id: star1.id,
      name: 'Earth',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      population: 2,
      industry: 20,
      troops: 0,
    },
    {
      star_id: star2.id,
      name: 'Alpha Prime',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 20,
      troops: 0,
    },
  ]);
  const [planet] = await PlanetsRepo.getByOwner(1);
  await PlanetsRepo.updateColumn(planet.id, 'defense', options?.defense ?? 1);

  await PlayersRepo.updateColumnForOwner(
    1,
    1,
    'warp_field_disruptor',
    options?.disruptorTech ? 1 : 0
  );
  await PlayersRepo.updateColumnForOwner(1, 1, 'ftl_speed', 0.2);
  await PlayersRepo.updateColumnForOwner(2, 2, 'ftl_speed', 0.2);
  await PlayersRepo.updateColumnForOwner(2, 2, 'deep_warp_bubble', options?.deepWarpBubble ? 1 : 0);
  await PlayersRepo.updateColumnForOwner(2, 2, 'can_redirect_ships', options?.canRedirect ? 1 : 0);
  await PlayersRepo.updateColumnForOwner(2, 2, 'max_ship_range', 2);

  if (options?.treaty) {
    await TreatiesRepo.createOrReplace(1, 2, options.treaty, 1, 1);
  }

  let originStar = star2;
  let destStar = star1;
  if (options?.flyby) {
    const [flybyOrigin, flybyDest] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Flyby Origin',
        x: 0.2,
        y: 0.0,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        type: 'yellow',
        name: 'Flyby Dest',
        x: 0.2,
        y: 0.8,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    originStar = flybyOrigin;
    destStar = flybyDest;
  }

  const shipOwnerId = options?.shipOwnerId ?? 2;
  const designs = await ShipDesignsRepo.getForPlayer(shipOwnerId);
  const design = designs.find((d) => d.components.includes('ftl_drive')) ?? designs[0];
  const ship = await ShipsRepo.insert({
    name: 'Runner',
    owner_id: shipOwnerId,
    design_id: design.id,
    location_type: 'transit',
    location_id: originStar.id,
    dest_star_id: destStar.id,
    transit_progress: options?.transitProgress ?? 0,
    origin_x: originStar.x,
    origin_y: originStar.y,
    hp: 20,
    max_hp: 20,
    is_retreating: false,
    fleet_id: null,
  });

  return { ship, star1, star2, star3 };
}

async function advanceTurns(turns: number): Promise<void> {
  for (let i = 0; i < turns; i++) {
    const players = await PlayersRepo.getAll();
    const sharedConfig = await loadSharedConfig();
    await advanceShipMovement(players, sharedConfig);
  }
}

describe('warp field disruptor movement', () => {
  beforeEach(() => {
    currentDb = createTestDb();
  });

  afterEach(() => {
    currentDb.close();
  });

  it('delays a dangerous ship by two turns at a defended star', async () => {
    const { ship } = await setupDefendedTransit({ disruptorTech: true });

    await advanceTurns(3);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('transit');

    await advanceTurns(2);
    const arrived = await ShipsRepo.getById(ship.id);
    expect(arrived?.location_type).toBe('star');
  });

  it('does not slow without the disruptor technology', async () => {
    const { ship } = await setupDefendedTransit({ disruptorTech: false });
    await advanceTurns(3);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('star');
  });

  it('does not slow when the planet has less than one defense', async () => {
    const { ship } = await setupDefendedTransit({ disruptorTech: true, defense: 0 });
    await advanceTurns(3);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('star');
  });

  it('does not slow the field owner own ships', async () => {
    const { ship } = await setupDefendedTransit({ disruptorTech: true, shipOwnerId: 1 });
    await advanceTurns(3);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('star');
  });

  it('still delays a deep warp bubble ship ending at a hostile disruptor star', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
    });
    await advanceTurns(3);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('transit');
    await advanceTurns(2);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('star');
  });

  it('lets a deep warp bubble ship pass through a hostile disruptor field', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      flyby: true,
    });
    await advanceTurns(4);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('star');
  });

  it('slows a ship without deep warp bubble on the same flyby path', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: false,
      flyby: true,
    });
    await advanceTurns(4);
    expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('transit');
  });

  it.each(['non_aggression', 'mutual_defense', 'alliance'] as const)(
    'does not slow ships protected by %s',
    async (treaty) => {
      const { ship } = await setupDefendedTransit({ disruptorTech: true, treaty });
      await advanceTurns(3);
      expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('star');
    }
  );

  it.each(['war', 'ceasefire', 'peace', 'trade'] as const)(
    'slows ships when the treaty is only %s',
    async (treaty) => {
      const { ship } = await setupDefendedTransit({ disruptorTech: true, treaty });
      await advanceTurns(3);
      expect((await ShipsRepo.getById(ship.id))?.location_type).toBe('transit');
    }
  );
});

describe('deep warp bubble redirect restriction', () => {
  beforeEach(() => {
    currentDb = createTestDb();
  });

  afterEach(() => {
    currentDb.close();
  });

  it('blocks redirecting a DWB ship inside a hostile destination disruptor field', async () => {
    const { ship, star3 } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      canRedirect: true,
      transitProgress: 0.98,
    });
    const result = await moveShip(2, ship.id, star3.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it('allows redirecting a DWB ship before entering the field', async () => {
    const { ship, star3 } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      canRedirect: true,
      transitProgress: 0.5,
    });
    const result = await moveShip(2, ship.id, star3.id);
    expect(result.ok).toBe(true);
    expect((await ShipsRepo.getById(ship.id))?.dest_star_id).toBe(star3.id);
  });

  it('allows redirecting a DWB ship protected by a non-aggression pact inside the field', async () => {
    const { ship, star3 } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      canRedirect: true,
      treaty: 'non_aggression',
      transitProgress: 0.98,
    });
    const result = await moveShip(2, ship.id, star3.id);
    expect(result.ok).toBe(true);
  });

  it('allows redirecting a non-DWB ship inside the field', async () => {
    const { ship, star3 } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: false,
      canRedirect: true,
      transitProgress: 0.98,
    });
    const result = await moveShip(2, ship.id, star3.id);
    expect(result.ok).toBe(true);
  });

  it('blocks a fleet redirect when any DWB fleet member is under field effect', async () => {
    const { ship, star3 } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      canRedirect: true,
      transitProgress: 0.5,
    });
    const fleet = await FleetsRepo.insert(2, 'Runner Fleet');
    await ShipsRepo.assignFleet([ship.id], fleet.id);
    const designs = await ShipDesignsRepo.getForPlayer(2);
    const design = designs.find((d) => d.components.includes('ftl_drive')) ?? designs[0];
    const follower = await ShipsRepo.insert({
      name: 'Follower',
      owner_id: 2,
      design_id: design.id,
      location_type: 'transit',
      location_id: ship.location_id,
      dest_star_id: ship.dest_star_id,
      transit_progress: 0.98,
      origin_x: ship.origin_x,
      origin_y: ship.origin_y,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: fleet.id,
    });
    expect(follower.fleet_id).toBe(fleet.id);
    const result = await moveShip(2, ship.id, star3.id);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });
});

describe('warp status in game state', () => {
  beforeEach(() => {
    currentDb = createTestDb();
  });

  afterEach(() => {
    currentDb.close();
  });

  it('marks own ships as disrupted and redirect blocked when DWB is under field effect', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      canRedirect: true,
      transitProgress: 0.98,
    });
    const state = await buildGameStateResponse(2);
    const own = state.ships.own.find((s) => s.id === ship.id);
    expect(own?.warp_disrupted).toBe(true);
    expect(own?.deep_warp_bubble_active).toBe(false);
    expect(own?.warp_redirect_blocked).toBe(true);
  });

  it('marks a DWB ship passing through a field as bubble active', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: true,
      flyby: true,
      transitProgress: 0.625,
    });
    const state = await buildGameStateResponse(2);
    const own = state.ships.own.find((s) => s.id === ship.id);
    expect(own?.warp_disrupted).toBe(false);
    expect(own?.deep_warp_bubble_active).toBe(true);
    expect(own?.warp_redirect_blocked).toBe(false);
  });

  it('includes disrupted flags on detected enemy ships', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: false,
      transitProgress: 0.98,
    });
    const state = await buildGameStateResponse(1);
    const detected = state.ships.detected.find((s) => s.id === ship.id);
    expect(detected?.warp_disrupted).toBe(true);
    expect(detected?.deep_warp_bubble_active).toBe(false);
  });

  it('copies warp flags onto spotted enemy ships', async () => {
    const { ship } = await setupDefendedTransit({
      disruptorTech: true,
      deepWarpBubble: false,
      transitProgress: 0.975,
    });
    await PlayersRepo.updateColumnForOwner(1, 1, 'detection_range', 0.01);
    const state = await buildGameStateResponse(1);
    const spotted = state.ships.spotted.find((s) => s.id === ship.id);
    expect(spotted?.warp_disrupted).toBe(true);
  });
});

describe('sensor tech balance', () => {
  beforeEach(() => {
    currentDb = createTestDb();
  });

  afterEach(() => {
    currentDb.close();
  });

  it('tracks planet detection every level 1-8 and stops once galaxy-wide', async () => {
    const [rows] = await currentDb.execute<RowDataPacket[]>(
      "SELECT level, target_value FROM tech WHERE category = 'defense' AND target_column = 'detection_range' ORDER BY level"
    );
    const levels = rows.map((r) => Number(r.level));
    const values = rows.map((r) => Number(r.target_value));
    expect(levels).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(values).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.6]);
  });

  it('tracks ship detection every level 1-9 and stops once galaxy-wide', async () => {
    const [rows] = await currentDb.execute<RowDataPacket[]>(
      "SELECT level, target_value FROM tech WHERE category = 'defense' AND target_column = 'ship_detection_range' ORDER BY level"
    );
    const levels = rows.map((r) => Number(r.level));
    const values = rows.map((r) => Number(r.target_value));
    expect(levels).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(values).toEqual([0.02, 0.04, 0.06, 0.1, 0.17, 0.25, 0.4, 0.8, 1.6]);
  });

  it('includes the Warp Field Disruptor at defense level 7', async () => {
    const [rows] = await currentDb.execute<RowDataPacket[]>(
      "SELECT level, target_column, target_value FROM tech WHERE name = 'Warp Field Disruptor'"
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].level)).toBe(7);
    expect(rows[0].target_column).toBe('warp_field_disruptor');
    expect(String(rows[0].target_value)).toBe('1');
  });

  it('includes Deep Warp Bubble at propulsion level 8', async () => {
    const [rows] = await currentDb.execute<RowDataPacket[]>(
      "SELECT category, level, target_column, target_value FROM tech WHERE name = 'Deep Warp Bubble'"
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].category).toBe('propulsion');
    expect(Number(rows[0].level)).toBe(8);
    expect(rows[0].target_column).toBe('deep_warp_bubble');
    expect(String(rows[0].target_value)).toBe('1');
  });
});
