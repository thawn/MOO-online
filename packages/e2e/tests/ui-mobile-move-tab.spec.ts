import { test, expect, viteBaseUrl, apiBaseUrl } from './fixtures/api.js';
import { seedTestGalaxy, waitForReady } from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

/**
 * E2E tests for mobile tab-switching behavior.
 *
 * On mobile (<=900px), clicking Move in the ships panel should switch
 * to the galaxy map tab so the user can select a destination.
 */
test.describe('Mobile: move action tab switching', () => {
  test.beforeEach(async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('clicking Move on a ship switches from sidebar to galaxy map tab', async ({ page }) => {
    // Verify mobile layout is active
    await expect(page.locator('.bottom-tabs')).toBeVisible({ timeout: 5_000 });

    // Select P1 homeworld star to see ships in sidebar
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Switch to sidebar tab to view ships
    await page.locator('.tab-btn', { hasText: 'Star System' }).click();
    await expect(page.locator('.sidebar')).toBeVisible();

    // On mobile, when sidebar tab is active the map-section gets layout-hidden (display: none)
    // We can check the active tab button instead
    await expect(page.locator('.tab-btn.active', { hasText: 'Star System' })).toBeVisible();

    // Click Move on a ship
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();

    // Galaxy map should now be visible (activeTab switched to 'map')
    await expect(page.locator('.map-section')).toBeVisible();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Map tab button should be active
    await expect(page.locator('.tab-btn.active', { hasText: 'Galaxy Map' })).toBeVisible();

    // Destination stars should be reachable
    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(destStar).toBeVisible();
  });

  test('canceling move via empty map click keeps view on galaxy map tab', async ({ page }) => {
    await expect(page.locator('.bottom-tabs')).toBeVisible({ timeout: 5_000 });

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Start on sidebar
    await page.locator('.tab-btn', { hasText: 'Star System' }).click();
    await expect(page.locator('.sidebar')).toBeVisible({ timeout: 5_000 });

    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();

    // Map should now be visible
    await expect(page.locator('.map-section')).toBeVisible();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Cancel move by clicking empty space on the map (the dim overlay rect rendered in move mode)
    await page.evaluate(() => {
      const svg = document.querySelector('svg.galaxy-map') as SVGSVGElement;
      const rects = svg.querySelectorAll('rect');
      for (const rect of rects) {
        const fill = rect.getAttribute('fill');
        if (fill === '#000011') {
          rect.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          break;
        }
      }
    });

    // Move mode should exit; map still visible
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('.map-section')).toBeVisible();
  });

  test('completing a move order switches to map and ship enters transit', async ({
    page,
    request,
  }) => {
    await expect(page.locator('.bottom-tabs')).toBeVisible({ timeout: 5_000 });

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Start on sidebar
    await page.locator('.tab-btn', { hasText: 'Star System' }).click();

    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();

    // Map is now visible — click a destination star
    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('click');

    // Move mode should end
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('.error-banner')).toBeHidden();

    // Ship should now be in transit
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gsBody = await gsAfter.json();
    const ships = gsBody.ships.own as { location_type: string }[];
    const hasTransit = ships.some((s: { location_type: string }) => s.location_type === 'transit');
    expect(hasTransit).toBe(true);
  });
});
