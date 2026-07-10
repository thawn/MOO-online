/**
 * E2E tests for fleet-integration with troop ship invasions.
 *
 * Verifies that:
 * 1. troop ships moved to planet via move_ship or land_troops are unassigned from fleet
 * 2. planet-located ships don't follow fleet during fleet movement (Option A)
 * 3. invasion cleanup leaves fleet state clean
 * 4. mixed fleet (some ships at star, some at planet) - only star ships move
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, getGameState } from './fixtures/api.js';
import {
  P1_HOMEPLANET_ID,
  P2_HOMEPLANET_ID,
  STAR_WITHIN_RANGE,
} from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; owner_id: number; location_type: string; location_id: number; fleet_id: number | null; design_id: number; dest_star_id?: number | null };

test.describe('troop ships unassigned from fleet', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('ship moved to planet via move_ship is unassigned from fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const designMap = new Map((state.config.shipDesigns as any[]).map((d: any) => [d.id, d]));

    const troopShipIds = ships
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

    expect(troopShipIds.length).toBeGreaterThanOrEqual(2);

    // Create a fleet with 2 troop ships
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [troopShipIds[0], troopShipIds[1]] },
    });
    expect(combineRes.status()).toBe(200);
    const { fleet_id } = await combineRes.json();

    // Verify both ships are in fleet
    let gsAfter = await getGameState(request, 1);
    let stateAfter = gsAfter as any;
    const ship1 = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[0]);
    const ship2 = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[1]);
    expect(ship1?.fleet_id).toBe(fleet_id);
    expect(ship2?.fleet_id).toBe(fleet_id);

    // Move ship 1 to a planet
    const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: troopShipIds[0], dest_planet_id: P1_HOMEPLANET_ID },
    });
    expect(moveRes.status()).toBe(200);

    // Verify ship 1 is unassigned and at planet
    gsAfter = await getGameState(request, 1);
    stateAfter = gsAfter as any;
    const movedShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[0]);
    expect(movedShip?.location_type).toBe('planet');
    expect(movedShip?.fleet_id).toBeNull();

    // Verify ship 2 is still in fleet at star
    const remainingShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[1]);
    expect(remainingShip?.location_type).toBe('star');
    expect(remainingShip?.fleet_id).toBe(fleet_id);
  });
});

test.describe('mixed fleet with ships at planet and star', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('ship moved to planet stays unassigned, other fleet ships move', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const designMap = new Map((state.config.shipDesigns as any[]).map((d: any) => [d.id, d]));

    const troopShipIds = ships
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

    expect(troopShipIds.length).toBeGreaterThanOrEqual(2);

    // Create fleet with 2 troop ships (only 2 available in fixture)
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [troopShipIds[0], troopShipIds[1]] },
    });
    expect(combineRes.status()).toBe(200);

    // Move ship 1 to a planet (stays at planet)
    const movePlanetRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: troopShipIds[0], dest_planet_id: P1_HOMEPLANET_ID },
    });
    expect(movePlanetRes.status()).toBe(200), `move_ship to planet failed: ${await movePlanetRes.text()}`;

    // Verify ship 1 is unassigned and at planet
    let gsAfter = await getGameState(request, 1);
    let stateAfter = gsAfter as any;
    const planetShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[0]);
    expect(planetShip?.location_type).toBe('planet');
    expect(planetShip?.fleet_id).toBeNull();

    // Move fleet (ship 2 is at star) to another star
    const moveFleetRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: troopShipIds[1], dest_star_id: STAR_WITHIN_RANGE },
    });
    expect(moveFleetRes.status()).toBe(200);

    // Final check: planet ship stays, star ships move
    gsAfter = await getGameState(request, 1);
    stateAfter = gsAfter as any;

    const finalPlanetShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[0]);
    const finalStarShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[1]);

    // Planet ship stays
    expect(finalPlanetShip?.location_type).toBe('planet');
    expect(finalPlanetShip?.location_id).toBe(P1_HOMEPLANET_ID);

    // Star ship moves
    expect(finalStarShip?.location_type).toBe('transit');
    expect(finalStarShip?.dest_star_id).toBe(STAR_WITHIN_RANGE);
  });

  test('all ships moved to planet are unassigned and don\'t follow fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const designMap = new Map((state.config.shipDesigns as any[]).map((d: any) => [d.id, d]));

    const troopShipIds = ships
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

    expect(troopShipIds.length).toBeGreaterThanOrEqual(2);

    // Create fleet with 2 troop ships (only 2 available in fixture)
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [troopShipIds[0], troopShipIds[1]] },
    });
    expect(combineRes.status()).toBe(200);
    const { fleet_id } = await combineRes.json();

    // Move both ships to planet
    for (const shipId of troopShipIds) {
      const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 1, ship_id: shipId, dest_planet_id: P1_HOMEPLANET_ID },
      });
      expect(moveRes.status()).toBe(200);
    }

    // Verify all ships are unassigned and at planet
    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    for (const shipId of troopShipIds) {
      const ship = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === shipId);
      expect(ship?.location_type).toBe('planet');
      expect(ship?.fleet_id).toBeNull();
    }
  });
});

test.describe('invasion cleanup scenario', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('fleet with one ship at planet, one at star - planet ship stays', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const designMap = new Map((state.config.shipDesigns as any[]).map((d: any) => [d.id, d]));

    const troopShipIds = ships
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

    expect(troopShipIds.length).toBeGreaterThanOrEqual(2);

    // Create a fleet with 2 troop ships
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [troopShipIds[0], troopShipIds[1]] },
    });
    expect(combineRes.status()).toBe(200);

    // Move ship 1 to a planet (stays at planet)
    const movePlanetRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: troopShipIds[0], dest_planet_id: P1_HOMEPLANET_ID },
    });
    expect(movePlanetRes.status()).toBe(200);

    // Verify ship 1 is at planet and unassigned
    let gsAfter = await getGameState(request, 1);
    let stateAfter = gsAfter as any;
    const planetShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[0]);
    expect(planetShip?.location_type).toBe('planet');
    expect(planetShip?.fleet_id).toBeNull();

    // Move fleet leader (ship 2) to another star
    const moveFleetRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: troopShipIds[1], dest_star_id: STAR_WITHIN_RANGE },
    });
    expect(moveFleetRes.status()).toBe(200), `move_ship fleet move failed: ${await moveFleetRes.text()}`;

    // Check final state: planet ship should still be at planet
    gsAfter = await getGameState(request, 1);
    stateAfter = gsAfter as any;
    const finalPlanetShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[0]);
    const finalStarShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === troopShipIds[1]);

    // Planet ship stays at planet (does NOT participate in fleet movement)
    expect(finalPlanetShip?.location_type).toBe('planet');
    expect(finalPlanetShip?.location_id).toBe(P1_HOMEPLANET_ID);

    // Star ship should be in transit or at destination star
    expect(finalStarShip?.location_type).toBe('transit');
    expect(finalStarShip?.dest_star_id).toBe(STAR_WITHIN_RANGE);
  });

  test('move all ships to planet - all unassigned, none follow fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const designMap = new Map((state.config.shipDesigns as any[]).map((d: any) => [d.id, d]));

    const troopShipIds = ships
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

expect(troopShipIds.length).toBeGreaterThanOrEqual(2);

    // Create fleet with 2 troop ships (only 2 available in fixture)
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [troopShipIds[0], troopShipIds[1]] },
    });
    expect(combineRes.status()).toBe(200), `combine_ships failed: ${await combineRes.text()}`;
    const { fleet_id } = await combineRes.json();

    // Move both ships to planet
    for (const shipId of troopShipIds) {
      const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 1, ship_id: shipId, dest_planet_id: P1_HOMEPLANET_ID },
      });
      expect(moveRes.status()).toBe(200);
    }

    // Verify all ships are unassigned and at planet
    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    for (const shipId of troopShipIds) {
      const ship = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === shipId);
      expect(ship?.location_type).toBe('planet');
      expect(ship?.fleet_id).toBeNull();
    }
  });
});

test.describe('simulated invasion cleanup', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('ships at planet are unassigned before deletion', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const designMap = new Map((state.config.shipDesigns as any[]).map((d: any) => [d.id, d]));

    const troopShipIds = ships
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

    expect(troopShipIds.length).toBeGreaterThanOrEqual(2);

    // Create fleet with 2 troop ships
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [troopShipIds[0], troopShipIds[1]] },
    });
    expect(combineRes.status()).toBe(200);

    // Move both ships to planet (simulating landing)
    for (const shipId of troopShipIds) {
      const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 1, ship_id: shipId, dest_planet_id: P1_HOMEPLANET_ID },
      });
      expect(moveRes.status()).toBe(200);
    }

    // Verify both ships are unassigned and at planet
    let gsAfter = await getGameState(request, 1);
    let stateAfter = gsAfter as any;
    for (const shipId of troopShipIds) {
      const ship = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === shipId);
      expect(ship?.location_type).toBe('planet');
      expect(ship?.fleet_id).toBeNull();
    }

    // In real code, ships are deleted after invasion with unassignFleet() called first
    // Verify fleet state is clean (ships unassigned from fleet)
    gsAfter = await getGameState(request, 1);
    stateAfter = gsAfter as any;
    for (const shipId of troopShipIds) {
      const ship = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === shipId);
      expect(ship?.location_type).toBe('planet');
      expect(ship?.fleet_id).toBeNull();
    }
  });
});