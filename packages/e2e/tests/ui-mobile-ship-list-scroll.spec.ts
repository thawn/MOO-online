import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, waitForReady } from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

/**
 * E2E tests for mobile ship list visibility.
 *
 * On small mobile screens (Android), the browser chrome uses 100vh in a way
 * that hides the top of the ship list behind the header bar. The fix ensures
 * the sidebar has enough padding so the "Ship Designs" title and action
 * buttons (Combine All, Move All, Cancel) at the top of the ship list remain
 * fully visible when scrolled to the top.
 */
test.describe('Mobile: ship list top visible above header', () => {
  test.beforeEach(async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('ship designs section and action buttons are fully visible at top of sidebar', async ({
    page,
  }) => {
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

    // Wait for the ship panel to render
    await expect(page.locator('.ship-panel')).toBeVisible({ timeout: 10_000 });

    // Scroll the sidebar to the very top
    await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar')!;
      sidebar.scrollTop = 0;
    });
    await page.waitForTimeout(200);

    // Get the header bar's bottom edge (in viewport coordinates)
    const headerBox = await page.locator('header').boundingBox();
    expect(headerBox).not.toBeNull();
    const headerBottom = headerBox!.y + headerBox!.height;

    // Get the Ships section title (rendered in ShipPanel as "Ships")
    const sectionTitle = page.locator('.section-title', { hasText: 'Ships' });
    const titleBox = await sectionTitle.boundingBox();
    expect(titleBox).not.toBeNull();

    // The section title must be below (or flush with) the header
    // Allow a small tolerance of 2px for rounding
    expect(titleBox!.y).toBeGreaterThan(headerBottom - 2);

    // Get the first ship row's action buttons (e.g., Move, Cancel)
    const shipRows = page.locator('.ship-row');
    const firstShipRow = shipRows.first();
    await expect(firstShipRow).toBeVisible();

    const firstShipBox = await firstShipRow.boundingBox();
    expect(firstShipBox).not.toBeNull();

    // The first ship row must also be fully below the header
    expect(firstShipBox!.y).toBeGreaterThan(headerBottom - 2);

    // Action buttons within the first ship row must be visible below the header
    const actionButtons = firstShipRow.locator('button');
    if ((await actionButtons.count()) > 0) {
      const firstBtn = actionButtons.first();
      const btnBox = await firstBtn.boundingBox();
      expect(btnBox).not.toBeNull();
      expect(btnBox!.y).toBeGreaterThan(headerBottom - 2);
    }

    // Also verify the .ships-section container (which wraps fleet groups and
    // solo ship rows) is below the header
    const shipsSection = page.locator('.ships-section');
    await expect(shipsSection).toBeVisible();
    const sectionBox = await shipsSection.boundingBox();
    expect(sectionBox).not.toBeNull();
    expect(sectionBox!.y).toBeGreaterThan(headerBottom - 2);
  });

  test('ship list top remains visible with many ships pushing content up', async ({
    page,
    request,
  }) => {
    // Many ships in the list can push the ship panel far down in the sidebar,
    // but with scroll to top, the panel header should still be visible.

    await expect(page.locator('.bottom-tabs')).toBeVisible({ timeout: 5_000 });

    // Queue many ship builds so there's a long production section
    const gameState = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gs = await gameState.json();
    const designId = gs.config.shipDesigns[0].id;

    // Queue 20 ships to create substantial content
    for (let i = 0; i < 20; i++) {
      await request.post(`${apiBaseUrl()}/api/build_ship`, {
        data: { currentPlayer: 1, star_id: P1_HOMESTAR_ID, design_id: designId },
      });
    }

    // Reload page to reflect updated build queue
    await page.reload();
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Switch to sidebar
    await page.locator('.tab-btn', { hasText: 'Star System' }).click();
    await expect(page.locator('.sidebar')).toBeVisible();
    await expect(page.locator('.ship-panel')).toBeVisible();

    // Scroll the sidebar to the top of the ship section
    const shipPanel = page.locator('.ship-panel');
    await shipPanel.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);

    // Scroll sidebar to 0
    await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar')!;
      sidebar.scrollTop = 0;
    });
    await page.waitForTimeout(200);

    // Ensure the sidebar actually has scrollable content (proves we have enough ships)
    const sidebarScrollable = await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar')!;
      return sidebar.scrollHeight > sidebar.clientHeight;
    });
    expect(sidebarScrollable).toBe(true);

    // Header should still not obscure the ship designs section
    const headerBox = await page.locator('header').boundingBox();
    expect(headerBox).not.toBeNull();
    const headerBottom = headerBox!.y + headerBox!.height;

    // Section title and ships section should be below the header
    const sectionTitle = page.locator('.section-title', { hasText: 'Ships' });
    const titleBox = await sectionTitle.boundingBox();
    expect(titleBox).not.toBeNull();
    expect(titleBox!.y).toBeGreaterThan(headerBottom - 2);
  });
});
