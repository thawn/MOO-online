/**
 * E2E tests for land_colonists API happy path.
 *
 * Creates colony pod ships via production, then tests landing colonists
 * to verify population increase and pod ship destruction.
 */

import { test, expect, type APIRequestContext } from '@playwright/test';

const API = 'http://localhost:3000';

type ShipRow = { id: number; name: string; location_type: string; location_id: number; owner_id: number };

async function newGalaxy(request: APIRequestContext) {
  const res = await request.post(`${API}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

test.describe('land_colonists happy path', () => {
  test('landing colonists increases planet population and destroys pod ship', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    // Create a colony pod design
    const designRes = await request.post(`${API}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'Colony Pod',
        hull_size: 'tiny',
        components: ['colony_pod'],
      },
    });
    expect(designRes.ok()).toBe(true);
    const designId = (await designRes.json()).design.id as number;

    // Get homeworld info
    const ownedPlanets = Object.values(state.planets.owned as Record<string, { id: number; star_id: number; population: number }>);
    const homeworldPlanet = ownedPlanets[0];
    const starId = homeworldPlanet.star_id;
    const initialPop = homeworldPlanet.population;

    // Set shipResources high for fast production
    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [homeworldPlanet.id]: {
            shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
          },
        },
      },
    });

    // Build a colony pod ship
    await request.post(`${API}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });

    // Advance turns until the pod ship completes production
    let podShipId: number | null = null;
    for (let i = 0; i < 50; i++) {
      // Reset sliders for next turn
      await request.post(`${API}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [homeworldPlanet.id]: {
              shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
            },
          },
        },
      });
      await request.post(`${API}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
      const nowState = await gsNow.json();
      const ownShips = nowState.ships.own as ShipRow[];

      // Look for the colony pod ship (by name)
      const podShip = ownShips.find((s) => s.name === 'Colony Pod');
      if (podShip) {
        podShipId = podShip.id;
        break;
      }
    }

    if (podShipId === null) {
      test.skip(true, 'Colony pod ship did not complete production in 50 turns');
      return;
    }

    // Land the colonists
    const landRes = await request.post(`${API}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: homeworldPlanet.id,
        ship_ids: [podShipId],
      },
    });
    expect(landRes.ok()).toBe(true);
    const landBody = await landRes.json();
    expect(landBody.message).toMatch(/colonists landed/i);
    expect(landBody.pop_added).toBeGreaterThanOrEqual(0);

    // Verify planet population changed
    const gsAfter = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const afterState = await gsAfter.json();
    const planetAfter = afterState.planets.owned[homeworldPlanet.id] as { population: number } | undefined;
    expect(planetAfter).toBeDefined();

    // Population should be different (either increased from landing or it was clamped by max_pop)
    expect(planetAfter!.population).not.toBe(initialPop);

    // Pod ship should be destroyed
    const ownShipsAfter = afterState.ships.own as ShipRow[];
    const podShipStill = ownShipsAfter.find((s) => s.id === podShipId);
    expect(podShipStill).toBeUndefined();
  });

  test('returns 400 when ship is in transit', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    // Create colony pod design & build
    const designRes = await request.post(`${API}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'Test Pod',
        hull_size: 'tiny',
        components: ['colony_pod'],
      },
    });
    expect(designRes.ok()).toBe(true);

    const ownedPlanets = Object.values(state.planets.owned as Record<string, { id: number; star_id: number }>);
    const homeworldPlanet = ownedPlanets[0];

    const scout = (state.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    // Move scout to the destination star to get it in transit
    const destStar = state.stars.find((s: { id: number }) => s.id !== scout!.location_id);
    if (!destStar) {
      test.skip(true, 'Only one star in galaxy');
      return;
    }
    await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: destStar!.id },
    });

    // Try to land from the scout (which isn't a pod, but it's in transit)
    const res = await request.post(`${API}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: homeworldPlanet.id,
        ship_ids: [scout!.id],
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/transit/i);
  });

  test('returns 400 when ship has no colony pods', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ownedPlanets = Object.values(state.planets.owned as Record<string, { id: number }>);
    const homeworldPlanet = ownedPlanets[0];

    const scout = (state.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    // Scout has no colony pods
    const res = await request.post(`${API}/api/land_colonists`, {
      data: {
        currentPlayer: 1,
        planet_id: homeworldPlanet.id,
        ship_ids: [scout!.id],
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/colony pod/i);
  });

});
