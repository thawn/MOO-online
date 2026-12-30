import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  PlayersRepo,
  StarsRepo,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { loadConfigSnapshot } from '../services/configSnapshot.js';
import { advanceShipMovement } from '../services/nextTurn/shipMovement.js';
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
}) {
  await PlayersRepo.createPlayers(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);

  const [star1, star2] = await StarsRepo.insertMany([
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
  ]);
  const [planet] = await PlanetsRepo.getByOwner(1);
  await PlanetsRepo.updateColumn(planet.id, 'defense', options?.defense ?? 1);

  await PlayersRepo.updateColumnForOwner(
    1,
    1,
    'warp_field_disruptor',
    options?.disruptorTech ? 1 : 0
  );
  await PlayersRepo.updateColumnForOwner(2, 2, 'ftl_speed', 0.2);
  await PlayersRepo.updateColumnForOwner(1, 1, 'ftl_speed', 0.2);

  if (options?.treaty) {
    await TreatiesRepo.createOrReplace(1, 2, options.treaty, 1, 1);
  }

  const shipOwnerId = options?.shipOwnerId ?? 2;
  const designs = await ShipDesignsRepo.getForPlayer(shipOwnerId);
  const ship = await ShipsRepo.insert({
    name: 'Runner',
    owner_id: shipOwnerId,
    design_id: designs[0].id,
    location_type: 'transit',
    location_id: star2.id,
    dest_star_id: star1.id,
    transit_progress: 0,
    origin_x: star2.x,
    origin_y: star2.y,
    hp: 20,
    max_hp: 20,
    is_retreating: false,
    fleet_id: null,
  });

  return { ship, star1, star2 };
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
});
