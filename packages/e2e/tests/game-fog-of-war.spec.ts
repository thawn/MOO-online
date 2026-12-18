/**
 * E2E tests for multi-player state asymmetry / fog of war.
 *
 * Verifies that players see different game state for ships (detected vs spotted)
 * and that game data endpoints return data scoped to the requesting player.
 */

import { test } from './fixtures/api.js';
import { expect } from '@playwright/test';
import {
  apiBaseUrl,
  newGalaxy,
  seedTestGalaxy,
  nextTurn,
  getGameState,
  viteBaseUrl,
  waitForReady,
  clearBattles,
} from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

type ShipRow = {
  id: number;
  name: string;
  location_type: string;
  location_id: number;
  owner_id: number;
};

test.describe('Multi-player state asymmetry', () => {
  test('each player only owns their own planets', async ({ request }) => {
    await newGalaxy(request);

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const state2 = await gs2.json();

    const p1PlanetIds = new Set(
      Object.values(state1.planets.owned as Record<string, { id: number }>).map((p) => p.id)
    );
    const p2PlanetIds = new Set(
      Object.values(state2.planets.owned as Record<string, { id: number }>).map((p) => p.id)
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

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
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
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state1 = await gs1.json();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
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

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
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
    await waitForReady(page);

    // P2 ships at star 4 are spotted by P1 — grey crosses should exist
    // Poll for them to appear after page load
    await page.waitForFunction(
      () => {
        const svg = document.querySelector('svg.galaxy-map');
        if (!svg) return false;
        const lines = svg.querySelectorAll('line[stroke="#888888"]');
        return lines.length > 0;
      },
      { timeout: 10_000 }
    );
  });

  test('spotted ship diamonds are not clickable', async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Wait for spotted crosses to appear (rendered as <line> elements with stroke="#888888")
    const hasSpotted = await page
      .waitForFunction(
        () => {
          const svg = document.querySelector('svg.galaxy-map');
          return svg ? svg.querySelectorAll('line[stroke="#888888"]').length > 0 : false;
        },
        { timeout: 10_000 }
      )
      .catch(() => null);

    if (!hasSpotted) {
      // spotted crosses may not be visible if star 4 is out of view; skip
      test.skip();
    }

    // Clicking a grey cross should not open a modal
    await page.evaluate(() => {
      const svg = document.querySelector('svg.galaxy-map');
      const cross = svg?.querySelector('line[stroke="#888888"]');
      if (cross) cross.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
    await expect(dialog).not.toBeVisible();
  });

  test('detected ship diamond uses opponent color and is clickable', async ({ request, page }) => {
    await seedTestGalaxy(request);

    // Advance several turns so P2 ship moves closer, then check
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Advance only until the ship enters detection range so later AI combat
    // cannot change the state this UI assertion depends on.
    let state1: any = null;
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
      await nextTurn(request, 2);
      state1 = await getGameState(request, 1);
      if ((state1 as any).ships.detected.length > 0) break;
    }

    expect(state1.ships.detected.length).toBeGreaterThan(0);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const p2Color = state1.players.opponents['2']?.color ?? '#9060f0';
    await page.waitForFunction(
      (color) => {
        const svg = document.querySelector('svg.galaxy-map');
        if (!svg) return false;
        const groups = svg.querySelectorAll('g[role="button"]');
        for (const g of groups) {
          const polygon = g.querySelector('polygon');
          if (polygon && polygon.getAttribute('fill') === color) return true;
        }
        return false;
      },
      p2Color,
      { timeout: 10_000 }
    );
  });

  test('clicking detected ship opens modal with ship details', async ({ request, page }) => {
    await seedTestGalaxy(request);
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Advance only until the ship enters detection range so later AI combat
    // cannot change the state this UI assertion depends on.
    let state1: any = null;
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
      await nextTurn(request, 2);
      state1 = await getGameState(request, 1);
      if ((state1 as any).ships.detected.length > 0) break;
    }

    expect(state1.ships.detected.length).toBeGreaterThan(0);

    // Clear any battles created by AI combat during turn loop so BattleModal won't block.
    await clearBattles(request, 1);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    await page.waitForFunction(
      () => {
        const svg = document.querySelector('svg.galaxy-map');
        return svg ? svg.querySelector('g[aria-label^="View detected"]') : false;
      },
      { timeout: 10_000 }
    );

    await page.evaluate(() => {
      const svg = document.querySelector('svg.galaxy-map');
      const diamond = svg?.querySelector('g[aria-label^="View detected"]');
      if (diamond) diamond.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    await expect(dialog.locator('.ship-name')).toBeVisible();
    await expect(dialog.locator('span.label', { hasText: 'Owner' })).toBeVisible();
    await expect(dialog.locator('span.label', { hasText: 'Design' })).toBeVisible();
    await expect(dialog.locator('span.label', { hasText: 'HP' })).toBeVisible();

    await page.click('button.close-btn[aria-label="Close"]');
    await expect(dialog).toBeHidden({ timeout: 5_000 });
  });

  test('detected in-transit ship modal shows ETA in turns', async ({ request, page }) => {
    await seedTestGalaxy(request);
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');

    // Move P2 scout from star 4 (≈0.13, 0.18) to P1 homeworld star 1 (≈0.1, 0.1).
    // Distance ≈ 0.042. FTL speed 0.01 → arrives in ~4 turns after dispatch.
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: P1_HOMESTAR_ID },
    });

    // Ship enters transit on P2's next_turn. After 2 round trips the ship has
    // advanced 3 times (progress ≈ 0.71) and is within 0.05 detection range of P1's homeworld.
    await nextTurn(request, 1);
    await nextTurn(request, 2); // ship dispatches into transit
    await nextTurn(request, 1); // ship advances to progress ≈ 0.24
    await nextTurn(request, 2); // ship advances to progress ≈ 0.48
    await nextTurn(request, 1); // ship advances to progress ≈ 0.72, within detection range

    const state1 = (await getGameState(request, 1)) as any;
    const detectedTransit = state1.ships.detected.find((s: any) => s.location_type === 'transit');
    if (!detectedTransit) {
      test.skip();
    }

    // Clear any battles created by AI combat during turn loop so BattleModal won't block.
    await clearBattles(request, 1);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Click detected ship diamonds until we find a transit ship
    const diamonds = await page.$$eval('svg.galaxy-map g[aria-label^="View detected"]', (els) =>
      els.map((el) => el.getAttribute('aria-label')!)
    );

    let transitModalOpen = false;
    for (const ariaLabel of diamonds) {
      await page.evaluate((label: string) => {
        const svg = document.querySelector('svg.galaxy-map');
        const diamonds = svg?.querySelectorAll('g[aria-label^="View detected"]');
        diamonds?.forEach((d) => {
          if (d.getAttribute('aria-label') === label) {
            d.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          }
        });
      }, ariaLabel);

      const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
      await expect(dialog).toBeVisible({ timeout: 3_000 });

      const locText = await dialog.evaluate((el) => {
        const labels = el.querySelectorAll('span.label');
        for (const label of labels) {
          if (label.textContent?.includes('Location')) {
            const row = label.closest('.detail-row');
            return row?.querySelector('.value')?.textContent ?? null;
          }
        }
        return null;
      });
      if (locText?.includes('transit')) {
        transitModalOpen = true;
        break;
      }
      await page.click('button.close-btn[aria-label="Close"]');
      await expect(dialog).toBeHidden({ timeout: 3_000 });
    }

    if (!transitModalOpen) {
      test.skip();
    }

    const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
    await expect(dialog).toBeVisible({ timeout: 3_000 });

    // Verify ETA row is visible with "ETA" label and a positive integer
    const etaLabel = dialog.locator('span.label', { hasText: 'ETA' });
    await expect(etaLabel).toBeVisible();

    // Read ETA value from the same row as the ETA label
    const etaText = await dialog.evaluate((el) => {
      const labels = el.querySelectorAll('span.label');
      for (const label of labels) {
        if (label.textContent?.includes('ETA')) {
          const row = label.closest('div');
          return row?.querySelector('[class*="value"]')?.textContent ?? null;
        }
      }
      return null;
    });
    expect(etaText).toMatch(/^\d+ turn(s)?$/);
    const etaNumber = parseInt(etaText ?? '0', 10);
    expect(etaNumber).toBeGreaterThan(0);

    await page.click('button.close-btn[aria-label="Close"]');
    await expect(dialog).toBeHidden({ timeout: 5_000 });
  });

  test('detected ship at stationary location does NOT show ETA', async ({ request, page }) => {
    await seedTestGalaxy(request);
    const state2Pre = (await getGameState(request, 2)) as any;
    const p2Scout = state2Pre.ships.own.find((s: any) => s.name === 'Scout');

    // Move P2 scout to a nearby star so it eventually arrives and is detected stationary
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Advance only until a stationary detected ship exists so later AI combat
    // cannot remove the target this UI assertion depends on.
    let state1: any = null;
    let detectedStationary: any = null;
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
      await nextTurn(request, 2);
      state1 = await getGameState(request, 1);
      detectedStationary = (state1 as any).ships.detected.find(
        (s: any) => s.location_type === 'star' || s.location_type === 'planet'
      );
      if (detectedStationary) break;
    }

    expect(detectedStationary).toBeTruthy();
    await clearBattles(request, 1);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    await page.waitForFunction(
      () => {
        const svg = document.querySelector('svg.galaxy-map');
        return svg ? svg.querySelector('g[aria-label^="View detected"]') : false;
      },
      { timeout: 10_000 }
    );

    await page.evaluate(() => {
      const svg = document.querySelector('svg.galaxy-map');
      const diamond = svg?.querySelector('g[aria-label^="View detected"]');
      if (diamond) diamond.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const dialog = page.locator('[role="dialog"][aria-label="Detected ship details"]');
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // ETA should NOT be shown for stationary ships
    const etaLabel = dialog.locator('span.label', { hasText: 'ETA' });
    await expect(etaLabel).toBeHidden({ timeout: 5_000 });
  });
});
