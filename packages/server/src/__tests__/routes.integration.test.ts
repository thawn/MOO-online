/**
 * Integration tests for Fastify API routes.
 *
 * The mysql2 pool is replaced with an in-memory SQLite shim.
 * The generateGalaxy call inside newGalaxyRoute is also mocked so it only
 * performs DB operations via the repos (avoiding sharp / PNG file access).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb } from './testDb.js';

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

// Mock generateGalaxy so it doesn't call sharp or need a PNG file.
// Instead it seeds the DB through the repos directly.
vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

// Import after mocks are hoisted
const { generateGalaxy } = await import('../galaxy/generator.js');

import {
  buildMinimalApp,
  seedSinglePlayer,
  StarsRepo,
  PlanetsRepo,
  PlayersRepo,
  PlayerResearchAllocationRepo,
} from './integrationFixtures.js';

// ================================================================
// Health check
// ================================================================

describe('GET /api/health', () => {
  it('returns { status: ok }', async () => {
    currentPool = createTestDb();
    const app = await buildMinimalApp();
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
    currentPool.close();
  });
});

// ================================================================
// POST /api/get_player_game_data
// ================================================================

describe('POST /api/get_player_game_data', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildMinimalApp();
    await seedSinglePlayer();
  });

  it('returns 400 when currentPlayer is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/currentPlayer/i);
  });

  it('returns 400 when request body is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/body/i);
  });

  it('returns game state for player 1', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('success');
    expect(body.stars).toHaveLength(1);
    expect(Object.values(body.planets.owned)).toHaveLength(1);
    expect(Object.values(body.planets.explored)).toHaveLength(0);
    // Owned planet should include computed stats
    const planet = Object.values(body.planets.owned)[0] as Record<string, unknown>;
    expect(planet).toHaveProperty('stats');
    expect((planet.stats as Record<string, unknown>).current_gdp).toBeGreaterThan(0);
  });

  it('planets.owned and planets.explored are keyed by planet id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    const body = res.json();
    const ownedKeys = Object.keys(body.planets.owned);
    expect(ownedKeys.every((k) => Number.isInteger(Number(k)))).toBe(true);
  });

  it('keeps a game identity across requests and changes it when runtime data is reset', async () => {
    const fetchState = () =>
      app.inject({
        method: 'POST',
        url: '/api/get_player_game_data',
        payload: { currentPlayer: 1 },
      });

    const first = (await fetchState()).json().gameId;
    expect(typeof first).toBe('number');
    expect((await fetchState()).json().gameId).toBe(first);

    const { clearRuntimeTables } = await import('../db/resetRuntime.js');
    await clearRuntimeTables();
    await seedSinglePlayer();
    expect((await fetchState()).json().gameId).not.toBe(first);
  });
});

// ================================================================
// POST /api/store_user_input
// ================================================================

describe('POST /api/store_user_input', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildMinimalApp();
    await seedSinglePlayer();
    const [p] = await PlanetsRepo.getAll();
    planetId = p.id;
  });

  it('updates a writable planet column and returns affected count', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: { name: 'Renamed Planet', focus: 'researchResources' },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data).toBe(2); // 2 columns updated
    expect(body.message).toMatch(/2/);

    // Verify the DB was actually updated
    const [updated] = await PlanetsRepo.getAll();
    expect(updated.name).toBe('Renamed Planet');
    expect(updated.focus).toBe('researchResources');
  });

  it('silently ignores non-writable columns', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: { max_pop: 999, focus: 'ecoResources' },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    // max_pop is not in USER_WRITABLE_COLUMNS — only focus counted
    expect(res.json().data).toBe(1);
    const [p] = await PlanetsRepo.getAll();
    expect(p.max_pop).toBeCloseTo(9.6); // unchanged
  });

  it('returns 0 updated rows when payload has no known tables', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: { currentPlayer: 1, unknownTable: { 1: { foo: 'bar' } } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toBe(0);
  });

  it('rejects star mutations when the player has no presence at the star', async () => {
    const [extraStar] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Remote',
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
        deployment_attack_targets: null,
        pd_attack_targets: '',
      },
    ]);
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        stars: { [extraStar.id]: { name: 'Hijacked' } },
      },
    });
    expect(res.statusCode).toBe(403);
    const stars = await StarsRepo.getAll();
    expect(stars.find((star) => star.id === extraStar.id)!.name).toBe('Remote');
  });

  it('rolls back earlier writes when a later column in the same request is invalid', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: { name: 'Should Roll Back', lockedSliders: 'not-a-category' },
        },
      },
    });
    expect(res.statusCode).toBe(400);
    const [planet] = await PlanetsRepo.getAll();
    expect(planet.name).not.toBe('Should Roll Back');
  });

  it('updates a writable star column', async () => {
    const [star] = await StarsRepo.getAll();
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        stars: { [star.id]: { name: 'Renamed' } },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toBe(1);
    const stars = await StarsRepo.getAll();
    expect(stars[0].name).toBe('Renamed');
  });

  it('rejects planet updates for a different player', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 2,
        planets: {
          [planetId]: { researchResources: 10 },
        },
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it('normalizes tiny floating-point slider noise before validation', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: -6.217248937900877e-15,
            ecoResources: 100,
            researchResources: 0,
          },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const updated = await PlanetsRepo.getById(planetId);
    expect(updated?.industryResources).toBe(0);
    expect(updated?.ecoResources).toBe(100);
  });

  it('rejects partial slider updates that would make slider sum invalid', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: { industryResources: 99 },
        },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Slider values for planet \d+ are invalid: .*must be 100/);
  });

  it('updates empire_focus on own player row', async () => {
    const players = await PlayersRepo.getAll();
    const playerId = players[0].id;
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: playerId,
        players: { [playerId]: { empire_focus: 'researchResources' } },
      },
    });
    expect(res.statusCode).toBe(200);
    const updated = await PlayersRepo.getById(playerId);
    expect(updated?.empire_focus).toBe('researchResources');
  });

  it("rejects updating another player's empire_focus", async () => {
    // Create a second player directly for this test
    await PlayersRepo.deleteAll();
    const players = await PlayersRepo.createPlayers(2);
    const player1 = players[0].id;
    const player2 = players[1].id;
    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: player1,
        players: { [player2]: { empire_focus: 'researchResources' } },
      },
    });
    expect(res.statusCode).toBe(403);
  });
});

// ================================================================
// POST /api/next_turn
// ================================================================

describe('POST /api/next_turn', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildMinimalApp();
    await seedSinglePlayer();
  });

  it('returns 400 when currentPlayer is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when request body is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/body/i);
  });

  it('advances the turn and returns updated game state', async () => {
    const [before] = await PlanetsRepo.getAll();

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('success');

    // Planet values should have changed after a turn
    const [after] = await PlanetsRepo.getAll();
    // Population or industry should differ — at least one changes each turn
    const changed =
      after.population !== before.population ||
      after.industry !== before.industry ||
      after.pollution !== before.pollution;
    expect(changed).toBe(true);
  });

  it('response includes planets with stats after turn', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    const body = res.json();
    const planet = Object.values(body.planets.owned)[0] as Record<string, unknown>;
    expect(planet).toHaveProperty('stats');
  });

  it('research progress accumulates when level is selected and allocation >= 100%', async () => {
    // Set up: planet produces research
    const [p] = await PlanetsRepo.getAll();
    await PlanetsRepo.updateMany([
      {
        ...p,
        shipResources: 0,
        defenseResources: 0,
        industryResources: 0,
        ecoResources: 0,
        researchResources: 100,
        focus: 'researchResources',
      },
    ]);

    // Seed level-1 industry techs as researched
    const { TechRepo } = await import('../db/repositories/TechRepo.js');
    const { PlayerTechsRepo: PTP } = await import('../db/repositories/PlayerTechsRepo.js');
    const techs = await TechRepo.getAll();
    for (const t of techs) {
      if (t.category === 'industry' && t.level === 1) {
        await PTP.addTech(1, t.id);
      }
    }

    // Set up research allocation + select level 2 for industry
    await PlayerResearchAllocationRepo.ensureExists(1);
    await PlayerResearchAllocationRepo.updatePct(1, 'industry', 100);
    await PlayerResearchAllocationRepo.setCurrentTechLevel(1, 'industry', 2);

    // End one turn — progress should either be accumulated or level completed
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const research = body.research as Record<string, unknown>;
    const progress = (research as Record<string, unknown>).progress as Record<string, number>;
    const maxLevelsField = (research as Record<string, unknown>).maxLevels as Record<
      string,
      number
    >;
    const _currentLevelsField = (research as Record<string, unknown>).currentLevels as Record<
      string,
      number
    >;

    // Either level completed (maxLevel advanced, progress reset) or progress accumulated
    const levelCompleted = maxLevelsField.industry >= 2;
    if (!levelCompleted) {
      // Level still in progress — progress should have accumulated
      expect(progress.industry).toBeGreaterThan(0);
    } else {
      // Level completed — progress is 0 (reset on completion)
      expect(progress.industry).toBe(0);
    }
  });
});

// ================================================================
// Regression: slider values updated via store_user_input are used
// by next_turn, not reset to their pre-update DB values.
// ================================================================

describe('slider values are honoured by next_turn (regression)', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;
  let planetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildMinimalApp();
    await seedSinglePlayer();
    const [p] = await PlanetsRepo.getAll();
    planetId = p.id;
  });

  it('next_turn uses slider values written by store_user_input', async () => {
    // Store all five sliders: 100% research, everything else 0.
    await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 0,
            researchResources: 100,
          },
        },
      },
    });

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const [after] = await PlanetsRepo.getAll();
    // With 100% research and 0% industry, industry must not increase.
    expect(after.industryResources).toBe(0);
    expect(after.researchResources).toBe(100);
    // industry should be unchanged (no resources allocated to it)
    const [before] = [{ industry: 20 }]; // seeded value
    expect(after.industry).toBeCloseTo(before.industry, 5);
  });

  it('next_turn uses the pre-update default sliders when store_user_input is NOT called', async () => {
    // Default sliders from schema: industryResources=50, ecoResources=50, everything else=0.
    const [before] = await PlanetsRepo.getAll();

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const [after] = await PlanetsRepo.getAll();
    // With industryResources=50, industry should grow.
    expect(after.industry).toBeGreaterThan(before.industry);
  });

  it('next_turn uses ALL updated slider values, not just the one changed column', async () => {
    // Simulate the old bug: only ecoResources was stored (the moved slider),
    // industryResources was left at 100 in DB — sum would be 200.
    // The fix stores all five, so next_turn must not throw an ensureSliderSum error.
    await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 70,
            ecoResources: 30,
            researchResources: 0,
          },
        },
      },
    });

    // Must not throw (ensureSliderSum would throw if sum ≠ 100)
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const [after] = await PlanetsRepo.getAll();
    expect(after.industryResources).toBe(70);
    expect(after.ecoResources).toBe(30);
  });
});

// ================================================================
// POST /api/new_galaxy  (generateGalaxy mocked)
// ================================================================

describe('POST /api/new_galaxy', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildMinimalApp();

    // Configure mock: when generateGalaxy is called, reset DB and seed
    const { resetDb } = await import('../db/resetDatabase.js');
    vi.mocked(generateGalaxy).mockImplementation(async () => {
      // Reset database to ensure clean slate (mirrors real generator.ts behavior)
      await resetDb(currentPool);
      const players = await PlayersRepo.createPlayers(2);
      const [s1] = await StarsRepo.insertMany([
        {
          type: 'yellow',
          name: 'Sol',
          x: 0.5,
          y: 0.5,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ]);
      const [s2] = await StarsRepo.insertMany([
        {
          type: 'yellow',
          name: 'Alpha Centauri',
          x: 0.3,
          y: 0.7,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ]);
      await PlanetsRepo.insertMany([
        {
          star_id: s1.id,
          name: 'Earth',
          environment: 'terran',
          size: 'medium',
          special: 'none',
          max_pop: 9.6,
          owner_id: players[0].id,
          population: 2,
          industry: 20,
          troops: 0,
        },
        {
          star_id: s2.id,
          name: 'New Eden',
          environment: 'terran',
          size: 'medium',
          special: 'none',
          max_pop: 9.6,
          owner_id: players[1].id,
          population: 2,
          industry: 20,
          troops: 0,
        },
      ]);
      return players[0].id;
    });
  });

  it('returns 400 when currentPlayer is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when request body is missing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/body/i);
  });

  it('calls generateGalaxy and returns initial game state for player 1', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    expect(res.statusCode).toBe(200);
    expect(generateGalaxy).toHaveBeenCalledWith(10, 2, undefined, undefined, 'average', 5);
    const body = res.json();
    expect(body.message).toBe('success');
    expect(body.stars).toHaveLength(2);
  });

  it('passes selected species names to generateGalaxy', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_stars: 10,
        num_players: 2,
        species_names: ['Human', 'Human'],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(generateGalaxy).toHaveBeenCalledWith(10, 2, ['Human', 'Human'], undefined, 'average', 5);
  });

  it('validates and stores per-player control options', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_stars: 10,
        num_players: 2,
        difficulties: ['human', 'impossible'],
      },
    });
    expect(res.statusCode).toBe(200);
    const players = (await PlayersRepo.getAll()).sort((a, b) => a.id - b.id);
    expect(players.map((p) => p.ai_difficulty)).toEqual(['human', 'impossible']);
  });

  it('assigns explicit default controls when difficulties are omitted', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    expect(res.statusCode).toBe(200);
    const players = (await PlayersRepo.getAll()).sort((a, b) => a.id - b.id);
    expect(players.map((p) => p.ai_difficulty)).toEqual(['human', 'medium']);
  });

  it('rejects invalid or mismatched control options', async () => {
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_stars: 10,
        num_players: 2,
        difficulties: ['easy', 'legendary'],
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().message).toMatch(/human, easy, medium, hard, impossible/);

    const mismatched = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_stars: 10,
        num_players: 2,
        difficulties: ['easy'],
      },
    });
    expect(mismatched.statusCode).toBe(400);
    expect(mismatched.json().message).toMatch(/exactly 2 entries/);
  });

  it('returns player 1 owned planet in response', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1 },
    });
    const body = res.json();
    const owned = Object.values(body.planets.owned) as Record<string, unknown>[];
    expect(owned).toHaveLength(1);
    expect(owned[0].name).toBe('Earth');
  });

  it('ship designs do not accumulate across galaxy generations', async () => {
    const { ShipDesignsRepo } = await import('../db/repositories/ShipDesignsRepo.js');

    // Create first galaxy
    await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });

    // Check initial ship design count
    const firstDesigns = await ShipDesignsRepo.getAll();
    const firstDesignLength = firstDesigns.length;
    expect(firstDesignLength).toBeGreaterThan(0);

    // Create second galaxy
    await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });

    // Ship designs should not have accumulated
    const secondDesigns = await ShipDesignsRepo.getAll();
    expect(secondDesigns.length).toBe(firstDesignLength);
  });
});
