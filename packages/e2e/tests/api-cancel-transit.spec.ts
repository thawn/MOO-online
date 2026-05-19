/**
 * E2E tests for cancel_ship_transit API.
 *
 * Covers happy path (transit cancellation returning ship to origin) and all
 * validation error codes (404, 403, 400).
 */

import { test, expect, type APIRequestContext } from '@playwright/test';

const API = 'http://localhost:3000';

type ShipRow = { id: number; name: string; location_type: string; location_id: number };
type StarRow = { id: number; name: string; x: number; y: number; type: string };

async function newGalaxy(request: APIRequestContext) {
  const res = await request.post(`${API}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 15, num_players: 2 },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

test.describe('cancel_ship_transit', () => {
  /** Helper: move a scout into FTL transit, return the ship id + origin star. */
  async function startTransit(request: APIRequestContext) {
    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ships = state.ships.own as ShipRow[];
    const scout = ships.find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    const originStarId = scout!.location_id;
    const destStar = state.stars.find((s: StarRow) => s.id !== originStarId);
    expect(destStar).toBeDefined();

    await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: destStar!.id },
    });

    return { shipId: scout!.id, originStarId };
  }

  test('cancels transit and returns ship to origin star', async ({ request }) => {
    await newGalaxy(request);

    const { shipId, originStarId } = await startTransit(request);

    // Verify ship is in transit
    const gsBefore = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateBefore = await gsBefore.json();
    const shipBefore = stateBefore.ships.own.find((s: ShipRow) => s.id === shipId);
    expect(shipBefore).toBeDefined();
    expect((shipBefore as ShipRow).location_type).toBe('transit');

    // Cancel transit
    const res = await request.post(`${API}/api/cancel_ship_transit`, {
      data: { currentPlayer: 1, ship_id: shipId },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.message).toBe('Ship transit cancelled');

    // Ship should be back at origin with location_type = 'star'
    const gsAfter = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateAfter = await gsAfter.json();
    const shipAfter = stateAfter.ships.own.find((s: ShipRow) => s.id === shipId) as ShipRow & { dest_star_id: number | null; transit_progress: number } | undefined;
    expect(shipAfter).toBeDefined();
    expect(shipAfter!.location_type).toBe('star');
    expect(shipAfter!.location_id).toBe(originStarId);
    expect(shipAfter!.dest_star_id).toBeNull();
    expect(shipAfter!.transit_progress).toBe(0);
  });

  test('returns 400 for ship not in transit', async ({ request }) => {
    await newGalaxy(request);

    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();

    const ships = state.ships.own as ShipRow[];
    const scout = ships.find((s) => s.name === 'Scout');
    expect(scout).toBeDefined();

    const res = await request.post(`${API}/api/cancel_ship_transit`, {
      data: { currentPlayer: 1, ship_id: scout!.id },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/not in transit/i);
  });

  test('returns 404 for non-existent ship', async ({ request }) => {
    await newGalaxy(request);

    const res = await request.post(`${API}/api/cancel_ship_transit`, {
      data: { currentPlayer: 1, ship_id: 99999 },
    });
    expect(res.status()).toBe(404);
  });

  test('returns 403 for enemy ship', async ({ request }) => {
    await newGalaxy(request);

    // Get a player 2 ship and put it in transit
    const gs2 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const ships2 = state2.ships.own as ShipRow[];
    const scout2 = ships2.find((s) => s.name === 'Scout');
    expect(scout2).toBeDefined();

    // Move into transit (as player 2)
    const originStarId = scout2!.location_id;
    const destStar = state2.stars.find((s: StarRow) => s.id !== originStarId);
    expect(destStar).toBeDefined();

    await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: scout2!.id, dest_star_id: destStar!.id },
    });

    // Try cancel transit as player 1
    const res = await request.post(`${API}/api/cancel_ship_transit`, {
      data: { currentPlayer: 1, ship_id: scout2!.id },
    });
    expect(res.status()).toBe(403);
  });
});
