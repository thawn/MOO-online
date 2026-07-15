/**
 * E2E tests for fleet management API endpoints.
 *
 * Exercises combine_ships, disband_fleet, remove_from_fleet, fleet_rename,
 * and empty-fleet auto-cleanup during next_turn.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, nextTurn, getGameState } from './fixtures/api.js';
import { STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

type ShipRow = {
  id: number;
  name: string;
  owner_id: number;
  location_type: string;
  location_id: number;
  fleet_id: number | null;
};
type FleetRow = { id: number; name: string; owner_id: number };

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

// ── POST /api/combine_ships ──────────────────────────────────────────────

test.describe('POST /api/combine_ships', () => {
  test('combines two owned ships into a fleet', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ships = (state as any).ships.own as ShipRow[];
    const shipIds = ships.map((s) => s.id);
    expect(ships.length).toBeGreaterThanOrEqual(2);

    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [shipIds[0], shipIds[1]] },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect((body as any).message).toBe('Ships combined into fleet');
    const fleetId = (body as any).fleet_id as number;
    expect(fleetId).toBeGreaterThan(0);

    // Verify ships now belong to the fleet
    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const shipsAfter = stateAfter.ships.own as ShipRow[];
    const fleet = stateAfter.config.fleets as FleetRow[];

    expect(fleet.length).toBe(1);
    expect(fleet[0].owner_id).toBe(1);
    expect(fleet[0].name).toMatch(/^Fleet /);

    for (const sid of [shipIds[0], shipIds[1]]) {
      const ship = shipsAfter.find((s) => s.id === sid);
      expect(ship?.fleet_id).toBe(fleetId);
    }
  });

  test('rejects with only 1 ship_id (needs at least 2)', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const shipId = (state.ships.own as ShipRow[])[0].id;

    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [shipId] },
    });
    expect(res.status()).toBe(400);
  });

  test('rejects when currentPlayer is missing', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: null, ship_ids: [ships[0].id, ships[1].id] },
    });
    expect(res.status()).toBe(400);
  });

  test('rejects combining ships owned by different players (403)', async ({ request }) => {
    const gs1 = await getGameState(request, 1);
    const state1 = gs1 as any;
    const p1ShipId = (state1.ships.own as ShipRow[])[0].id;

    const gs2 = await getGameState(request, 2);
    const state2 = gs2 as any;
    const p2ShipId = (state2.ships.own as ShipRow[])[0].id;

    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [p1ShipId, p2ShipId] },
    });
    expect(res.status()).toBe(403);
  });

  test('rejects non-existent ship_id (404)', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const shipId = (state.ships.own as ShipRow[])[0].id;

    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [shipId, 99999] },
    });
    expect(res.status()).toBe(404);
  });
});

// ── POST /api/disband_fleet ─────────────────────────────────────────────

test.describe('POST /api/disband_fleet', () => {
  test('disbands a fleet and removes all ships from it', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await combineRes.json();

    const disbandRes = await request.post(`${apiBaseUrl()}/api/disband_fleet`, {
      data: { currentPlayer: 1, fleet_id },
    });
    expect(disbandRes.status()).toBe(200);
    expect((await disbandRes.json()).message).toBe('Fleet disbanded');

    // Verify: fleet is gone, ships have null fleet_id
    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    expect((stateAfter.config.fleets as FleetRow[]).length).toBe(0);
    for (const s of stateAfter.ships.own as ShipRow[]) {
      expect(s.fleet_id).toBeNull();
    }
  });

  test('rejects disbanding enemy fleet (403)', async ({ request }) => {
    const gs1 = await getGameState(request, 1);
    const state1 = gs1 as any;
    const p1Ships = state1.ships.own as ShipRow[];
    const r1 = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [p1Ships[0].id, p1Ships[1].id] },
    });
    const { fleet_id } = await r1.json();

    const res = await request.post(`${apiBaseUrl()}/api/disband_fleet`, {
      data: { currentPlayer: 2, fleet_id },
    });
    expect(res.status()).toBe(403);
  });

  test('rejects non-existent fleet (404)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/disband_fleet`, {
      data: { currentPlayer: 1, fleet_id: 99999 },
    });
    expect(res.status()).toBe(404);
  });

  test('rejects missing fleet_id (400)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/disband_fleet`, {
      data: { currentPlayer: 1 },
    });
    expect(res.status()).toBe(400);
  });
});

// ── POST /api/remove_from_fleet ──────────────────────────────────────────

test.describe('POST /api/remove_from_fleet', () => {
  test('removes a single ship from its fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    const removeRes = await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: ships[0].id },
    });
    expect(removeRes.status()).toBe(200);
    expect((await removeRes.json()).message).toBe('Ship removed from fleet');

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleets = stateAfter.config.fleets as FleetRow[];
    expect(fleets.length).toBe(1);

    const removedShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === ships[0].id);
    expect(removedShip?.fleet_id).toBeNull();

    const remainingShip = (stateAfter.ships.own as ShipRow[]).find((s) => s.id === ships[1].id);
    expect(remainingShip?.fleet_id).toBe(fleets[0].id);
  });

  test('rejects removing ship not in a fleet (400)', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const shipId = (state.ships.own as ShipRow[])[0].id;

    const res = await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.status()).toBe(400);
  });

  test('rejects removing ship owned by another player (403)', async ({ request }) => {
    const gs2 = await getGameState(request, 2);
    const state2 = gs2 as any;
    const p2ShipId = (state2.ships.own as ShipRow[])[0].id;

    const res = await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: p2ShipId },
    });
    expect(res.status()).toBe(403);
  });

  test('rejects non-existent ship (404)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: 99999 },
    });
    expect(res.status()).toBe(404);
  });

  test('fleet persists after removing one ship', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: ships[0].id },
    });

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleet = (stateAfter.config.fleets as FleetRow[]).find((f: FleetRow) => f.id === fleet_id);
    expect(fleet).toBeDefined();
    const fleetShips = (stateAfter.ships.own as ShipRow[]).filter(
      (s: ShipRow) => s.fleet_id === fleet_id
    );
    expect(fleetShips.length).toBe(1);
  });
});

// ── POST /api/fleet_rename ───────────────────────────────────────────────

test.describe('POST /api/fleet_rename', () => {
  test('renames a fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    const renameRes = await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 1, fleet_id, name: 'Grand Fleet' },
    });
    expect(renameRes.status()).toBe(200);
    expect((await renameRes.json()).message).toBe('Fleet renamed');

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleet = (stateAfter.config.fleets as FleetRow[]).find((f: FleetRow) => f.id === fleet_id);
    expect(fleet?.name).toBe('Grand Fleet');
  });

  test('rejects renaming enemy fleet (403)', async ({ request }) => {
    const gs1 = await getGameState(request, 1);
    const state1 = gs1 as any;
    const p1Ships = state1.ships.own as ShipRow[];
    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [p1Ships[0].id, p1Ships[1].id] },
    });
    const { fleet_id } = await r.json();

    const res = await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 2, fleet_id, name: 'My Fleet' },
    });
    expect(res.status()).toBe(403);
  });

  test('rejects non-existent fleet (404)', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 1, fleet_id: 99999, name: 'X' },
    });
    expect(res.status()).toBe(404);
  });

  test('rejects empty name (400)', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    const res = await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 1, fleet_id, name: '   ' },
    });
    expect(res.status()).toBe(400);
  });

  test('trims whitespace from name', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 1, fleet_id, name: '  Trimmed Fleet  ' },
    });

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleet = (stateAfter.config.fleets as FleetRow[]).find((f: FleetRow) => f.id === fleet_id);
    expect(fleet?.name).toBe('Trimmed Fleet');
  });
});

// ── Empty fleet auto-cleanup in nextTurn ─────────────────────────────────

test.describe('Empty fleet auto-cleanup', () => {
  test('empty fleet is removed after next_turn', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    // Remove all ships from fleet
    await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: ships[0].id },
    });
    await request.post(`${apiBaseUrl()}/api/remove_from_fleet`, {
      data: { currentPlayer: 1, ship_id: ships[1].id },
    });

    // Fleet still exists before next turn
    const gsBefore = await getGameState(request, 1);
    const stateBefore = gsBefore as any;
    expect(
      (stateBefore.config.fleets as FleetRow[]).find((f: FleetRow) => f.id === fleet_id)
    ).toBeDefined();

    // Advance turn — should clean up empty fleet
    await nextTurn(request, 1);

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    expect(
      (stateAfter.config.fleets as FleetRow[]).find((f: FleetRow) => f.id === fleet_id)
    ).toBeUndefined();
    expect((stateAfter.config.fleets as FleetRow[]).length).toBe(0);
  });
});

// ── Fleet persistence across turns ──────────────────────────────────────

test.describe('Fleet persistence across turns', () => {
  test('fleet and ship assignments survive next_turn', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    await nextTurn(request, 1);

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleets = stateAfter.config.fleets as FleetRow[];
    expect(fleets.length).toBe(1);

    const fleetShips = (stateAfter.ships.own as ShipRow[]).filter(
      (s: ShipRow) => s.fleet_id === fleet_id
    );
    expect(fleetShips.length).toBe(2);
  });
});

// ── Fleet in game state response ──────────────────────────────────────────

test.describe('Fleet in game state response', () => {
  test('ships grouped by fleet in response', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleet = (stateAfter.config.fleets as FleetRow[])[0];

    const fleetMembers = (stateAfter.ships.own as ShipRow[]).filter(
      (s: ShipRow) => s.fleet_id === fleet.id
    );
    expect(fleetMembers.length).toBe(2);

    const soloShips = (stateAfter.ships.own as ShipRow[]).filter(
      (s: ShipRow) => s.fleet_id == null
    );
    expect(soloShips.length).toBe((stateAfter.ships.own as ShipRow[]).length - 2);
  });
});

// ── Fleet movement ───────────────────────────────────────────────────────

test.describe('Fleet movement', () => {
  test('fleet lead ship move orders other fleet ships', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const r = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await r.json();

    // Move one ship from the fleet to a nearby star
    const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
    });
    expect(moveRes.status()).toBe(200);

    // Check that both ships were moved (fleet move behavior)
    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleetShips = (stateAfter.ships.own as ShipRow[]).filter(
      (s: ShipRow) => s.fleet_id === fleet_id
    );

    expect(fleetShips.length).toBe(2);
    // Both ships should be in transit or have same destination
    const leadShip = fleetShips.find((s: ShipRow) => s.id === ships[0].id);
    const followShip = fleetShips.find((s: ShipRow) => s.id === ships[1].id);
    expect(leadShip?.location_type).toBe('transit');
    expect(followShip?.location_type).toBe('transit');
  });
});

// ── combine_ships: all ships at a star ────────────────────────────────────

test.describe('combine_ships: all ships at star (UI "Combine All")', () => {
  test('combines all owned ships at a star into a single fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];
    expect(ships.length).toBeGreaterThanOrEqual(2);

    // All 4 ships are at star 1 in the test galaxy
    const shipsAtStar1 = ships.filter((s) => s.location_id === 1);
    expect(shipsAtStar1.length).toBeGreaterThanOrEqual(2);

    // Combine all ships at star 1
    const allIds = shipsAtStar1.map((s) => s.id);
    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: allIds },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect((body as any).fleet_id).toBeGreaterThan(0);

    const fleetId = (body as any).fleet_id as number;

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const allShipsAfter = stateAfter.ships.own as ShipRow[];

    // All ships at star 1 should now be in the same fleet
    const fleetMembers = allShipsAfter.filter((s: ShipRow) => s.fleet_id === fleetId);
    expect(fleetMembers.length).toBe(allIds.length);

    const soloShips = allShipsAfter.filter((s: ShipRow) => s.fleet_id === null);
    expect(soloShips.length).toBe(0);
  });

  test('combines ships spanning fleet and solo into one fleet', async ({ request }) => {
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    // First create a fleet from ships 0 and 1
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    expect(combineRes.status()).toBe(200);

    // Now combine all ships (fleet members + remaining solo ships)
    const allIds = ships.map((s) => s.id);
    const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: allIds },
    });
    expect(res.status()).toBe(200);

    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const allShipsAfter = stateAfter.ships.own as ShipRow[];

    // All ships should share the same fleet_id
    const fleetIds = new Set(
      allShipsAfter.map((s: ShipRow) => s.fleet_id).filter((f) => f != null)
    );
    expect(fleetIds.size).toBe(1);
  });
});
