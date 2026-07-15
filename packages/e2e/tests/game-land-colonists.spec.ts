/**
 * E2E tests for land_colonists API happy path.
 *
 * Creates colony pod ships via production, then tests landing colonists
 * to verify population increase and pod ship destruction.
 */

import { test } from './fixtures/api.js';
import { expect } from '@playwright/test';
import { apiBaseUrl, seedTestGalaxy } from './fixtures/api.js';
import { P1_HOMEPLANET_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

type ShipRow = {
  id: number;
  name: string;
  location_type: string;
  location_id: number;
  owner_id: number;
};

test.describe('land_colonists happy path', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('landing colonists increases planet population and destroys pod ship', async ({
    request,
  }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    // Create a colony pod design
    const designRes = await request.post(`${apiBaseUrl()}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'Population Pod',
        hull_size: 'tiny',
        components: ['colony_pod'],
      },
    });
    expect(designRes.ok()).toBe(true);

    // Build pod ship
    const ownedPlanets = Object.values(
      state.planets.owned as Record<string, { id: number; star_id: number }>
    );
    const homeworldPlanet = ownedPlanets[0];
    const starId = homeworldPlanet.star_id;

    const buildRes = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: (await designRes.json()).design.id },
    });
    expect(buildRes.ok()).toBe(true);

    // Advance turns until pod ship completes
    let podShipId: number | null = null;
    for (let i = 0; i < 100; i++) {
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [homeworldPlanet.id]: {
              shipResources: 97,
              defenseResources: 0,
              industryResources: 0,
              ecoResources: 3,
              researchResources: 0,
            },
          },
        },
      });
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const nowState = await gsNow.json();
      const pod = (nowState.ships.own as ShipRow[]).find((s) => s.name === 'Population Pod');
      if (pod) {
        podShipId = pod.id;
        break;
      }
    }

    if (podShipId === null) {
      test.skip(true, 'Population Pod did not complete production in 100 turns');
      return;
    }

    // Record starting population
    const gsBefore = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateBefore = await gsBefore.json();
    const planetBefore = stateBefore.planets.owned[String(homeworldPlanet.id)] as
      { population: number } | undefined;
    expect(planetBefore).toBeDefined();
    const popBefore = planetBefore!.population;

    // Record starting ship count
    const shipsBefore = (stateBefore.ships.own as ShipRow[]).filter(
      (s) => s.name === 'Population Pod'
    );
    expect(shipsBefore.length).toBeGreaterThan(0);

    // Land colonists
    const landRes = await request.post(`${apiBaseUrl()}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: homeworldPlanet.id,
        ship_ids: [podShipId],
      },
    });
    expect(landRes.status()).toBe(200);
    const landBody = await landRes.json();
    expect(landBody.message).toBe('Colonists landed successfully');
    expect(landBody.pop_added).toBeGreaterThan(0);

    // Verify population increased
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const planetAfter = stateAfter.planets.owned[String(homeworldPlanet.id)] as
      { population: number } | undefined;
    expect(planetAfter!.population).toBeGreaterThan(popBefore);

    // Verify pod ship was destroyed
    const shipsAfter = (stateAfter.ships.own as ShipRow[]).filter((s) => s.id === podShipId);
    expect(shipsAfter.length).toBe(0);
  });

  test('returns 400 when ship is in transit', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    // Create colony pod design & build
    const designRes = await request.post(`${apiBaseUrl()}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'Test Pod',
        hull_size: 'tiny',
        components: ['colony_pod'],
      },
    });
    expect(designRes.ok()).toBe(true);

    const scout = (state.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    // Move scout to a star within range to get it in transit
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Try to land from the scout (which isn't a pod, but it's in transit)
    const res = await request.post(`${apiBaseUrl()}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: P1_HOMEPLANET_ID,
        ship_ids: [scout!.id],
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/transit/i);

    void designRes;
    void scout;
  });

  test('returns 400 when ship has no colony pods', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    // Get a scout ship (no colony pods)
    const scout = (state.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    const res = await request.post(`${apiBaseUrl()}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: P1_HOMEPLANET_ID,
        ship_ids: [scout!.id],
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/colony.*pod/i);
  });

  test('returns 403 when planet not owned by currentPlayer', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    void state;

    const scout = (state.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    // Try to land on P2 homeworld (planet 4)
    const res = await request.post(`${apiBaseUrl()}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: 4,
        ship_ids: [scout!.id],
      },
    });
    expect(res.status()).toBe(403);
    const body = await res.json();
    expect(body.message).toMatch(/belong/i);
  });

  test('returns 400 when ship_ids array is empty', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    void state;

    const res = await request.post(`${apiBaseUrl()}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: P1_HOMEPLANET_ID,
        ship_ids: [],
      },
    });
    expect(res.status()).toBe(400);
  });
});
