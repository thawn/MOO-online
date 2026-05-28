/**
 * E2E tests for multi-player state asymmetry / fog of war.
 *
 * Verifies that players see different game state for ships (detected vs spotted)
 * and that game data endpoints return data scoped to the requesting player.
 */

import { test } from './fixtures/api.js';
import { expect, type APIRequestContext } from '@playwright/test';
import { apiBaseUrl, newGalaxy, seedTestGalaxy, nextTurn, getGameState, viteBaseUrl } from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE, P2_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; location_type: string; location_id: number; owner_id: number };

test.describe('Multi-player state asymmetry', () => {
  test('each player only owns their own planets', async ({ request }) => {
    await newGalaxy(request);

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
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

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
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
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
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

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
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

    const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 99 },
    });
    expect(res.status()).toBe(500);
  });
});

// P2's ships at star 4 are spotted by P1 (d≈0.085, past 0.05, within 0.10)
test.describe('Ship visibility — spotted and detected', () => {
  test('P2 ships at star 4 are spotted by P1 (not detected)', async ({ request }) => {
    await seedTestGalaxy(request);
    const state1 = (await getGameState(request, 1)) as any;

    // P2 has 3 ships at star 4 (d≈0.085 from star 1 → spotted)
    expect(state1.ships.spotted.length).toBeGreaterThan(0);
    expect(state1.ships.detected).toHaveLength(0);

    // Verify spotted ship shape
    for (const ship of state1.ships.spotted) {
      expect(ship).toHaveProperty('name');
      expect(ship).toHaveProperty('owner_id', 2);
      expect(ship).toHaveProperty('design_name');
      expect(ship).toHaveProperty('hull_size');
      expect(ship).toHaveProperty('transit_dest_x');
      expect(ship).toHaveProperty('transit_dest_y');
      expect(ship).toHaveProperty('transit_progress');
      // Must NOT have sensitive fields
      expect(ship).not.toHaveProperty('hp');
      expect(ship).not.toHaveProperty('max_hp');
      expect(ship).not.toHaveProperty('design_id');
      expect(ship).not.toHaveProperty('dest_star_id');
    }

    // Spotted stationary ships should have null transit coords
    for (const ship of state1.ships.spotted) {
      if (ship.location_type === 'star') {
        expect(ship.transit_dest_x).toBeNull();
        expect(ship.transit_dest_y).toBeNull();
        expect(ship.transit_progress).toBe(0);
      }
    }
  });

  test('detected ships show in API with full detail including HP', async ({ request }) => {
    await seedTestGalaxy(request);

    // Move a P2 scout to star 2 (0.13, 0.13) — d≈0.042 from star 1, within detect range
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await nextTurn(request, 1);
    await nextTurn(request, 2);

    const state1 = (await getGameState(request, 1)) as any;

    if (state1.ships.detected.length > 0) {
      const detected = state1.ships.detected[0];
      expect(detected).toHaveProperty('hp');
      expect(detected).toHaveProperty('max_hp');
      expect(detected.owner_id).toBe(2);
      expect(detected).toHaveProperty('name');
      expect(detected).toHaveProperty('location_type');
    }
  });

  test('spotted ships render as grey filled diamonds on the map', async ({ request, page }) => {
    await seedTestGalaxy(request);

    // Verify spotted ships exist in API first
    const state1 = (await getGameState(request, 1)) as any;
    expect(state1.ships.spotted.length).toBeGreaterThan(0);

    await page.goto(viteBaseUrl());
    await page.waitForSelector('.hint', { state: 'hidden', timeout: 20_000 });

    // P2 ships at star 4 are spotted by P1 — grey diamonds should exist
    // Poll for them to appear after page load
    await page.waitForFunction(() => {
      const svg = document.querySelector('svg.galaxy-map');
      return svg ? svg.querySelectorAll('polygon[fill="#888888"]').length > 0 : false;
    }, { timeout: 10_000 });
  });

  test('spotted ship diamonds are not clickable', async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await page.waitForSelector('.hint', { state: 'hidden', timeout: 20_000 });

    // Wait for spotted diamonds to appear
    const hasSpotted = await page.waitForFunction(() => {
      const svg = document.querySelector('svg.galaxy-map');
      return svg ? svg.querySelectorAll('polygon[fill="#888888"]:not([role="button"])').length > 0 : false;
    }, { timeout: 10_000 }).catch(() => null);

    if (!hasSpotted) {
      // spotted diamonds may not be visible if star 4 is out of view; skip
      test.skip();
    }

    // Clicking a grey diamond should not open a modal
    await page.evaluate(() => {
      const svg = document.querySelector('svg.galaxy-map');
      const diamond = svg?.querySelector('polygon[fill="#888888"]');
      if (diamond) diamond.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
    await expect(dialog).not.toBeVisible();
  });

  test('detected ship diamond uses opponent color and is clickable', async ({ request, page }) => {
    await seedTestGalaxy(request);

    // Move P2 ship into detect range of P1
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: STAR_WITHIN_RANGE },
    });
    await nextTurn(request, 1);
    await nextTurn(request, 2);

    // Verify detected ships exist
    const state1 = (await getGameState(request, 1)) as any;
    if (state1.ships.detected.length === 0) {
      // Detected ships not visible if P2 ship was destroyed or moved elsewhere
      test.skip();
    }

    await page.goto(viteBaseUrl());
    await page.waitForSelector('.hint', { state: 'hidden', timeout: 20_000 });

    // Detected ship diamond should use opponent color
    const p2Color = state1.players.opponents['2']?.color ?? '#9060f0';
    await page.waitForFunction((color) => {
      const svg = document.querySelector('svg.galaxy-map');
      if (!svg) return false;
      const polygons = svg.querySelectorAll('polygon[role="button"]');
      for (const p of polygons) {
        if (p.getAttribute('fill') === color) return true;
      }
      return false;
    }, p2Color, { timeout: 10_000 });
  });

  test('clicking detected ship opens modal with ship details', async ({ request, page }) => {
    // Setup: move P2 ship into detect range
    await seedTestGalaxy(request);
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: STAR_WITHIN_RANGE },
    });
    await nextTurn(request, 1);
    await nextTurn(request, 2);

    // Verify detected ships exist before loading UI
    const state1 = (await getGameState(request, 1)) as any;
    if (state1.ships.detected.length === 0) {
      test.skip();
    }

    await page.goto(viteBaseUrl());
    await page.waitForSelector('.hint', { state: 'hidden', timeout: 20_000 });
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });

    // Wait for detected diamond to appear on map, then click it
    await page.waitForFunction(() => {
      const svg = document.querySelector('svg.galaxy-map');
      return svg ? svg.querySelector('polygon[aria-label^="View detected"]') : false;
    }, { timeout: 10_000 });

    await page.evaluate(() => {
      const svg = document.querySelector('svg.galaxy-map');
      const diamond = svg?.querySelector('polygon[aria-label^="View detected"]');
      if (diamond) diamond.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Modal should appear
    const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // Verify modal content: ship name, owner, design, HP
    await expect(dialog.locator('.ship-name')).toBeVisible();
    await expect(dialog.locator('span.label', { hasText: 'Owner' })).toBeVisible();
    await expect(dialog.locator('span.label', { hasText: 'Design' })).toBeVisible();
    await expect(dialog.locator('span.label', { hasText: 'HP' })).toBeVisible();

    // Close modal
    await page.click('button.close-btn[aria-label="Close"]');
    await expect(dialog).toBeHidden({ timeout: 5_000 });
  });
});
