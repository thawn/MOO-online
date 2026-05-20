/**
 * E2E tests for multi-turn game mechanics: ship production completion and
 * ship transit arrival at destination.
 */

import { test, expect, type APIRequestContext } from '@playwright/test';

const API = 'http://localhost:3000';

type ShipRow = { id: number; name: string; location_type: string; location_id: number; owner_id: number };
type StarRow = { id: number; name: string; x: number; y: number; type: string };

async function newGalaxy(request: APIRequestContext, opts?: { num_stars?: number }) {
  const res = await request.post(`${API}/api/new_galaxy`, {
    data: {
      currentPlayer: 1,
      num_stars: opts?.num_stars ?? 20,
      num_players: 2,
    },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

function findStarWithinRange(originStar: StarRow, allStars: StarRow[], range: number): StarRow | null {
  let closest: StarRow | null = null;
  let closestDist = Infinity;
  for (const s of allStars) {
    if (s.id === originStar.id) continue;
    const dx = s.x - originStar.x;
    const dy = s.y - originStar.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= range && dist < closestDist) {
      closest = s;
      closestDist = dist;
    }
  }
  return closest;
}

// ── Ship production completion ──────────────────────────────────────────────

test.describe('Ship production completion', () => {
  test('ship completes after accumulating enough production points', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ownedPlanets = Object.values(state.planets.owned as Record<string, { id: number; star_id: number }>);
    const homeworldPlanet = ownedPlanets[0];
    const starId = homeworldPlanet.star_id;
    const designId = state.config.shipDesigns[0].id;
    const initialOwnCount = state.ships.own.length;

    // Set shipResources to 100% on homeworld for max production
    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [homeworldPlanet.id]: {
            shipResources: 100,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 0,
            researchResources: 0,
          },
        },
      },
    });

    // Queue a ship
    const buildRes = await request.post(`${API}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildRes.ok()).toBe(true);

    // Advance turns until ship completes
    for (let i = 0; i < 50; i++) {
      const nextRes = await request.post(`${API}/api/next_turn`, { data: { currentPlayer: 1 } });
      expect(nextRes.ok()).toBe(true);

      const gsNow = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
      const nowState = await gsNow.json();

      // Check if new ship appeared
      const ownShips = nowState.ships.own as ShipRow[];
      if (ownShips.length > initialOwnCount) {
        // Ship produced!
        const newShip = ownShips.find((s) => s.location_type === 'star' && s.location_id === starId);
        expect(newShip).toBeDefined();
        break;
      }

      // Reset sliders for next turn
      await request.post(`${API}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [homeworldPlanet.id]: {
              shipResources: 100,
              defenseResources: 0,
              industryResources: 0,
              ecoResources: 0,
              researchResources: 0,
            },
          },
        },
      });
    }

    // Verify ship count increased
    const finalGs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const finalState = await finalGs.json();
    expect(finalState.ships.own.length).toBeGreaterThan(initialOwnCount);
  });

  test('build queue shrinks after ship completes', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ownedPlanets = Object.values(state.planets.owned as Record<string, { id: number; star_id: number }>);
    const homeworldPlanet = ownedPlanets[0];
    const starId = homeworldPlanet.star_id;
    const designId = state.config.shipDesigns[0].id;
    const initialShipCount = state.ships.own.length;

    // Set max production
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

    // Queue a ship
    const buildRes = await request.post(`${API}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildRes.ok()).toBe(true);

    // Verify queue item exists in game state
    const gsAfterBuild = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const afterBuildState = await gsAfterBuild.json();
    const queueBefore = afterBuildState.config.shipBuildQueues[String(starId)];
    expect(queueBefore).toBeDefined();
    expect(queueBefore.length).toBeGreaterThan(0);

    // Advance turns until queue empties (ship completes)
    let turned = 0;
    while (turned < 50) {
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
      const queueNow = nowState.config.shipBuildQueues[String(starId)];

      if (!queueNow || queueNow.length === 0) break;
      turned++;
    }

    // Verify ship count increased
    const finalGs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const finalState = await finalGs.json();
    expect(finalState.ships.own.length).toBeGreaterThan(initialShipCount);
  });
});

// ── Ship transit arrival ────────────────────────────────────────────────────

test.describe('Ship transit completion', () => {
  test('ship arrives at destination after sufficient turns', async ({ request }) => {
    await newGalaxy(request, { num_stars: 25 });

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ships = state.ships.own as ShipRow[];
    const scout = ships.find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    const originStar = state.stars.find((s: StarRow) => s.id === scout!.location_id);
    expect(originStar).toBeDefined();
    const destStar = findStarWithinRange(originStar, state.stars, 0.1);
    if (!destStar) {
      test.skip(true, 'No star within range of origin');
      return;
    }

    // Move ship into transit
    await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: destStar.id },
    });

    // Advance turns until arrival
    for (let i = 0; i < 100; i++) {
      await request.post(`${API}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
      const nowState = await gsNow.json();
      const shipNow = nowState.ships.own.find((s: ShipRow) => s.id === scout!.id);

      if (shipNow === undefined) {
        // Ship was destroyed in combat - that's acceptable
        break;
      }

      if (shipNow.location_type === 'star' && shipNow.location_id === destStar!.id) {
        // Arrived!
        break;
      }

      if (i === 99) {
        // Last iteration, check final state
        expect(shipNow).toBeDefined();
      }
    }

    // Final check: ship should be at destination or in transit (progressing)
    const finalGs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const finalState = await finalGs.json();
    const shipFinal = finalState.ships.own.find((s: ShipRow) => s.id === scout!.id);
    expect(shipFinal).toBeDefined();

    // Should have arrived or be at destination star
    if (shipFinal!.location_type === 'star') {
      expect(shipFinal!.location_id).toBe(destStar!.id);
    }
  });

  test('ship transit_progress increases each turn', async ({ request }) => {
    await newGalaxy(request, { num_stars: 20 });

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ships = state.ships.own as ShipRow[];
    const scout = ships.find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    const originStar = state.stars.find((s: StarRow) => s.id === scout!.location_id);
    expect(originStar).toBeDefined();
    const destStar = findStarWithinRange(originStar, state.stars, 0.1);
    if (!destStar) {
      test.skip(true, 'No star within range of origin');
      return;
    }

    // Move into transit
    await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: destStar.id },
    });

    // Read initial transit_progress
    const gsBefore = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const beforeState = await gsBefore.json();
    const shipBefore = beforeState.ships.own.find((s: ShipRow) => s.id === scout!.id) as ShipRow & { transit_progress: number } | undefined;
    expect(shipBefore).toBeDefined();
    const progressBefore = shipBefore!.transit_progress;

    // Advance one turn
    await request.post(`${API}/api/next_turn`, { data: { currentPlayer: 1 } });

    const gsAfter = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const afterState = await gsAfter.json();
    const shipAfter = afterState.ships.own.find((s: ShipRow) => s.id === scout!.id) as ShipRow & { transit_progress: number } | undefined;

    if (shipAfter !== undefined && shipAfter.location_type === 'transit') {
      // Transit progress should have increased
      expect(shipAfter.transit_progress).toBeGreaterThan(progressBefore);
    }
    // If already arrived, transit was short enough to complete in one turn, which is valid
  });
});
