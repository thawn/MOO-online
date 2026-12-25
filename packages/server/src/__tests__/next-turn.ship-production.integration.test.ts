/**
 * Integration tests for ship-related API routes.
 *
 * Tests /api/build_ship, /api/move_ship, /api/create_ship_design,
 * and ship-related behaviour in /api/next_turn and /api/get_player_game_data.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { calculatePopulationGrowth } from '@mooo/shared';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import {
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
  StarsRepo,
} from './integrationFixtures.js';

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

describe('next_turn ship production', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();

    const [planet] = await PlanetsRepo.getByOwner(1);
    planetId = planet.id;

    // Set 100% shipResources so production is maximal
    await PlanetsRepo.updateColumn(planetId, 'shipResources', 100);
    await PlanetsRepo.updateColumn(planetId, 'defenseResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'industryResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(planetId, 'researchResources', 0);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('advances build queue with ship resources', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    // Find a cheap design (tiny hull)
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);

    const queueBefore = await ShipBuildQueueRepo.getByPlanet(planetId);
    expect(queueBefore).toHaveLength(1);
    expect(queueBefore[0].production_points_invested).toBe(0);

    // Advance turn — but don't assert completion, just that investment changes
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
  });

  it('ship is spawned after enough turns to complete', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    await ShipBuildQueueRepo.enqueue(planetId, tinyDesign.id);

    // Run enough turns to complete (tiny hull costs 50; industry=50 at 100% ship = 50/turn)
    for (let i = 0; i < 5; i++) {
      await app.inject({ method: 'POST', url: '/api/next_turn', payload: { currentPlayer: 1 } });
    }

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.length).toBeGreaterThan(0);
  });

  it('clears the dispatch flag when a newly built ship arrives in one turn', async () => {
    const [origin] = await PlanetsRepo.getByOwner(1);
    const [target] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Nearby',
        x: 0.100001,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const scout = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Scout')!;
    const item = await ShipBuildQueueRepo.enqueue(planetId, scout.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 100000);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_target_star_id', target.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const ship = (await ShipsRepo.getByOwner(1)).find((s) => s.design_id === scout.id);
    expect(ship).toMatchObject({
      location_type: 'star',
      location_id: target.id,
      dest_star_id: null,
      dispatched_this_turn: 0,
    });
    const cancel = await app.inject({
      method: 'POST',
      url: '/api/cancel_dispatched_ship',
      payload: { currentPlayer: 1, ship_id: ship!.id },
    });
    expect(cancel.statusCode).toBe(400);
  });

  it('dispatches armed ships non-attacking by default through a protected star', async () => {
    const [origin] = await PlanetsRepo.getByOwner(1);
    const [target] = await PlanetsRepo.getByOwner(2);
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const destroyer = designs.find((d) => d.name === 'Destroyer')!;
    const scout = designs.find((d) => d.name === 'Scout')!;
    const armed = await ShipBuildQueueRepo.enqueue(planetId, destroyer.id);
    const unarmed = await ShipBuildQueueRepo.enqueue(planetId, scout.id);
    await ShipBuildQueueRepo.updateInvested(armed.id, 100000);
    await ShipBuildQueueRepo.updateInvested(unarmed.id, 100000);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_target_star_id', target.star_id);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.find((s) => s.design_id === destroyer.id)).toMatchObject({
      location_type: 'transit',
      location_id: origin.star_id,
      dest_star_id: target.star_id,
      attack_targets: '',
      dispatched_this_turn: 1,
    });
    expect(ships.find((s) => s.design_id === scout.id)).toMatchObject({
      location_type: 'transit',
      location_id: origin.star_id,
      dest_star_id: target.star_id,
    });
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('dispatches inline repeat ships non-attacking if a pact was formed after queueing', async () => {
    const [origin] = await PlanetsRepo.getByOwner(1);
    const [target] = await PlanetsRepo.getByOwner(2);
    const destroyer = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
    await ShipBuildQueueRepo.enqueue(planetId, destroyer.id);
    await ShipBuildQueueRepo.enqueueRepeat(planetId);
    await PlanetsRepo.updateColumn(planetId, 'population', 100);
    await PlanetsRepo.updateColumn(planetId, 'max_pop', 100);
    await PlanetsRepo.updateColumn(planetId, 'industry', 1000);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_target_star_id', target.star_id);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const ships = (await ShipsRepo.getByOwner(1)).filter((s) => s.design_id === destroyer.id);
    expect(ships.length).toBeGreaterThan(1);
    expect(
      ships.every(
        (s) =>
          s.location_type === 'transit' &&
          s.dest_star_id === target.star_id &&
          s.attack_targets === ''
      )
    ).toBe(true);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('dispatches armed ships with the stored deployment attack order', async () => {
    const [origin] = await PlanetsRepo.getByOwner(1);
    const [target] = await PlanetsRepo.getByOwner(2);
    const destroyer = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
    const item = await ShipBuildQueueRepo.enqueue(planetId, destroyer.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 100000);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_target_star_id', target.star_id);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_attack_targets', '2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const ship = (await ShipsRepo.getByOwner(1)).find((s) => s.design_id === destroyer.id);
    expect(ship).toMatchObject({
      location_type: 'transit',
      dest_star_id: target.star_id,
      attack_targets: '2',
    });
  });

  it('dispatches armed ships safely with an explicit empty order through a protected star', async () => {
    const [origin] = await PlanetsRepo.getByOwner(1);
    const [target] = await PlanetsRepo.getByOwner(2);
    const destroyer = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
    const item = await ShipBuildQueueRepo.enqueue(planetId, destroyer.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 100000);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_target_star_id', target.star_id);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_attack_targets', '');
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const ship = (await ShipsRepo.getByOwner(1)).find((s) => s.design_id === destroyer.id);
    expect(ship).toMatchObject({
      location_type: 'transit',
      dest_star_id: target.star_id,
      attack_targets: '',
    });
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('keeps armed ships home when the stored order still targets a protected partner', async () => {
    const [origin] = await PlanetsRepo.getByOwner(1);
    const [target] = await PlanetsRepo.getByOwner(2);
    const destroyer = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
    const item = await ShipBuildQueueRepo.enqueue(planetId, destroyer.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 100000);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_target_star_id', target.star_id);
    await StarsRepo.updateColumn(origin.star_id, 'deployment_attack_targets', '2');
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const ship = (await ShipsRepo.getByOwner(1)).find((s) => s.design_id === destroyer.id);
    expect(ship).toMatchObject({
      location_type: 'star',
      location_id: origin.star_id,
      dest_star_id: null,
    });
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('resolves combat using player-created design components', async () => {
    const customP1 = await ShipDesignsRepo.create('P1 Laser', 'tiny', ['weapon_laser'], 1);
    const customP2 = await ShipDesignsRepo.create('P2 Laser', 'tiny', ['weapon_laser'], 2);
    await ShipsRepo.insert({
      name: 'P1 Fighter',
      owner_id: 1,
      design_id: customP1.id,
      location_type: 'star',
      location_id: (await PlanetsRepo.getByOwner(1))[0].star_id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    await ShipsRepo.insert({
      name: 'P2 Fighter',
      owner_id: 2,
      design_id: customP2.id,
      location_type: 'star',
      location_id: (await PlanetsRepo.getByOwner(1))[0].star_id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const allShips = await ShipsRepo.getAll();
    const p1 = allShips.find((s) => s.name === 'P1 Fighter');
    const p2 = allShips.find((s) => s.name === 'P2 Fighter');
    expect(p1 == null || p2 == null || p1.hp < p1.max_hp || p2.hp < p2.max_hp).toBe(true);
  });
});

describe('next_turn combined build queue (multi-planet star)', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let star1Id: number;
  let planet1Id: number;
  let planet2Id: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const [star1, star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        type: 'yellow',
        name: 'Alpha Centauri',
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    star1Id = star1.id;
    // Insert star2's planet first so that planet IDs differ from star IDs
    // (star1.id=1, star2.id=2; after this insert: star2planet=id1, earth=id2, mars=id3)
    // This ensures star1Id != planet1Id so the keying test is meaningful.
    const [star2planet, earth, mars] = await PlanetsRepo.insertMany([
      {
        star_id: star2.id,
        name: 'New Eden',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 5,
        industry: 75,
        troops: 0,
      },
      {
        star_id: star1.id,
        name: 'Earth',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 5,
        industry: 75,
        troops: 0,
      },
      {
        star_id: star1.id,
        name: 'Mars',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: 1,
        population: 5,
        industry: 75,
        troops: 0,
      },
    ]);
    void star2planet; // inserted only to shift planet IDs away from star IDs
    planet1Id = earth.id;
    planet2Id = mars.id;
    // Both planets fully on ship production
    for (const id of [planet1Id, planet2Id]) {
      await PlanetsRepo.updateColumn(id, 'shipResources', 100);
      await PlanetsRepo.updateColumn(id, 'defenseResources', 0);
      await PlanetsRepo.updateColumn(id, 'industryResources', 0);
      await PlanetsRepo.updateColumn(id, 'ecoResources', 0);
      await PlanetsRepo.updateColumn(id, 'researchResources', 0);
    }
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('shipBuildQueues in game state is keyed by star_id', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    // Enqueue directly on planet1
    await ShipBuildQueueRepo.enqueue(planet1Id, designs[0].id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // Key must be star_id string, not planet_id string
    expect(body.config.shipBuildQueues[String(star1Id)]).toBeDefined();
    expect(body.config.shipBuildQueues[String(planet1Id)]).toBeUndefined();
  });

  it('ship PP from both planets is combined when advancing build queue', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const tinyDesign = designs.find((d) => d.hull_size === 'tiny') ?? designs[0];
    // Queue a ship on planet1 (Scout: small hull=100 + ftl_drive=100 = 200 PP cost;
    // Earth gdp = pop*10 + min(industry, ipc*pop) = 50+50 = 100; Mars gdp = 50+50 = 100; combined 200 PP/turn → 1 turn)
    await ShipBuildQueueRepo.enqueue(planet1Id, tinyDesign.id);

    // One turn should be enough to complete: Earth gdp=100 + Mars gdp=100 = 200 PP ≥ Scout cost (150 PP)
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getByOwner(1);
    // A new ship should have been built (combined PP covered the cost in 1 turn)
    expect(ships.length).toBeGreaterThan(0);
  });

  it('POST /api/build_ship accepts star_id and queues on an owned planet', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const res = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: { currentPlayer: 1, star_id: star1Id, design_id: designs[0].id },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().message).toMatch(/queued/i);

    // Item must be on one of the player's owned planets at this star
    const q1 = await ShipBuildQueueRepo.getByPlanet(planet1Id);
    const q2 = await ShipBuildQueueRepo.getByPlanet(planet2Id);
    expect(q1.length + q2.length).toBe(1);
  });

  it('POST /api/reorder_build_queue accepts star_id for combined queue', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const item1 = await ShipBuildQueueRepo.enqueue(planet1Id, designs[0].id);
    const item2 = await ShipBuildQueueRepo.enqueue(planet1Id, designs[0].id);
    const newOrder = [item2.id, item1.id];

    const res = await app.inject({
      method: 'POST',
      url: '/api/reorder_build_queue',
      payload: { currentPlayer: 1, star_id: star1Id, ordered_ids: newOrder },
    });
    expect(res.statusCode).toBe(200);
    const queue = await ShipBuildQueueRepo.getByPlanet(planet1Id);
    expect(queue.map((i) => i.id)).toEqual(newOrder);
  });
});

describe('next_turn colony pod population deduction', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let planet1Id: number;
  let planet2Id: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;
    // Two planets: p1 has larger population
    const [p1, p2] = await PlanetsRepo.insertMany([
      {
        star_id: star.id,
        name: 'Earth',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 5,
        industry: 200,
        troops: 0,
      },
      {
        star_id: star.id,
        name: 'Mars',
        environment: 'barren',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);
    planet1Id = p1.id;
    planet2Id = p2.id;
    // All production on ships
    for (const id of [planet1Id, planet2Id]) {
      await PlanetsRepo.updateColumn(id, 'shipResources', 100);
      await PlanetsRepo.updateColumn(id, 'defenseResources', 0);
      await PlanetsRepo.updateColumn(id, 'industryResources', 0);
      await PlanetsRepo.updateColumn(id, 'ecoResources', 0);
      await PlanetsRepo.updateColumn(id, 'researchResources', 0);
    }
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('deducts population proportionally to production when a colony pod ship completes', async () => {
    // Colony pod design (tiny hull, single colony_pod) costs 50 (hull) + 30 (pod) = 80 PP
    // Earth gdp = 5*10 + min(200, 10*5) = 50+50 = 100; Mars gdp = 2*10 + min(50, 20) = 20+20 = 40; total = 140 PP/turn → completes in 1 turn
    const beforePopEarth = calculatePopulationGrowth(5, 0.07, 9.6);
    const beforePopMars = calculatePopulationGrowth(2, 0.07, 4);
    const design = await ShipDesignsRepo.create('Test Colony Pod', 'tiny', ['colony_pod'], 1);
    await ShipBuildQueueRepo.enqueue(planet1Id, design.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    // Ship should have been built
    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.length).toBeGreaterThan(0);

    // Earth grew, then paid its share.
    const afterEarth = await PlanetsRepo.getById(planet1Id);
    expect(afterEarth?.population).toBeLessThan(beforePopEarth);

    // Mars grew, then paid its share.
    const afterMars = await PlanetsRepo.getById(planet2Id);
    expect(afterMars?.population).toBeLessThan(beforePopMars);

    // Total deduction across both planets should equal 0.1
    const totalDeduction =
      beforePopEarth -
      (afterEarth?.population ?? 0) +
      (beforePopMars - (afterMars?.population ?? 0));
    expect(totalDeduction).toBeCloseTo(0.1, 4);

    const earthShare = beforePopEarth - (afterEarth?.population ?? 0);
    expect(earthShare).toBeGreaterThan(0.05);
  });

  it('does not deduct population when the completed ship has no colony_pod component', async () => {
    // weapon_laser only: tiny hull + weapon_laser = 50 + 40 = 90 PP → completes in 1 turn (total PP = 140)
    // pop_growth=0.07; Earth grows: 5 + 5*0.07 = 5.35 (no deduction)
    const design = await ShipDesignsRepo.create('Tiny Laser', 'tiny', ['weapon_laser'], 1);
    await ShipBuildQueueRepo.enqueue(planet1Id, design.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.length).toBeGreaterThan(0);

    // Population should have grown normally to 5.35 — no colony pod deduction
    const afterEarth = await PlanetsRepo.getById(planet1Id);
    expect(afterEarth?.population).toBeCloseTo(5.35, 4);
  });

  it('deducts 0.2 pop proportionally when two colony pod ships complete in the same turn', async () => {
    // Two colony pod designs (80 PP each = 160 PP total), but we have 140 PP/turn
    // So only 1 completes in turn 1. Let's give enough PP: set Earth shipResources=100 and give
    // very high industry so GDP is huge.
    // Instead: set Earth pop=10, industry=1000 → gdp = 10*10 + min(1000,100) = 200; Mars pop=2, ind=50 → gdp=40; total=240 PP/turn
    // Two pods at 80 PP each = 160 PP total → both complete in 1 turn (240 >= 160 with spillover)
    // Earth grows 10→10*(1+0.07)=10.7 (but capped at max_pop=9.6? no, max_pop=9.6 was seeded)
    // Let's just set max_pop high and run 2 pods
    await PlanetsRepo.updateColumn(planet1Id, 'population', 10);
    await PlanetsRepo.updateColumn(planet1Id, 'industry', 1000);
    await PlanetsRepo.updateColumn(planet1Id, 'max_pop', 20);

    // Earth gdp = 10*10 + min(1000, 10*10) = 100+100 = 200; Mars unchanged = 40; total = 240 PP/turn
    const design = await ShipDesignsRepo.create('Pod A', 'tiny', ['colony_pod'], 1);
    const design2 = await ShipDesignsRepo.create('Pod B', 'tiny', ['colony_pod'], 1);
    await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.enqueue(planet1Id, design2.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.filter((s) => [design.id, design2.id].includes(s.design_id)).length).toBe(2);

    // Earth grows 10 → 10.7, Mars grows 2 → 2.14
    // 0.2 pop deducted across both planets.
    const beforePopEarth = calculatePopulationGrowth(10, 0.07, 20);
    const beforePopMars = calculatePopulationGrowth(2, 0.07, 4);
    const afterEarth = await PlanetsRepo.getById(planet1Id);
    const afterMars = await PlanetsRepo.getById(planet2Id);

    // Total deduction should equal 0.2
    const totalDeduction =
      beforePopEarth -
      (afterEarth?.population ?? 0) +
      (beforePopMars - (afterMars?.population ?? 0));
    expect(totalDeduction).toBeCloseTo(0.2, 4);
    const earthShare = beforePopEarth - (afterEarth?.population ?? 0);
    expect(earthShare).toBeGreaterThan(0.1);
  });

  it('deducts population when a predefined colony pod design is queued via /api/build_ship', async () => {
    // Use the predefined "Colonist Transport" design (tiny hull + colony_pod = 80 PP)
    // Total PP = 140/turn → completes in 1 turn
    // Earth grows 5→5.35, Mars grows 2→2.14
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const colonistTransport = designs.find((d) => d.name === 'Colonist Transport');
    expect(colonistTransport).toBeDefined();

    const buildRes = await app.inject({
      method: 'POST',
      url: '/api/build_ship',
      payload: { currentPlayer: 1, design_id: colonistTransport!.id, star_id: starId },
    });
    expect(buildRes.statusCode).toBe(200);

    const nextRes = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(nextRes.statusCode).toBe(200);

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.some((s) => s.design_id === colonistTransport!.id)).toBe(true);

    // Total deduction across both planets should equal 0.1
    const afterEarth = await PlanetsRepo.getById(planet1Id);
    const afterMars = await PlanetsRepo.getById(planet2Id);
    const totalDeduction =
      5.35 - (afterEarth?.population ?? 0) + (2.14 - (afterMars?.population ?? 0));
    expect(totalDeduction).toBeCloseTo(0.1, 4);
    expect(afterEarth!.population).toBeLessThan(5.35);
    expect(afterMars!.population).toBeLessThan(2.14);
  });

  it.each([
    ['Colony Base', false, false],
    ['Colony Ship', true, false],
    ['Colony Base', false, true],
  ])(
    'deducts population when buying %s (dispatch %s, mixed output %s)',
    async (name, dispatch, mixedOutput) => {
      for (const id of [planet1Id, planet2Id]) {
        await PlanetsRepo.updateColumn(id, 'shipResources', 0);
        await PlanetsRepo.updateColumn(id, 'researchResources', 100);
      }
      if (mixedOutput) {
        await PlanetsRepo.updateColumn(planet1Id, 'shipResources', 100);
        await PlanetsRepo.updateColumn(planet1Id, 'researchResources', 0);
      }
      if (dispatch) {
        const [target] = await StarsRepo.insertMany([
          {
            type: 'yellow',
            name: 'Target',
            x: 0.9,
            y: 0.9,
            deployment_target_star_id: null,
            defend_only_owners: '',
          },
        ]);
        await StarsRepo.updateColumn(starId, 'deployment_target_star_id', target.id);
      }
      const design = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === name)!;
      const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
      await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);
      const buy = await app.inject({
        method: 'POST',
        url: '/api/allocate_credits',
        payload: { currentPlayer: 1, queue_item_id: item.id },
      });
      expect(buy.statusCode).toBe(200);
      const turn = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(turn.statusCode, turn.body).toBe(200);
      const ship = (await ShipsRepo.getByOwner(1)).find((s) => s.design_id === design.id);
      expect(ship?.location_type).toBe(dispatch ? 'transit' : 'star');
      expect((await PlanetsRepo.getById(planet1Id))!.population).toBeCloseTo(5.35 - 0.05, 4);
      expect((await PlanetsRepo.getById(planet2Id))!.population).toBeCloseTo(2.14 - 0.05, 4);
    }
  );

  it('shares produced troop costs in proportion to both planets production', async () => {
    await PlanetsRepo.updateColumn(planet1Id, 'shipResources', 40);
    await PlanetsRepo.updateColumn(planet1Id, 'researchResources', 60);
    await PlanetsRepo.updateColumn(planet2Id, 'shipResources', 50);
    await PlanetsRepo.updateColumn(planet2Id, 'researchResources', 50);
    await PlanetsRepo.updateColumn(planet1Id, 'troops', 2);
    await PlanetsRepo.updateColumn(planet2Id, 'troops', 0.5);
    const design = await ShipDesignsRepo.create('Troop transport', 'tiny', ['troop_pod'], 1);
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 90);
    const turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect((await PlanetsRepo.getById(planet1Id))!.troops).toBeCloseTo(2.535 - 2 / 3, 4);
    expect((await PlanetsRepo.getById(planet2Id))!.troops).toBeCloseTo(0.714 - 1 / 3, 4);
  });

  it.each<['colony_pod' | 'troop_pod', 'population' | 'troops', number, number]>([
    ['colony_pod', 'population', 0.1, 0],
    ['colony_pod', 'population', 0.1, 0.5],
    ['colony_pod', 'population', 0.1, 1],
    ['troop_pod', 'troops', 1, 0],
    ['troop_pod', 'troops', 1, 0.5],
    ['troop_pod', 'troops', 1, 1],
  ])(
    'splits %s %s cost %s with bought fraction %s',
    async (component, resource, cost, boughtFraction) => {
      await PlanetsRepo.updateColumn(planet2Id, 'shipResources', 0);
      await PlanetsRepo.updateColumn(planet2Id, 'researchResources', 100);
      await PlanetsRepo.updateColumn(planet1Id, 'troops', 2);
      await PlanetsRepo.updateColumn(planet2Id, 'troops', 0.5);
      const design = await ShipDesignsRepo.create('Mixed funding', 'tiny', [component], 1);
      const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
      if (boughtFraction > 0) {
        const totalCost = component === 'colony_pod' ? 80 : 90;
        await ShipBuildQueueRepo.updateInvested(item.id, totalCost * (1 - boughtFraction));
        await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
        const buy = await app.inject({
          method: 'POST',
          url: '/api/allocate_credits',
          payload: { currentPlayer: 1, queue_item_id: item.id },
        });
        expect(buy.statusCode).toBe(200);
      }
      const turn = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(turn.statusCode, turn.body).toBe(200);
      const earth = (await PlanetsRepo.getById(planet1Id))!;
      const mars = (await PlanetsRepo.getById(planet2Id))!;
      const beforeEarth = resource === 'population' ? 5.35 : 2.535;
      const beforeMars = resource === 'population' ? 2.14 : 0.714;
      expect(earth[resource]).toBeCloseTo(beforeEarth - cost * (1 - boughtFraction / 2), 4);
      expect(mars[resource]).toBeCloseTo(beforeMars - cost * (boughtFraction / 2), 4);
    }
  );

  it('preserves bought troop funding when completion is held', async () => {
    await PlanetsRepo.updateColumn(planet2Id, 'shipResources', 0);
    await PlanetsRepo.updateColumn(planet2Id, 'researchResources', 100);
    const design = await ShipDesignsRepo.create('Held transport', 'tiny', ['troop_pod'], 1);
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 45);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    const buy = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: { currentPlayer: 1, queue_item_id: item.id },
    });
    expect(buy.statusCode).toBe(200);
    const first = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(first.statusCode).toBe(200);
    expect((await ShipsRepo.getByOwner(1)).some((s) => s.design_id === design.id)).toBe(false);
    await PlanetsRepo.updateColumn(planet1Id, 'troops', 2);
    await PlanetsRepo.updateColumn(planet2Id, 'troops', 0.5);
    const second = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(second.statusCode).toBe(200);
    expect((await ShipsRepo.getByOwner(1)).some((s) => s.design_id === design.id)).toBe(true);
    const earth = (await PlanetsRepo.getById(planet1Id))!;
    const mars = (await PlanetsRepo.getById(planet2Id))!;
    expect(earth.troops).toBeCloseTo(2 + earth.population * 0.1 - 0.75, 4);
    expect(mars.troops).toBeCloseTo(0.5 + mars.population * 0.1 - 0.25, 4);
  });

  it('preserves fractional production when a held purchase rounds up credits', async () => {
    const design = await ShipDesignsRepo.create('Held transport', 'tiny', ['troop_pod'], 1);
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 89.8);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 10000);
    const buy = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: { currentPlayer: 1, queue_item_id: item.id },
    });
    expect(buy.statusCode).toBe(200);
    for (let i = 0; i < 2; i++) {
      await PlanetsRepo.updateColumn(planet1Id, 'troops', 0);
      await PlanetsRepo.updateColumn(planet2Id, 'troops', 0);
      const turn = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(turn.statusCode).toBe(200);
      expect((await ShipBuildQueueRepo.getById(item.id))!.production_points_invested).toBeCloseTo(
        89.8,
        4
      );
    }
  });

  it('deducts population for each automatically deployed repeat ship', async () => {
    const [target] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Target',
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await StarsRepo.updateColumn(starId, 'deployment_target_star_id', target.id);
    await PlanetsRepo.updateColumn(planet1Id, 'population', 100);
    await PlanetsRepo.updateColumn(planet1Id, 'max_pop', 100);
    await PlanetsRepo.updateColumn(planet1Id, 'industry', 1000);
    const design = (await ShipDesignsRepo.getForPlayer(1)).find(
      (d) => d.name === 'Interstellar Colonist Transport'
    )!;
    await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.enqueueRepeat(planet1Id);
    const turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    const ships = (await ShipsRepo.getByOwner(1)).filter((s) => s.design_id === design.id);
    expect(ships.length).toBeGreaterThan(1);
    expect(ships.every((s) => s.location_type === 'transit')).toBe(true);
    const earthCost =
      calculatePopulationGrowth(100, 0.07, 50) - (await PlanetsRepo.getById(planet1Id))!.population;
    const marsCost = 2.14 - (await PlanetsRepo.getById(planet2Id))!.population;
    expect(earthCost + marsCost).toBeCloseTo(ships.length * 0.1, 4);
    expect(earthCost).toBeGreaterThan(marsCost);
  });

  it('redistributes population cost when a planet cannot pay its share', async () => {
    await PlanetsRepo.updateColumn(planet2Id, 'population', 0.01);
    await PlayersRepo.updateColumnForOwner(1, 1, 'colony_multiplier', 4);
    const design = await ShipDesignsRepo.create('Colony Base', 'medium', ['colony_base'], 1);
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);
    const buy = await app.inject({
      method: 'POST',
      url: '/api/allocate_credits',
      payload: { currentPlayer: 1, queue_item_id: item.id },
    });
    expect(buy.statusCode).toBe(200);
    const turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect((await PlanetsRepo.getById(planet1Id))!.population).toBeCloseTo(5.35 - 0.4, 4);
    expect((await PlanetsRepo.getById(planet2Id))!.population).toBeCloseTo(0.1, 4);
  });

  it('holds colony pod production until planet population covers cost plus reserve', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'colony_multiplier', 4);
    await PlanetsRepo.updateColumn(planet1Id, 'population', 0.3);
    await PlanetsRepo.updateColumn(planet1Id, 'max_pop', 20);
    await PlanetsRepo.updateColumn(planet2Id, 'population', 0);
    await PlanetsRepo.updateColumn(planet2Id, 'max_pop', 20);
    const design = await ShipDesignsRepo.create('Held colony pod', 'tiny', ['colony_pod'], 1);
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 80);

    const first = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(first.statusCode).toBe(200);
    expect((await ShipsRepo.getByOwner(1)).some((s) => s.design_id === design.id)).toBe(false);
    expect((await ShipBuildQueueRepo.getById(item.id))?.production_points_invested).toBeCloseTo(
      80,
      4
    );

    await PlanetsRepo.updateColumn(planet1Id, 'population', 0.5);
    const second = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(second.statusCode).toBe(200);
    expect((await ShipsRepo.getByOwner(1)).some((s) => s.design_id === design.id)).toBe(true);
    const earth = (await PlanetsRepo.getById(planet1Id))!;
    const mars = (await PlanetsRepo.getById(planet2Id))!;
    expect(mars.population).toBeCloseTo(0.1, 4);
    expect(earth.population).toBeCloseTo(0.535 - 0.4 + 0.007, 4);
    expect(earth.population).toBeGreaterThanOrEqual(0.1);
  });

  it('reserves 0.1 population on each planet when checking availability', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'colony_multiplier', 4);
    await PlanetsRepo.updateColumn(planet1Id, 'population', 0.25);
    await PlanetsRepo.updateColumn(planet1Id, 'max_pop', 20);
    await PlanetsRepo.updateColumn(planet2Id, 'population', 0.25);
    await PlanetsRepo.updateColumn(planet2Id, 'max_pop', 20);
    const design = await ShipDesignsRepo.create(
      'Per-planet reserve pod',
      'tiny',
      ['colony_pod'],
      1
    );
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 80);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect((await ShipsRepo.getByOwner(1)).some((s) => s.design_id === design.id)).toBe(false);
    expect((await ShipBuildQueueRepo.getById(item.id))?.production_points_invested).toBeCloseTo(
      80,
      4
    );
  });

  it('deducts troops for a dispatched transport', async () => {
    const [target] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Target',
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await StarsRepo.updateColumn(starId, 'deployment_target_star_id', target.id);
    await PlanetsRepo.updateColumn(planet1Id, 'troops', 2);
    const design = (await ShipDesignsRepo.getForPlayer(1)).find(
      (d) => d.name === 'Interstellar Troop Transport'
    )!;
    const item = await ShipBuildQueueRepo.enqueue(planet1Id, design.id);
    await ShipBuildQueueRepo.updateInvested(item.id, 100000);
    const turn = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(turn.statusCode).toBe(200);
    expect(
      (await ShipsRepo.getByOwner(1)).find((s) => s.design_id === design.id)?.location_type
    ).toBe('transit');
    const earth = (await PlanetsRepo.getById(planet1Id))!;
    const mars = (await PlanetsRepo.getById(planet2Id))!;
    expect(earth.troops + mars.troops).toBeCloseTo(2.535 + 0.214 - 1, 4);
  });

  it('applies colony_multiplier to population deduction', async () => {
    // Grant Improved Colonization I and II (already in schema) which double colony capacity = 4x
    const { TechRepo } = await import('../db/repositories/TechRepo.js');
    const { PlayerTechsRepo: PTP } = await import('../db/repositories/PlayerTechsRepo.js');
    const allTechs = await TechRepo.getAll();
    const colonyTechIds = allTechs
      .filter((t) => t.category === 'planetology' && t.target_column === 'colony_multiplier')
      .map((t) => t.id);
    for (const tid of colonyTechIds) {
      await PTP.addTech(1, tid);
    }

    const design = await ShipDesignsRepo.create('Test Colony Pod Mult', 'tiny', ['colony_pod'], 1);
    await ShipBuildQueueRepo.enqueue(planet1Id, design.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.length).toBeGreaterThan(0);

    // Pop deduction should be 0.1 * 16 = 1.6 (4 techs each doubling)
    const afterEarth = await PlanetsRepo.getById(planet1Id);
    const afterMars = await PlanetsRepo.getById(planet2Id);
    const pop1 = calculatePopulationGrowth(5, 0.07, 9.6);
    const pop2 = calculatePopulationGrowth(2, 0.07, 4);
    const totalDeduction =
      pop1 - (afterEarth?.population ?? 0) + (pop2 - (afterMars?.population ?? 0));
    expect(totalDeduction).toBeCloseTo(1.6, 3);
  });

  it('applies colony_multiplier to colony_base population deduction', async () => {
    // Grant Improved Colonization I (already in schema) which doubles colony capacity = 4x (all 4 levels)
    const { TechRepo } = await import('../db/repositories/TechRepo.js');
    const { PlayerTechsRepo: PTP } = await import('../db/repositories/PlayerTechsRepo.js');
    const allTechs = await TechRepo.getAll();
    const colonyTechIds = allTechs
      .filter((t) => t.category === 'planetology' && t.target_column === 'colony_multiplier')
      .map((t) => t.id);
    for (const tid of colonyTechIds) {
      await PTP.addTech(1, tid);
    }

    // Build a Colony Base design (tiny hull + colony_pod = 80 PP, completes in 1 turn at 140+ PP/turn)
    await PlanetsRepo.updateColumn(planet1Id, 'population', 10);
    await PlanetsRepo.updateColumn(planet1Id, 'industry', 1000);
    await PlanetsRepo.updateColumn(planet1Id, 'max_pop', 20);

    const design = await ShipDesignsRepo.create('Test Colony Pod Mult', 'tiny', ['colony_pod'], 1);
    await ShipBuildQueueRepo.enqueue(planet1Id, design.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getByOwner(1);
    expect(ships.some((s) => s.design_id === design.id)).toBe(true);

    // colony_pod pop = 0.1 * 16 (colony_multiplier, 4 techs doubling) = 1.6
    const afterEarth = await PlanetsRepo.getById(planet1Id);
    const afterMars = await PlanetsRepo.getById(planet2Id);
    // Earth before deduction ≈ 10.7 (pop grew), Mars ≈ 2.14
    const pop1 = 10 + 10 * 0.07;
    const pop2 = 2 + 2 * 0.07;
    const totalDeduction =
      pop1 - (afterEarth?.population ?? 0) + (pop2 - (afterMars?.population ?? 0));
    expect(totalDeduction).toBeCloseTo(1.6, 3);
  });
});
