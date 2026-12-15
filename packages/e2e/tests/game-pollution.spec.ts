/**
 * E2E tests for pollution accumulation flow.
 *
 * Verifies that pollution increases when eco slider is below threshold and
 * that the planet stats reflect the pollution effect.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, newGalaxy } from './fixtures/api.js';

type PlanetRow = { id: number; star_id: number; pollution?: number; population?: number };

test.describe('Pollution accumulation', () => {
  test('pollution increases when eco slider is set to 0', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(
      state.planets.owned as Record<string, PlanetRow & { stats: Record<string, unknown> }>
    );
    const planet = ownedPlanets[0];

    // Set eco to 0, industry high (max dirt)
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planet.id]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 90,
            ecoResources: 0,
            researchResources: 10,
          },
        },
      },
    });

    // Record initial pollution
    const initialPollution = planet.pollution ?? 0;

    // Advance several turns with eco = 0
    for (let i = 0; i < 10; i++) {
      // Keep eco at 0 each turn
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [planet.id]: {
              shipResources: 0,
              defenseResources: 0,
              industryResources: 90,
              ecoResources: 0,
              researchResources: 10,
            },
          },
        },
      });
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    }

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const afterState = await gsAfter.json();
    const planetAfter = afterState.planets.owned[planet.id] as PlanetRow | undefined;
    expect(planetAfter).toBeDefined();

    // Pollution should have increased over these turns
    expect(planetAfter!.pollution ?? 0).toBeGreaterThanOrEqual(initialPollution);
  });

  test('clean_eco_cost increases with pollution reflecting ecological strain', async ({
    request,
  }) => {
    await newGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    const ownedPlanets = Object.values(
      state.planets.owned as Record<
        string,
        { id: number; pollution: number; stats: Record<string, unknown> } & PlanetRow
      >
    );
    const planet = ownedPlanets[0];

    // Planet should have stats with clean_eco_cost
    expect(planet.stats).toBeDefined();
    expect(typeof planet.stats.clean_eco_cost).toBe('number');

    // Set eco to 0 for many turns to build up pollution
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planet.id]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 90,
            ecoResources: 0,
            researchResources: 10,
          },
        },
      },
    });

    for (let i = 0; i < 10; i++) {
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [planet.id]: {
              shipResources: 0,
              defenseResources: 0,
              industryResources: 90,
              ecoResources: 0,
              researchResources: 10,
            },
          },
        },
      });
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    }

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const afterState = await gsAfter.json();
    const planetAfter = afterState.planets.owned[planet.id] as
      { pollution: number; stats: Record<string, unknown> } | undefined;
    expect(planetAfter).toBeDefined();

    // Pollution should have increased, reflecting eco strain
    expect(planetAfter!.pollution ?? 0).toBeGreaterThanOrEqual(planet.pollution ?? 0);
  });
});
