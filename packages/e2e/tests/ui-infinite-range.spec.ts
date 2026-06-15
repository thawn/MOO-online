/**
 * E2E tests for ship movement with infinite range.
 *
 * Verifies that entering move mode with Infinite Range Engine (max_ship_range=999)
 * does not freeze the browser UI. The fix skips rendering range circles when the
 * range exceeds the galaxy diagonal (maxShipRange >= 1.42).
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, seedWithTechs, waitForReady } from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

// Tech 32 = Infinite Range Engine (sets max_ship_range to 2.0, exceeding galaxy diagonal ~1.42)
const TECH_INFINITE_RANGE = 32;

test.describe('Infinite range ship move', () => {

  test('entering move mode with infinite range does not render range circles', async ({ page, request }) => {
    await seedWithTechs(request, [TECH_INFINITE_RANGE]);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Verify player has infinite range via API
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const player = Object.values(state.players.player as Record<string, { max_ship_range: number }>)[0];
    expect(player.max_ship_range).toBe(2.0);

    // Select homeworld star
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter move mode
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Range circles have stroke-dasharray="4 3" in the SVG. With infinite range, they
    // must NOT be rendered (the fix skips them when maxShipRange >= 1.42).
    const rangeCircles = page.locator('svg circle[stroke-dasharray="4 3"]');
    expect(await rangeCircles.count()).toBe(0);

    // Destination stars should still be rendered and clickable
    const destStars = page.locator('g.star-group.destination');
    // All stars except the origin star should be destinations
    expect(await destStars.count()).toBeGreaterThan(0);

    // Execute the move — should complete without freezing
    const destStar = page.locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`).first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('click');

    // Move mode should end promptly
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('.error-banner')).toBeHidden();

    // Ship should be in transit
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gsBody = await gsAfter.json();
    const ships = gsBody.ships.own as { location_type: string }[];
    expect(ships.some((s) => s.location_type === 'transit')).toBe(true);
  });

  test('normal range still renders range circles in move mode', async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Verify player has normal range
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const player = Object.values(state.players.player as Record<string, { max_ship_range: number }>)[0];
    expect(player.max_ship_range).toBeLessThan(1.42);

    // Select homeworld star
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter move mode
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Range circles should be rendered with a normal range
    const rangeCircles = page.locator('svg circle[stroke-dasharray="4 3"]');
    expect(await rangeCircles.count()).toBeGreaterThan(0);
  });
});
