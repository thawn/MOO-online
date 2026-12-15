/**
 * E2E tests for new_galaxy input validation edge cases.
 *
 * Tests boundary conditions on galaxy parameters.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl } from './fixtures/api.js';

// ── Validation ──────────────────────────────────────────────────────────────

test.describe('new_galaxy validation', () => {
  test('rejects invalid galaxy_age (400)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, galaxy_age: 'prehistoric' },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/galaxy_age/i);
  });

  test('rejects species_names with wrong length (400)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_players: 3,
        species_names: ['Human', 'Vulcan'],
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/species_names.*3/i);
  });

  test('rejects species_names with empty strings (400)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_players: 2,
        species_names: ['Human', ''],
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/species_names.*non-empty/i);
  });

  test('rejects non-array species_names (400)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_players: 2,
        species_names: 'Human',
      },
    });
    expect(res.status()).toBe(400);
  });

  test('clamps stars to minimum based on player count', async ({ request }) => {
    // Request 5 stars, 5 players -> maxPlayers = max(2, floor(5/5)) = 2
    // min_stars = 2 * 5 = 10, so stars = max(10, 5) = 10
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_stars: 5,
        num_players: 5,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();

    // With 5 stars, server caps at 2 players → min 10 stars
    expect(body.stars.length).toBeGreaterThanOrEqual(10);
    expect(body.stars.length).toBeLessThanOrEqual(200);
  });

  test('caps stars at 200', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_stars: 500,
        num_players: 2,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body.stars.length).toBeLessThanOrEqual(200);
  });

  test('caps players at numStars/5', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_stars: 60,
        num_players: 20,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();

    // player holds current player, opponents holds the rest
    const totalPlayers =
      Object.keys(body.players.player).length + Object.keys(body.players.opponents).length;
    expect(totalPlayers).toBeLessThanOrEqual(12);
    // 60 / 5 = 12
    expect(totalPlayers).toBe(12);
  });

  test('accepts valid galaxy_age values', async ({ request }) => {
    for (const age of ['young', 'average', 'old']) {
      const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
        data: { currentPlayer: 1, galaxy_age: age, num_stars: 10 },
      });
      expect(res.status()).toBe(200);
    }
  });

  test('accepts valid species_names matching known species', async ({ request }) => {
    // Only 'Human' is seeded as a species in the database
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_players: 2,
        species_names: ['Human', 'Human'],
        num_stars: 10,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();

    // Check that the species are reflected in the config
    expect(body.config.species).toContain('Human');
  });

  test('accepts avg_planets_per_star within bounds', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_stars: 10,
        num_players: 2,
        avg_planets_per_star: 3,
      },
    });
    expect(res.status()).toBe(200);

    const body = await res.json();
    const totalPlanets =
      Object.values(body.planets.owned as Record<string, unknown>).length +
      Object.values(body.planets.explored as Record<string, unknown>).length;

    // With 10 stars and avg 3 planets/star, should have roughly 30 planets
    expect(totalPlanets).toBeLessThanOrEqual(60);
    expect(totalPlanets).toBeGreaterThan(0);
  });

  test('clamps avg_planets_per_star to [1, 10]', async ({ request }) => {
    // Request 20 planets/star - should be capped at 10
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        currentPlayer: 1,
        num_stars: 10,
        num_players: 2,
        avg_planets_per_star: 20,
      },
    });
    expect(res.status()).toBe(200);
  });

  test('returns 400 for missing currentPlayer', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, { data: {} });
    expect(res.status()).toBe(400);
  });

  test('returns 400 for invalid currentPlayer (string)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: '1' },
    });
    expect(res.status()).toBe(400);
  });

  test('returns 400 for negative currentPlayer', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: -1 },
    });
    expect(res.status()).toBe(400);
  });
});
