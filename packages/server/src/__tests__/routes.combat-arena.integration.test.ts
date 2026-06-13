/**
 * Integration tests for combat arena mode.
 *
 * Uses in-memory SQLite via createTestDb, with both generateGalaxy and
 * generateCombatArena mocked so the route handler exercises its post-
 * processing (research, designs, ship spawning) without needing PNG files.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify from 'fastify';
import { createTestDb } from './testDb.js';

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  },
}));

// Mock both galaxy generators
vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

vi.mock('../galaxy/combatArena.js', () => ({
  generateCombatArena: vi.fn(),
}));

// Import after mocks are hoisted
const { generateGalaxy: mockGenerateGalaxy } = await import('../galaxy/generator.js');
const { generateCombatArena: mockGenerateCombatArena } = await import('../galaxy/combatArena.js');
const { StarsRepo } = await import('../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../db/repositories/PlanetsRepo.js');
const { PlayersRepo } = await import('../db/repositories/PlayersRepo.js');
const { ShipsRepo } = await import('../db/repositories/ShipsRepo.js');
const { PlayerResearchAllocationRepo } = await import('../db/repositories/PlayerResearchAllocationRepo.js');

const { newGalaxyRoute } = await import('../routes/newGalaxy.js');
const { gameDataRoute } = await import('../routes/gameData.js');

// ----------------------------------------------------------------
// Helper: build a fresh Fastify app
// ----------------------------------------------------------------
async function buildApp() {
  const app = Fastify({ logger: false });
  await app.register(newGalaxyRoute);
  await app.register(gameDataRoute);
  app.get('/api/health', async () => ({ status: 'ok' }));
  await app.ready();
  return app;
}

// ----------------------------------------------------------------
// Helper: seed a minimal combat arena via the mock
// ----------------------------------------------------------------
async function seedCombatArenaDb(numPlayers: number) {
  await PlayersRepo.createPlayers(numPlayers);
  const [star] = await StarsRepo.insertMany([
    { type: 'yellow', name: 'Combat Arena', x: 0.5, y: 0.5 },
  ]);
  const totalPlanets = numPlayers + 2;
  const planetsToInsert: Parameters<typeof PlanetsRepo.insertMany>[0] = [];
  for (let i = 0; i < totalPlanets; i++) {
    planetsToInsert.push({
      star_id: star.id,
      name: `Arena ${['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'][i]}`,
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: i < numPlayers ? i + 1 : null,
      population: i < numPlayers ? 2 : 0,
      industry: i < numPlayers ? 20 : 0,
      troops: 0,
    });
  }
  await PlanetsRepo.insertMany(planetsToInsert);
  return star;
}

// ================================================================
// Combat arena integration tests
// ================================================================

describe('POST /api/new_galaxy with mode=combat_arena', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    vi.clearAllMocks();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('calls generateCombatArena and spawns combat fleet', async () => {
    vi.mocked(mockGenerateCombatArena).mockImplementation(async (numPlayers) => {
      await seedCombatArenaDb(numPlayers);
      return 1;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_players: 2,
        mode: 'combat_arena',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(mockGenerateCombatArena).toHaveBeenCalledWith(2, undefined);

    // Verify stars: should have 1 star
    const stars = await StarsRepo.getAll();
    expect(stars.length).toBe(1);
    expect(stars[0].name).toBe('Combat Arena');

    // Verify planets: numPlayers + 2
    const planets = await PlanetsRepo.getAll();
    expect(planets.length).toBe(4);

    // Verify ships: 2 Destroyers + 1 Crusader + 5 Troop Transports per player
    const ships = await ShipsRepo.getAll();
    const p1Ships = ships.filter(s => s.owner_id === 1);
    expect(p1Ships.length).toBe(8); // 2 + 1 + 5

    // Verify all ships at the single star
    expect(p1Ships[0].location_type).toBe('star');
    expect(p1Ships[0].location_id).toBe(1);

    // Verify research allocation was initialized
    const alloc = await PlayerResearchAllocationRepo.getPlayerAllocation(1);
    expect(alloc).toBeDefined();

    // Verify response has expected structure
    expect(body.message).toBe('success');
    expect(body.stars).toBeDefined();
    expect(body.planets).toBeDefined();
    expect(body.ships).toBeDefined();
  });

  it('creates correct ship types for combat arena', async () => {
    vi.mocked(mockGenerateCombatArena).mockImplementation(async (numPlayers) => {
      await seedCombatArenaDb(numPlayers);
      return 1;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_players: 2,
        mode: 'combat_arena',
      },
    });

    expect(res.statusCode).toBe(200);

    const ships = await ShipsRepo.getAll();
    const p1Ships = ships.filter(s => s.owner_id === 1);

    // Check design names
    const playerDesigns = await (await import('../db/repositories/ShipDesignsRepo.js')).ShipDesignsRepo.getForPlayer(1);
    const destroyerDesign = playerDesigns.find(d => d.name === 'Destroyer');
    const crusaderDesign = playerDesigns.find(d => d.name === 'Crusader');
    const troopTransportDesign = playerDesigns.find(d => d.name === 'Interstellar Troop Transport');

    expect(destroyerDesign).toBeDefined();
    expect(crusaderDesign).toBeDefined();
    expect(troopTransportDesign).toBeDefined();

    const destroyerShips = p1Ships.filter(s => s.design_id === destroyerDesign!.id);
    const crusaderShips = p1Ships.filter(s => s.design_id === crusaderDesign!.id);
    const troopShips = p1Ships.filter(s => s.design_id === troopTransportDesign!.id);

    expect(destroyerShips.length).toBe(2);
    expect(crusaderShips.length).toBe(1);
    expect(troopShips.length).toBe(5);
  });

  it('supports combat arena with 3 players', async () => {
    vi.mocked(mockGenerateCombatArena).mockImplementation(async (numPlayers) => {
      await seedCombatArenaDb(numPlayers);
      return 1;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_players: 3,
        mode: 'combat_arena',
      },
    });

    expect(res.statusCode).toBe(200);

    const stars = await StarsRepo.getAll();
    expect(stars.length).toBe(1);

    const planets = await PlanetsRepo.getAll();
    expect(planets.length).toBe(5); // 3 homeworlds + 2 neutral

    const ships = await ShipsRepo.getAll();
    expect(ships.length).toBe(24); // 8 ships × 3 players
  });

  it('non-combat-arena mode delegates to generateGalaxy', async () => {
    vi.mocked(mockGenerateGalaxy).mockImplementation(async () => {
      await PlayersRepo.createPlayers(2);
      const [star] = await StarsRepo.insertMany([
        { type: 'yellow', name: 'Sol', x: 0.5, y: 0.5 },
      ]);
      await PlanetsRepo.insertMany([{
        star_id: star.id,
        name: 'Earth',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 20,
        troops: 0,
      }]);
      return 1;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        mode: 'normal',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(mockGenerateGalaxy).toHaveBeenCalled();
    expect(mockGenerateCombatArena).not.toHaveBeenCalled();
  });

  it('creates research allocation for all players', async () => {
    vi.mocked(mockGenerateCombatArena).mockImplementation(async (numPlayers) => {
      await seedCombatArenaDb(numPlayers);
      return 1;
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_players: 2,
        mode: 'combat_arena',
      },
    });

    expect(res.statusCode).toBe(200);

    const alloc1 = await PlayerResearchAllocationRepo.getPlayerAllocation(1);
    const alloc2 = await PlayerResearchAllocationRepo.getPlayerAllocation(2);
    expect(alloc1).toBeDefined();
    expect(alloc2).toBeDefined();
  });
});
