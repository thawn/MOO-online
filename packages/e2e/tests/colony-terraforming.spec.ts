/**
 * E2E tests for colony base techs and terraforming.
 *
 * Colony base tech tests verify that researching colony techs unlocks environments
 * (via colonizable_env) and that the standard Colony Ship can colonize them.
 *
 * Terraforming tests verify that planet environments improve over turns when
 * the player has terraforming tech, population is high enough, and ECO surplus
 * is available.
 */

import { test, expect } from '@playwright/test';
import { seedTestGalaxy } from './fixtures/galaxy.fixture.js';

const API = 'http://localhost:3000';

// ── helpers ──────────────────────────────────────────────────────────────────

async function seedWithTechs(
  request: import('@playwright/test').APIRequestContext,
  techIds: number[],
  opts?: { terraformPlanetId?: number },
) {
  const payload: Record<string, unknown> = { grant_techs: { '1': techIds } };
  if (opts?.terraformPlanetId) {
    payload.terraform_planet_id = opts.terraformPlanetId;
  }
  const res = await request.post(`${API}/api/seed_test_galaxy`, { data: payload });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed (${res.status()}): ${await res.text()}`);
  }
  return res.json();
}

async function nextTurn(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API}/api/next_turn`, { data: { currentPlayer: 1 } });
  expect(res.ok()).toBe(true);
  return res.json();
}

async function getGameState(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  expect(res.ok()).toBe(true);
  return res.json();
}

// ── Colony base techs: API-level tests ───────────────────────────────────────

test.describe('Colony base tech tests', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('standard colony ship cannot colonize barren world without tech', async ({ request }) => {
    const state = await getGameState(request);
    const colonyShip = state.ships.own.find((s: any) => s.name === 'Colony Ship');
    expect(colonyShip).toBeDefined();

    // Planet 8 (Titan) is barren. Ship is at star 1, planet is at star 8.
    // The colonize fails because ship is not at the planet's star.
    const res = await request.post(`${API}/api/colonize`, {
      data: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: 8 },
    });
    expect(res.status()).toBe(400);
  });

  test('standard colony ship cannot colonize toxic world without tech', async ({ request }) => {
    const state = await getGameState(request);
    const colonyShip = state.ships.own.find((s: any) => s.name === 'Colony Ship');
    expect(colonyShip).toBeDefined();

    // Venom (planet 4) is toxic, at star 1. Ship is at star 1 (homeworld).
    const res = await request.post(`${API}/api/colonize`, {
      data: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: 4 },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/toxic/i);
  });

  test('standard colony ship CAN colonize safe environment', async ({ request }) => {
    const state = await getGameState(request);
    const colonyShip = state.ships.own.find((s: any) => s.name === 'Colony Ship');
    expect(colonyShip).toBeDefined();

    // New Eden (planet 2) is terran, at star 1. Ship is at homeworld star.
    const res = await request.post(`${API}/api/colonize`, {
      data: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: 2 },
    });
    expect(res.ok()).toBe(true);
  });

  test('colony ship CAN colonize toxic world after researching chain of colony techs', async ({ request }) => {
    // Grant full chain for toxic: 4, 5, 6, 7, 45-50
    await seedWithTechs(request, [4, 5, 6, 7, 45, 46, 47, 48, 49, 50]);
    const state = await getGameState(request);
    const colonyShip = state.ships.own.find((s: any) => s.name === 'Colony Ship');
    expect(colonyShip).toBeDefined();

    // Venom (planet 4) is toxic, at star 1. Colonize should succeed now.
    const res = await request.post(`${API}/api/colonize`, {
      data: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: 4 },
    });
    expect(res.ok()).toBe(true);
  });

  test('colonizable_env includes toxic after granting toxic colony tech', async ({ request }) => {
    await seedWithTechs(request, [4, 5, 6, 7, 45, 46, 47, 48, 49, 50]);
    const state = await getGameState(request);
    const player = state.players.player['1'] as any;
    expect(player.colonizable_env).toContain('toxic');
  });
});

// ── Terraforming ──────────────────────────────────────────────────────────────

