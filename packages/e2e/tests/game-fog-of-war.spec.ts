/**
 * E2E tests for multi-player state asymmetry / fog of war.
 *
 * Verifies that players see different game state for ships (detected vs spotted)
 * and that game data endpoints return data scoped to the requesting player.
 */

import { test, expect, type APIRequestContext } from '@playwright/test';

const API = 'http://localhost:3000';

type ShipRow = { id: number; name: string; location_type: string; location_id: number; owner_id: number };

async function newGalaxy(request: APIRequestContext) {
  const res = await request.post(`${API}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 15, num_players: 2 },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

test.describe('Multi-player state asymmetry', () => {
  test('each player only owns their own planets', async ({ request }) => {
    await newGalaxy(request);

    const gs1 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();

    const p1PlanetIds = new Set(
      Object.values(state1.planets.owned as Record<string, { id: number }>).map((p) => p.id),
    );
    const p2PlanetIds = new Set(
      Object.values(state2.planets.owned as Record<string, { id: number }>).map((p) => p.id),
    );

    // No overlap between owned planets
    for (const id of p1PlanetIds) {
      expect(p2PlanetIds.has(id)).toBe(false);
    }

    // Both players have at least one planet
    expect(p1PlanetIds.size).toBeGreaterThan(0);
    expect(p2PlanetIds.size).toBeGreaterThan(0);
  });

  test('each player only owns their own ships', async ({ request }) => {
    await newGalaxy(request);

    const gs1 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();

    const p1ShipIds = new Set((state1.ships.own as ShipRow[]).map((s) => s.id));
    const p2ShipIds = new Set((state2.ships.own as ShipRow[]).map((s) => s.id));

    // No overlap between owned ships
    for (const id of p1ShipIds) {
      expect(p2ShipIds.has(id)).toBe(false);
    }
  });

  test('ships response includes detected and spotted arrays', async ({ request }) => {
    await newGalaxy(request);

    // Get game state for both players
    const gs1 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();

    // Verify structure: P1 should have own/detected/spotted arrays
    expect(Array.isArray(state1.ships.own)).toBe(true);
    expect(Array.isArray(state1.ships.detected)).toBe(true);
    expect(Array.isArray(state1.ships.spotted)).toBe(true);

    // P2 ships should NOT be in P1's own array
    const p2ShipIds = new Set((state2.ships.own as ShipRow[]).map((s) => s.id));
    const p1OwnIds = new Set((state1.ships.own as ShipRow[]).map((s: ShipRow) => s.id));

    for (const id of p2ShipIds) {
      expect(p1OwnIds.has(id)).toBe(false);
    }

    // P1's ships should NOT be in P2's own array
    const p1ShipIds = new Set((state1.ships.own as ShipRow[]).map((s: ShipRow) => s.id));
    const p2OwnIds = new Set((state2.ships.own as ShipRow[]).map((s: ShipRow) => s.id));

    for (const id of p1ShipIds) {
      expect(p2OwnIds.has(id)).toBe(false);
    }
  });

  test('players object contains only the requesting player and opponents', async ({ request }) => {
    await newGalaxy(request);

    const gs1 = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    // P1's own data
    expect(state1.players.player).toBeDefined();
    const p1Data = state1.players.player['1'];
    expect(p1Data).toBeDefined();

    // P1's opponents should include player 2
    const opponentKeys = Object.keys(state1.players.opponents);
    expect(opponentKeys.length).toBeGreaterThan(0);
    expect(state1.players.opponents['2']).toBeDefined();
  });

  test('non-existent player returns 500 for game data', async ({ request }) => {
    await newGalaxy(request);

    const res = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 99 },
    });
    expect(res.status()).toBe(500);
  });
});
