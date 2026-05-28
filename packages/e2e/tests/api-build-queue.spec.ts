/**
 * E2E tests for remove_build_queue_item and reorder_build_queue APIs.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, newGalaxy } from './fixtures/api.js';

// ── remove_build_queue_item ──────────────────────────────────────────────────

test.describe('remove_build_queue_item', () => {
  let starId: number;
  let designId: number;

  test.beforeEach(async ({ request }) => {
    const state = await newGalaxy(request);
    const ownedPlanets = Object.values(state.planets.owned as Record<string, { star_id: number }>);
    starId = ownedPlanets[0].star_id;
    designId = state.config.shipDesigns[0].id;
  });

  test('removes a valid build queue item', async ({ request }) => {
    // Queue a ship
    const buildRes = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildRes.ok()).toBe(true);
    const queueItemId = (await buildRes.json()).queue_item_id as number;

    // Remove it
    const res = await request.post(`${apiBaseUrl()}/api/remove_build_queue_item`, {
      data: { currentPlayer: 1, queue_item_id: queueItemId },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.message).toBe('Queue item removed');

    // Queue should be empty in game state
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const queue = state.config.shipBuildQueues[String(starId)];
    // Queue may be undefined if empty
    expect(queue?.length ?? 0).toBe(0);
  });

  test('reorders remaining queue items after removal', async ({ request }) => {
    // Queue two ships
    const r1 = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    const firstId = (await r1.json()).queue_item_id as number;

    const r2 = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    const secondId = (await r2.json()).queue_item_id as number;

    // Remove the first
    await request.post(`${apiBaseUrl()}/api/remove_build_queue_item`, {
      data: { currentPlayer: 1, queue_item_id: firstId },
    });

    // Check remaining queue item position: should be compacted
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const queue = state.config.shipBuildQueues[String(starId)];
    expect(queue).toBeDefined();
    expect(queue).toHaveLength(1);
    expect(queue[0].id).toBe(secondId);
  });

  test('returns 404 for non-existent queue item', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/remove_build_queue_item`, {
      data: { currentPlayer: 1, queue_item_id: 99999 },
    });
    expect(res.status()).toBe(404);
  });

  test('returns 403 for queue item not owned by currentPlayer', async ({ request }) => {
    // Build on player 2's star
    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Planets = Object.values(state2.planets.owned as Record<string, { star_id: number }>);
    const p2StarId = p2Planets[0].star_id;
    const p2DesignId = state2.config.shipDesigns[0].id;

    const buildRes = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 2, star_id: p2StarId, design_id: p2DesignId },
    });
    expect(buildRes.ok()).toBe(true);
    const qid = (await buildRes.json()).queue_item_id as number;

    // Try to remove as player 1
    const res = await request.post(`${apiBaseUrl()}/api/remove_build_queue_item`, {
      data: { currentPlayer: 1, queue_item_id: qid },
    });
    expect(res.status()).toBe(403);
  });
});

// ── reorder_build_queue ──────────────────────────────────────────────────────

test.describe('reorder_build_queue', () => {
  let starId: number;
  let designId: number;

  test.beforeEach(async ({ request }) => {
    const state = await newGalaxy(request);
    const ownedPlanets = Object.values(state.planets.owned as Record<string, { star_id: number }>);
    starId = ownedPlanets[0].star_id;
    designId = state.config.shipDesigns[0].id;
  });

  test('reorders queue items to new order', async ({ request }) => {
    // Queue three ships
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await request.post(`${apiBaseUrl()}/api/build_ship`, {
        data: { currentPlayer: 1, star_id: starId, design_id: designId },
      });
      ids.push((await r.json()).queue_item_id as number);
    }

    // Reorder: reverse
    const reversed = [...ids].reverse();
    const res = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: { currentPlayer: 1, star_id: starId, ordered_ids: reversed },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.message).toBe('Build queue reordered');

    // Verify order in game state
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const queue = state.config.shipBuildQueues[String(starId)];
    expect(queue).toBeDefined();
    expect(queue.map((item: { id: number }) => item.id)).toEqual(reversed);
  });

  test('returns 400 when ordered_ids is empty', async ({ request }) => {
    const r = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    void (await r.json()).queue_item_id; // consume the item
    const res = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: { currentPlayer: 1, star_id: starId, ordered_ids: [] },
    });
    expect(res.status()).toBe(400);
  });

  test('returns 400 when ordered_ids does not match current queue', async ({ request }) => {
    const r = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    const qid = (await r.json()).queue_item_id as number;

    // Send wrong ID
    const res = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: { currentPlayer: 1, star_id: starId, ordered_ids: [qid, 99999] },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/ordered_ids.*must contain exactly/i);
  });

  test('returns 403 for enemy star', async ({ request }) => {
    // Get player 2's star and build a ship there
    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Planets = Object.values(state2.planets.owned as Record<string, { star_id: number }>);
    const p2StarId = p2Planets[0].star_id;

    const p2DesignId = state2.config.shipDesigns[0].id;

    // Build a ship for player 2
    const r = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 2, star_id: p2StarId, design_id: p2DesignId },
    });
    expect(r.ok()).toBe(true);
    const qid = (await r.json()).queue_item_id as number;

    // Try to reorder P2's queue as player 1
    const res = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: { currentPlayer: 1, star_id: p2StarId, ordered_ids: [qid] },
    });
    expect(res.status()).toBe(403);
  });

  test('returns 400 when ordered_ids contains non-positive integers', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: { currentPlayer: 1, star_id: starId, ordered_ids: [-1] },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toMatch(/positive integers/i);
  });

  test('returns 400 when star_id is missing', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: { currentPlayer: 1, star_id: 0, ordered_ids: [1] },
    });
    expect(res.status()).toBe(400);
  });
});