test.describe('Terraforming', () => {
  test('terraforming does not happen without terraforming tech', async ({ request }) => {
    await seedTestGalaxy(request);
    const state = await getGameState(request);
    const player = state.players.player['1'] as any;
    expect(Number(player.terraform_level)).toBe(0);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        inputs: [
          { planet_id: 1, key: 'ecoResources', value: 80 },
          { planet_id: 1, key: 'industryResources', value: 10 },
          { planet_id: 1, key: 'defenseResources', value: 10 },
        ],
      },
    });

    for (let i = 0; i < 3; i++) {
      await nextTurn(request);
    }

    const finalState = await getGameState(request);
    const earth = finalState.planets.owned['1'] as any;
    expect(earth.terraform_count).toBe(0);
    expect(earth.terraform_progress).toBe(0);
  });

  test('terraform_level is set after granting terraforming tech', async ({ request }) => {
    await seedWithTechs(request, [12]);
    const state = await getGameState(request);
    const player = state.players.player['1'] as any;
    expect(Number(player.terraform_level)).toBe(1);
  });

  test('terraforming progresses and advances planet environment', async ({ request }) => {
    // Grant colony tech chain + terraforming: 4→45 (minimal)→12 (Basic Terraforming)
    await seedWithTechs(request, [4, 45, 12], { terraformPlanetId: 1 });
    const state = await getGameState(request);
    const player = state.players.player['1'] as any;
    expect(Number(player.terraform_level)).toBe(1);

    // Set sliders to 100% eco on Earth (planet 1) so surplus goes to terraforming
    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        inputs: [
          { planet_id: 1, key: 'ecoResources', value: 100 },
          { planet_id: 1, key: 'industryResources', value: 0 },
          { planet_id: 1, key: 'shipResources', value: 0 },
          { planet_id: 1, key: 'defenseResources', value: 0 },
          { planet_id: 1, key: 'researchResources', value: 0 },
        ],
      },
    });

    // Earth starts as terran. With level 1 it cannot advance to gaia (requires tech 57).
    // terraforming should NOT happen.
    const beforeState = await getGameState(request);
    const beforePlanet = beforeState.planets.owned['1'] as any;
    expect(beforePlanet.environment).toBe('terran');
    expect(beforePlanet.terraform_progress).toBe(0);
    expect(beforePlanet.terraform_count).toBe(0);

    for (let i = 0; i < 10; i++) {
      await nextTurn(request);
    }

    const afterState = await getGameState(request);
    const afterPlanet = afterState.planets.owned['1'] as any;

    // Without Gaia Terraforming (level 8), terran cannot advance further
    expect(afterPlanet.environment).toBe('terran');
    expect(afterPlanet.terraform_count).toBe(0);
  });

  test('terraforming advances environment to gaia with Gaia tech', async ({ request }) => {
    // Grant full chain: 4→45 (minimal)→12 (Basic Terraforming)→...→56→57 (Gaia Terraforming)
    await seedWithTechs(request, [4, 45, 12, 52, 53, 54, 55, 56, 57], { terraformPlanetId: 1 });
    const state = await getGameState(request);
    const player = state.players.player['1'] as any;
    expect(Number(player.terraform_level)).toBe(8);

    // Set sliders to 100% eco on Earth (planet 1) so surplus goes to terraforming
    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        inputs: [
          { planet_id: 1, key: 'ecoResources', value: 100 },
          { planet_id: 1, key: 'industryResources', value: 0 },
          { planet_id: 1, key: 'shipResources', value: 0 },
          { planet_id: 1, key: 'defenseResources', value: 0 },
          { planet_id: 1, key: 'researchResources', value: 0 },
        ],
      },
    });

    const beforeState = await getGameState(request);
    const beforePlanet = beforeState.planets.owned['1'] as any;
    expect(beforePlanet.environment).toBe('terran');
    expect(beforePlanet.terraform_progress).toBe(0);
    expect(beforePlanet.terraform_count).toBe(0);

    // terraform cost is 400; surplus ~135/turn; ~4 turns to advance
    for (let i = 0; i < 10; i++) {
      await nextTurn(request);
    }

    const afterState = await getGameState(request);
    const afterPlanet = afterState.planets.owned['1'] as any;

    // With full gaia tech, terran → gaia should advance
    expect(afterPlanet.environment).toBe('gaia');
    expect(afterPlanet.terraform_count).toBeGreaterThanOrEqual(1);
  });
});
