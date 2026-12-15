/**
 * API-level e2e tests for MOO-online.
 *
 * These tests use Playwright's `request` fixture (raw HTTP, no browser) so
 * they run fast and exercise the full server stack against the real SQLite DB.
 *
 * Isolation: each describe block that mutates state calls POST /api/new_galaxy
 * in beforeEach to reset the game to a known state.  Each worker gets its own
 * server process and SQLite DB file (see fixtures/setup.ts).
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, newGalaxy } from './fixtures/api.js';

// ── GET /api/health ───────────────────────────────────────────────────────────

test('GET /api/health returns { status: ok }', async ({ request }) => {
  const res = await request.get(`${apiBaseUrl()}/api/health`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
});

// ── POST /api/new_galaxy ──────────────────────────────────────────────────────

test.describe('POST /api/new_galaxy', () => {
  test('returns 400 when currentPlayer is missing', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, { data: {} });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/currentPlayer/i);
  });

  test('returns 200 with stars, owned planets, and players', async ({ request }) => {
    const body = await newGalaxy(request);
    expect(body.message).toBe('success');
    expect(Array.isArray(body.stars)).toBe(true);
    expect(body.stars.length).toBeGreaterThan(0);
    expect(body.planets).toHaveProperty('owned');
    expect(body.planets).toHaveProperty('explored');
    expect(Object.values(body.planets.owned).length).toBeGreaterThan(0);
  });

  test('owned planet has computed stats with positive current_gdp', async ({ request }) => {
    const body = await newGalaxy(request);
    const planet = Object.values(body.planets.owned)[0] as Record<string, unknown>;
    expect(planet).toHaveProperty('stats');
    const stats = planet.stats as Record<string, unknown>;
    expect(typeof stats.current_gdp).toBe('number');
    expect(stats.current_gdp as number).toBeGreaterThan(0);
  });

  test('planet ids are used as keys in owned/explored maps', async ({ request }) => {
    const body = await newGalaxy(request);
    const ownedKeys = Object.keys(body.planets.owned);
    expect(ownedKeys.length).toBeGreaterThan(0);
    expect(ownedKeys.every((k: string) => Number.isInteger(Number(k)))).toBe(true);
  });

  test('stars have required fields (id, name, x, y, type)', async ({ request }) => {
    const body = await newGalaxy(request);
    for (const star of body.stars) {
      expect(star).toHaveProperty('id');
      expect(star).toHaveProperty('name');
      expect(star).toHaveProperty('x');
      expect(star).toHaveProperty('y');
      expect(star).toHaveProperty('type');
    }
  });

  test('config includes starTypes array with type and description fields', async ({ request }) => {
    const body = await newGalaxy(request);
    expect(Array.isArray(body.config.starTypes)).toBe(true);
    expect(body.config.starTypes.length).toBeGreaterThan(0);
    for (const starType of body.config.starTypes) {
      expect(starType).toHaveProperty('type');
      expect(starType).toHaveProperty('gdp_bonus');
      expect(starType).toHaveProperty('pop_growth_bonus');
      expect(starType).toHaveProperty('research_bonus');
      expect(starType).toHaveProperty('environment_bonus');
      expect(starType).toHaveProperty('size_bonus');
      expect(starType).toHaveProperty('description');
      expect(typeof starType.description).toBe('string');
      expect(starType.description.length).toBeGreaterThan(0);
    }
  });

  test('config includes planetSpecials with description field', async ({ request }) => {
    const body = await newGalaxy(request);
    expect(Array.isArray(body.config.planetSpecials)).toBe(true);
    expect(body.config.planetSpecials.length).toBeGreaterThan(0);
    for (const special of body.config.planetSpecials) {
      expect(special).toHaveProperty('special');
      expect(special).toHaveProperty('bonus_factor');
      expect(special).toHaveProperty('applied_to');
      expect(special).toHaveProperty('description');
      expect(typeof special.description).toBe('string');
    }
  });
});

// ── POST /api/get_player_game_data ────────────────────────────────────────────

test.describe('POST /api/get_player_game_data', () => {
  test.beforeEach(async ({ request }) => {
    await newGalaxy(request);
  });

  test('returns 400 when currentPlayer is missing', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: {} });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/currentPlayer/i);
  });

  test('returns full game state for player 1', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.message).toBe('success');
    expect(Array.isArray(body.stars)).toBe(true);
    expect(body.planets).toHaveProperty('owned');
    expect(Object.values(body.planets.owned).length).toBeGreaterThan(0);
  });

  test('owned planets include stats with current_gdp', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await res.json();
    const planet = Object.values(body.planets.owned)[0] as Record<string, unknown>;
    expect(planet).toHaveProperty('stats');
    expect((planet.stats as Record<string, unknown>).current_gdp).toBeGreaterThan(0);
  });

  test('returns 500 for a non-existent player', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 9999 },
    });
    // Server returns 500 when the player is not found
    expect(res.status()).toBe(500);
  });
});

// ── POST /api/store_user_input ────────────────────────────────────────────────

test.describe('POST /api/store_user_input', () => {
  let planetId: number;

  test.beforeEach(async ({ request }) => {
    const body = await newGalaxy(request);
    // Grab the first owned planet id
    planetId = Number(Object.keys(body.planets.owned)[0]);
    expect(planetId).toBeGreaterThan(0);
  });

  test('updates writable slider columns and reports affected count', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 70,
            ecoResources: 0,
            researchResources: 30,
          },
        },
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    // 5 columns updated
    expect(body.data).toBe(5);
    expect(body.message).toMatch(/5/);
  });

  test('slider changes are visible in subsequent get_player_game_data', async ({ request }) => {
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 60,
            ecoResources: 0,
            researchResources: 40,
          },
        },
      },
    });
    const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await res.json();
    const planet = body.planets.owned[planetId] as Record<string, unknown>;
    expect(planet.researchResources).toBe(40);
    expect(planet.industryResources).toBe(60);
  });

  test('ignores non-writable columns and reports only writable count', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            max_pop: 999,
            shipResources: 0,
            defenseResources: 0,
            industryResources: 90,
            ecoResources: 0,
            researchResources: 10,
          },
        },
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    // max_pop is not writable — only the 5 slider columns counted
    expect(body.data).toBe(5);
  });

  test('returns 0 when no known tables are in the payload', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, unknownTable: { 1: { foo: 'bar' } } },
    });
    expect(res.status()).toBe(200);
    expect((await res.json()).data).toBe(0);
  });
});

// ── POST /api/next_turn ───────────────────────────────────────────────────────

test.describe('POST /api/next_turn', () => {
  test.beforeEach(async ({ request }) => {
    await newGalaxy(request);
  });

  test('returns 400 when currentPlayer is missing', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: {} });
    expect(res.status()).toBe(400);
  });

  test('advances the game and returns updated state', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
      data: { currentPlayer: 1 },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.message).toBe('success');
    expect(body.planets).toHaveProperty('owned');
  });

  test('response includes planets with stats after turn', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
      data: { currentPlayer: 1 },
    });
    const body = await res.json();
    const planet = Object.values(body.planets.owned)[0] as Record<string, unknown>;
    expect(planet).toHaveProperty('stats');
    expect((planet.stats as Record<string, unknown>).current_gdp).toBeGreaterThan(0);
  });

  test('planet values change after a turn (population or industry)', async ({ request }) => {
    // Capture state before turn
    const beforeRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const before = Object.values((await beforeRes.json()).planets.owned)[0] as Record<
      string,
      unknown
    >;

    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    const afterRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const after = Object.values((await afterRes.json()).planets.owned)[0] as Record<
      string,
      unknown
    >;

    const changed =
      after.population !== before.population ||
      after.industry !== before.industry ||
      after.pollution !== before.pollution;
    expect(changed).toBe(true);
  });
});

// ── Full game flow ────────────────────────────────────────────────────────────

// ── Auto eco-drain at max population ──────────────────────────────────────────

test.describe('Auto eco-drain at max population', () => {
  let planetId: number;

  test.beforeEach(async ({ request }) => {
    const body = await newGalaxy(request);
    planetId = Number(Object.keys(body.planets.owned)[0]);
  });

  test('drains excess eco to production focus when planet reaches max population', async ({
    request,
  }) => {
    // 1. Grow population to max with 100% eco
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'shipResources' } },
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 100,
            researchResources: 0,
            focus: 'ecoResources',
          },
        },
      },
    });

    // Grow to max pop, then continue advancing with high eco until pollution
    // is 0 (to satisfy drain precondition).
    let cleanAndMaxPop = false;
    for (let i = 0; i < 80; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const body = await dataRes.json();
      const planet = body.planets.owned[planetId] as Record<string, unknown>;
      const pop = planet.population as number;
      const maxPop = planet.max_pop as number;
      const pollution = planet.pollution as number;
      if (pop >= maxPop * 0.95 && pollution <= 0.001) {
        cleanAndMaxPop = true;
        break;
      }
    }
    expect(cleanAndMaxPop).toBe(true);

    // 2. Set excess eco with non-eco production focus
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 70,
            researchResources: 30,
            focus: 'researchResources',
          },
        },
      },
    });

    // 3. Advance for eco drain to kick in
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // 4. Verify eco was drained to production focus
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await dataRes.json();
    const planet = body.planets.owned[planetId] as Record<string, unknown>;

    expect(planet.focus).toBe('researchResources');
    expect(planet.ecoResources as number).toBeLessThan(70);
    expect(planet.ecoResources as number).toBeGreaterThan(0);
    // Sum must still be 100
    const sum =
      (planet.shipResources as number) +
      (planet.defenseResources as number) +
      (planet.industryResources as number) +
      (planet.ecoResources as number) +
      (planet.researchResources as number);
    expect(Math.abs(sum - 100)).toBeLessThan(0.1);
  });

  test('switches focus to empire_focus when focus is eco and excess eco drain triggers at max pop', async ({
    request,
  }) => {
    // 1. Grow population to max with 100% eco
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'shipResources' } },
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 100,
            researchResources: 0,
            focus: 'ecoResources',
          },
        },
      },
    });

    // Grow to max pop with clean planet
    let cleanAndMaxPop = false;
    for (let i = 0; i < 80; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const body = await dataRes.json();
      const planet = body.planets.owned[planetId] as Record<string, unknown>;
      const pop = planet.population as number;
      const maxPop = planet.max_pop as number;
      const pollution = planet.pollution as number;
      if (pop >= maxPop * 0.95 && pollution <= 0.001) {
        cleanAndMaxPop = true;
        break;
      }
    }
    expect(cleanAndMaxPop).toBe(true);

    // 2. Keep focus on eco with excess eco allocated
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 20,
            ecoResources: 80,
            researchResources: 0,
            focus: 'ecoResources',
          },
        },
      },
    });

    // 3. Advance for eco drain to kick in
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // 4. Verify focus switched to empire_focus and eco was reduced
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await dataRes.json();
    const planet = body.planets.owned[planetId] as Record<string, unknown>;

    expect(planet.focus).toBe('shipResources');
    expect(planet.ecoResources as number).toBeLessThan(80);
    expect(planet.ecoResources as number).toBeGreaterThan(0);
    // Ship resources should have received the transferred surplus
    expect(planet.shipResources as number).toBeGreaterThan(0);
  });

  test('does not drain eco when terraforming is possible', async ({ request }) => {
    // Tech 43 (Gaia Terraforming) sets terraform_level to 8, enabling
    // terraforming from terran → gaia.  Seed a galaxy with this tech so
    // terraforming is possible on the default terran homeworld.
    const galaxyRes = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
      data: { grant_techs: { '1': ['Gaia Terraforming'] } },
    });
    const galaxyBody = await galaxyRes.json();
    const terranId = Number(Object.keys(galaxyBody.planets.owned)[0]);

    // Set sliders with excess eco and non-eco focus, plus empire focus
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'shipResources' } },
        planets: {
          [terranId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 70,
            researchResources: 30,
            focus: 'researchResources',
          },
        },
      },
    });

    // Grow population to near max with current eco allocation
    // Stop before terraforming completes to gaia (which would trigger eco drain)
    let reachedMax = false;
    for (let i = 0; i < 50; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const body = await dataRes.json();
      const p = body.planets.owned[terranId] as Record<string, unknown>;
      const env = (p.environment as string) ?? 'terran';
      if (env === 'gaia') {
        // Terraforming completed — can't test anymore (gaia has no terraforming)
        break;
      }
      if ((p.population as number) >= (p.max_pop as number) * 0.95) {
        reachedMax = true;
      }
    }
    expect(reachedMax).toBe(true);

    // Advance a few more turns — drain should NOT fire because terraforming
    // (terran → gaia) is possible at terraform_level 8.
    for (let i = 0; i < 5; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const checkDataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const checkBody = await checkDataRes.json();
      const checkP = checkBody.planets.owned[terranId] as Record<string, unknown>;
      if ((checkP.environment as string) === 'gaia') break;
    }

    const finalDataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const finalBody = await finalDataRes.json();
    const planet = finalBody.planets.owned[terranId] as Record<string, unknown>;
    const finalEnv = (planet.environment as string) ?? 'terran';

    // Eco must remain untouched while environment is still terran (drain only fires on gaia)
    if (finalEnv === 'terran') {
      expect(planet.ecoResources as number).toBeCloseTo(70, 0);
      expect(planet.researchResources as number).toBeCloseTo(30, 0);
      expect(planet.focus).toBe('researchResources');
    }
  });
});

// ── Full game flow ────────────────────────────────────────────────────────────

test.describe('Auto-refocus on max industry', () => {
  test('auto-refocus transfers slider values when industry maxes out', async ({ request }) => {
    // 1. Create a new galaxy
    const galaxyBody = await newGalaxy(request);
    const planetId = Number(Object.keys(galaxyBody.planets.owned)[0]);

    // 2. Set empire focus to shipResources (not industry)
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'shipResources' } },
      },
    });

    // 3. Set planet to 80% industry, 20% eco to keep pollution manageable while maximizing industry
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 80,
            ecoResources: 20,
            researchResources: 0,
          },
        },
      },
    });

    // 4. Advance turns until industry reaches max and auto-refocus triggers.
    //    Use a bounded loop (up to 50 turns) to avoid infinite loops.
    let autoRefocused = false;
    for (let i = 0; i < 50; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const planet = (await dataRes.json()).planets.owned[planetId] as Record<string, unknown>;

      if (planet.focus === 'shipResources') {
        autoRefocused = true;
        // Focus switched to empire focus — verify slider transfer
        expect(planet.industryResources).toBe(0);
        // The 80 from industryResources should have been added to shipResources
        expect(planet.shipResources).toBeCloseTo(80, 1);
        // ecoResources should be unchanged
        expect(planet.ecoResources).toBeCloseTo(20, 1);
        break;
      }
    }
    expect(autoRefocused).toBe(true);
  });
});

// ── Full game flow ────────────────────────────────────────────────────────────

test.describe('Full game flow', () => {
  test('new_galaxy → store_user_input → next_turn → get_data reflects slider changes', async ({
    request,
  }) => {
    // 1. Create a galaxy
    const galaxyBody = await newGalaxy(request);
    const planetId = Number(Object.keys(galaxyBody.planets.owned)[0]);

    // 2. Set 100% research, everything else 0
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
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

    // 3. Advance a turn
    const turnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
      data: { currentPlayer: 1 },
    });
    expect(turnRes.status()).toBe(200);

    // 4. Verify the slider values persisted through the turn
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const planet = (await dataRes.json()).planets.owned[planetId] as Record<string, unknown>;
    expect(planet.researchResources).toBe(100);
    expect(planet.industryResources).toBe(0);
  });

  test('multiple turns accumulate changes', async ({ request }) => {
    await newGalaxy(request);

    const initial = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const p0 = Object.values((await initial.json()).planets.owned)[0] as Record<string, unknown>;
    const pop0 = p0.population as number;

    // Advance 3 turns
    for (let i = 0; i < 3; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    }

    const final = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const p3 = Object.values((await final.json()).planets.owned)[0] as Record<string, unknown>;
    const pop3 = p3.population as number;

    // Population should have changed over 3 turns
    expect(pop3).not.toBe(pop0);
  });
});
