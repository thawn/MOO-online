import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, waitForReady } from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

/**
 * E2E tests for ship build queue visibility on mobile.
 *
 * On small mobile screens (<=900px), the fixed bottom tab bar (40px)
 * can cover the last items of the build queue. The sidebar must have
 * enough padding so the last queue item can be scrolled fully into view.
 */
test.describe('Mobile: build queue scrollable above bottom tabs', () => {
  test.beforeEach(async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('last queue item in a long build queue is scrollable into full view', async ({
    page,
    request,
  }) => {
    await expect(page.locator('.bottom-tabs')).toBeVisible({ timeout: 5_000 });

    // Select P1 homeworld star to see ship build panel
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Switch to sidebar tab
    await page.locator('.tab-btn', { hasText: 'Star System' }).click();
    await expect(page.locator('.sidebar')).toBeVisible();

    // Queue up enough ships to overflow the viewport
    // Build 15 ships via API to create a long queue
    const gameState = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gs = await gameState.json();
    const designId = gs.config.shipDesigns[0].id;

    for (let i = 0; i < 15; i++) {
      await request.post(`${apiBaseUrl()}/api/build_ship`, {
        data: { currentPlayer: 1, star_id: P1_HOMESTAR_ID, design_id: designId },
      });
    }

    // Reload page to reflect updated build queue state
    await page.reload();
    await waitForReady(page);

    // Re-select star and switch to sidebar
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
    await page.locator('.tab-btn', { hasText: 'Star System' }).click();
    await expect(page.locator('.sidebar')).toBeVisible();

    // Wait for queue to render
    const queueItems = page.locator('.queue-item');
    await expect(queueItems.first()).toBeVisible({ timeout: 10_000 });
    const queueCount = await queueItems.count();
    expect(queueCount).toBeGreaterThanOrEqual(10);

    // Get the last queue item
    const lastItem = queueItems.last();

    // Scroll the sidebar to the bottom
    await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar')!;
      sidebar.scrollTop = sidebar.scrollHeight;
    });
    await page.waitForTimeout(500);

    // The last queue item must be fully visible above the bottom tabs (40px from viewport bottom)
    const lastBox = await lastItem.boundingBox();
    expect(lastBox).not.toBeNull();
    const viewportHeight = page.viewportSize()!.height;

    // Verify the last item's bottom edge is above the bottom tabs
    expect(lastBox!.y + lastBox!.height).toBeLessThan(viewportHeight - 40);
  });
});
