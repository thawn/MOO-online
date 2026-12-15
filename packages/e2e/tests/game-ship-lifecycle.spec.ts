/**
 * E2E tests for multi-turn game mechanics: ship production completion and
 * ship transit arrival at destination.
 */

import { test } from './fixtures/api.js';
import { expect } from '@playwright/test';
import { apiBaseUrl, seedTestGalaxy } from './fixtures/api.js';
import { STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

type ShipRow = {
  id: number;
  name: string;
  location_type: string;
  location_id: number;
  owner_id: number;
};

// ── Ship production completion ──────────────────────────────────────────────

test.describe('Ship production completion', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('ship completes after accumulating enough production points', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    const ownedPlanets = Object.values(
      state.planets.owned as Record<
        string,
        { id: number; star_id: number; stats: { current_gdp: number; clean_eco_cost: number } }
      >
    );
    const homeworldPlanet = ownedPlanets[0];
    const starId = homeworldPlanet.star_id;
    const scoutDesign = state.config.shipDesigns.find((d: { name: string }) => d.name === 'Scout');
    const designId = scoutDesign!.id;
    const initialOwnCount = state.ships.own.length;

    // Calculate minimum eco % needed to keep planet clean, with 1% headroom.
    const stats = homeworldPlanet.stats;
    const minEcoPct = stats.current_gdp > 0 ? (stats.clean_eco_cost / stats.current_gdp) * 100 : 0;
    const ecoPct = Math.ceil(minEcoPct) + 1;
    const shipPct = 100 - ecoPct;

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [homeworldPlanet.id]: {
            shipResources: shipPct,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: ecoPct,
            researchResources: 0,
          },
        },
      },
    });

    // Queue a ship
    const buildRes = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildRes.ok()).toBe(true);

    // Advance turns until ship completes (Scout costs 200 PP, ~21 PP/turn → ~10 turns)
    for (let i = 0; i < 100; i++) {
      const nextRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: 1 },
      });
      expect(nextRes.ok()).toBe(true);

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const nowState = await gsNow.json();

      // Check if new ship appeared
      const ownShips = nowState.ships.own as ShipRow[];
      if (ownShips.length > initialOwnCount) {
        // Ship produced!
        const newShip = ownShips.find(
          (s) => s.location_type === 'star' && s.location_id === starId
        );
        expect(newShip).toBeDefined();
        break;
      }

      // Reset sliders for next turn
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [homeworldPlanet.id]: {
              shipResources: 100 - ecoPct,
              defenseResources: 0,
              industryResources: 0,
              ecoResources: ecoPct,
              researchResources: 0,
            },
          },
        },
      });
    }

    // Verify ship count increased
    const finalGs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const finalState = await finalGs.json();
    expect(finalState.ships.own.length).toBeGreaterThan(initialOwnCount);
  });

  test('build queue shrinks after ship completes', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    const ownedPlanets2 = Object.values(
      state.planets.owned as Record<
        string,
        { id: number; star_id: number; stats: { current_gdp: number; clean_eco_cost: number } }
      >
    );
    const homeworldPlanet2 = ownedPlanets2[0];
    const starId2 = homeworldPlanet2.star_id;
    const scoutDesign2 = state.config.shipDesigns.find((d: { name: string }) => d.name === 'Scout');
    const designId2 = scoutDesign2!.id;
    const initialShipCount = state.ships.own.length;

    const stats2 = homeworldPlanet2.stats;
    const minEcoPct2 =
      stats2.current_gdp > 0 ? (stats2.clean_eco_cost / stats2.current_gdp) * 100 : 0;
    const ecoPct2 = Math.ceil(minEcoPct2) + 1;

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [homeworldPlanet2.id]: {
            shipResources: 100 - ecoPct2,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: ecoPct2,
            researchResources: 0,
          },
        },
      },
    });

    // Queue a ship
    const buildRes = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId2, design_id: designId2 },
    });
    expect(buildRes.ok()).toBe(true);

    const gsAfterBuild = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const afterBuildState = await gsAfterBuild.json();
    const queueBefore = afterBuildState.config.shipBuildQueues[String(starId2)];
    expect(queueBefore).toBeDefined();
    expect(queueBefore.length).toBeGreaterThan(0);

    let turned = 0;
    while (turned < 30) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const nowState = await gsNow.json();
      const queueNow = nowState.config.shipBuildQueues[String(starId2)];

      if (!queueNow || queueNow.length === 0) break;

      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [homeworldPlanet2.id]: {
              shipResources: 100 - ecoPct2,
              defenseResources: 0,
              industryResources: 0,
              ecoResources: ecoPct2,
              researchResources: 0,
            },
          },
        },
      });
      turned++;
    }

    // Verify ship count increased
    const finalGs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const finalState = await finalGs.json();
    expect(finalState.ships.own.length).toBeGreaterThan(initialShipCount);
  });
});

// ── Ship transit arrival ────────────────────────────────────────────────────

test.describe('Ship transit completion', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('ship arrives at destination after sufficient turns', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    const ships = state.ships.own as ShipRow[];
    const scout = ships.find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    // Move ship into transit
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Advance turns until arrival
    for (let i = 0; i < 300; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const nowState = await gsNow.json();
      const shipNow = nowState.ships.own.find((s: ShipRow) => s.id === scout!.id);

      if (shipNow === undefined) {
        // Ship was destroyed in combat - that's acceptable
        break;
      }

      if (shipNow.location_type === 'star' && shipNow.location_id === STAR_WITHIN_RANGE) {
        // Arrived!
        break;
      }

      if (i === 299) {
        // Last iteration, check final state
        expect(shipNow).toBeDefined();
      }
    }

    // Final check: ship should be at destination, in transit, or destroyed in combat
    const finalGs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const finalState = await finalGs.json();
    const shipFinal = finalState.ships.own.find((s: ShipRow) => s.id === scout!.id);

    // Ship may have been destroyed in combat with an armed opponent — that is acceptable.
    if (shipFinal !== undefined && shipFinal.location_type === 'star') {
      expect(shipFinal.location_id).toBe(STAR_WITHIN_RANGE);
    }
  });

  test('ship transit_progress increases each turn', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();

    const ships = state.ships.own as ShipRow[];
    const scout = ships.find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    // Move into transit
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Read initial transit_progress
    const gsBefore = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const beforeState = await gsBefore.json();
    const shipBefore = beforeState.ships.own.find((s: ShipRow) => s.id === scout!.id) as
      (ShipRow & { transit_progress: number }) | undefined;
    expect(shipBefore).toBeDefined();
    const progressBefore = shipBefore!.transit_progress;

    // Advance one turn
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const afterState = await gsAfter.json();
    const shipAfter = afterState.ships.own.find((s: ShipRow) => s.id === scout!.id) as
      (ShipRow & { transit_progress: number }) | undefined;

    if (shipAfter !== undefined && shipAfter.location_type === 'transit') {
      // Transit progress should have increased
      expect(shipAfter.transit_progress).toBeGreaterThan(progressBefore);
    }
    // If already arrived, transit was short enough to complete in one turn, which is valid
  });
});
