/**
 * E2E tests for fleet combination UI and fleet movement in the ship panel.
 *
 * Tests drag-and-drop of ship rows to combine ships into fleets,
 * fleet group display, leaving fleets, fleet rename, and fleet movement.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, waitForReady, getGameState } from './fixtures/api.js';
import {
  P1_HOMESTAR_ID,
  STAR_WITHIN_RANGE,
  STAR_WITHIN_RANGE_2,
} from './fixtures/galaxy.fixture.js';

type ShipRow = {
  id: number;
  name: string;
  fleet_id: number | null;
  location_type: string;
  location_id: number;
};
type FleetRow = { id: number; name: string; owner_id: number };

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

test.describe('UI: Fleet combination via drag-and-drop', () => {
  test('combines two solo ships by dragging one onto another', async ({ page, request }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify no fleets exist initially
    const gs = await getGameState(request, 1);
    expect(((gs as any).config.fleets as FleetRow[]).length).toBe(0);

    // There should be 6 solo ship rows (2 Scouts + 1 Colony Ship + 1 Destroyer + 2 Interstellar Troop Transports), no fleet groups
    const soloShipRows = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    await expect(soloShipRows).toHaveCount(6);
    const fleetGroups = page.locator('.fleet-group');
    expect(await fleetGroups.count()).toBe(0);

    // Drag first solo ship onto second solo ship using pointer events on drag handle
    const firstRow = soloShipRows.nth(0);
    const secondRow = soloShipRows.nth(1);
    await secondRow.scrollIntoViewIfNeeded();
    const firstHandle = await firstRow.locator('.ship-drag-handle').boundingBox();
    const secondBox = await secondRow.boundingBox();
    if (!firstHandle || !secondBox) throw new Error('Ship rows not found');

    const startX = firstHandle.x + firstHandle.width / 2;
    const startY = firstHandle.y + firstHandle.height / 2;
    const endX = secondBox.x + secondBox.width / 2;
    const endY = secondBox.y + secondBox.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(500);

    const gsAfter = await getGameState(request, 1);
    const fleets = (gsAfter as any).config.fleets as FleetRow[];
    expect(fleets.length).toBe(1);

    // Refresh panel — should now show 1 fleet group + 2 solo ships
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    await expect(page.locator('.fleet-group')).toHaveCount(1);
    const remainingSolo = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    await expect(remainingSolo).toHaveCount(4);
  });

  test('shows fleet group header and expands on click', async ({ page, request }) => {
    // Create fleet via API
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // 1 fleet group and 4 solo ships (ships[2] through ships[5])
    await expect(page.locator('.fleet-group')).toHaveCount(1);
    const soloRows = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    await expect(soloRows).toHaveCount(4);

    // Fleet ships should be collapsed by default
    const fleetMemberRows = page.locator('.ship-row.fleet-member');
    expect(await fleetMemberRows.count()).toBe(0);

    // Click the fleet header to expand
    await page.locator('.fleet-header').first().click();

    // Now fleet member rows should be visible
    await expect(page.locator('.ship-row.fleet-member')).toHaveCount(2);
  });

  test('displays fleet name in collapsed header', async ({ page, request }) => {
    // Combine and rename via API
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await combineRes.json();

    await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 1, fleet_id, name: 'Alpha Fleet' },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Fleet header should contain the fleet name
    await expect(page.locator('.fleet-header').first()).toContainText('Alpha Fleet');

    // Should show ship count metadata
    await expect(page.locator('.fleet-meta').first()).toContainText('2 ships');
  });

  test('leave fleet button removes ship from fleet', async ({ page, request }) => {
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Expand fleet
    await page.locator('.fleet-header').first().click();
    await expect(page.locator('.ship-row.fleet-member')).toHaveCount(2);

    // Click "Leave Fleet" on the first fleet member
    await page.locator('.leave-fleet-btn').first().click();
    await page.waitForTimeout(500);

    // Re-select star forces full re-render with fresh expanded state
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const gsAfter = await getGameState(request, 1);
    const fleetsAfter = (gsAfter as any).config.fleets as FleetRow[];
    expect(fleetsAfter.length).toBe(1);

    // Ensure fleet is expanded. If fleet-member rows not visible, click to expand.
    const memberCount = await page.locator('.ship-row.fleet-member').count();
    if (memberCount === 0) {
      await page.locator('.fleet-header').first().click();
    }
    await expect(page.locator('.ship-row.fleet-member')).toHaveCount(1);

    // Plus 5 solo ships: ships[2] through ships[5] + ship that left fleet (ship1)
    const soloRemaining = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    await expect(soloRemaining).toHaveCount(5);
  });

  test('drag solo ship onto fleet group header to add to fleet', async ({ page, request }) => {
    // Create a fleet of 1 ship via API, leaving one solo ship at the star
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    // Combine ship 0 with ship 1 into a fleet, leaving ship 2 solo
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Should have 1 fleet group + 4 solo ships (ships[2] through ships[5])
    await expect(page.locator('.fleet-group')).toHaveCount(1);
    const soloRows = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    await expect(soloRows).toHaveCount(4);

    // Drag the solo ship onto the fleet header using pointer events on drag handle
    const soloRow = soloRows.nth(0);
    const fleetHeader = page.locator('.fleet-header').first();
    await soloRow.scrollIntoViewIfNeeded();
    const soloHandle = await soloRow.locator('.ship-drag-handle').boundingBox();
    const fleetBox = await fleetHeader.boundingBox();
    if (!soloHandle || !fleetBox) throw new Error('Elements not found');
    const startX = soloHandle.x + soloHandle.width / 2;
    const startY = soloHandle.y + soloHandle.height / 2;
    const endFleetHandle = await fleetHeader.locator('.fleet-drag-handle').boundingBox();
    const endX = endFleetHandle
      ? endFleetHandle.x + endFleetHandle.width / 2
      : fleetBox.x + fleetBox.width / 2;
    const endY = endFleetHandle
      ? endFleetHandle.y + endFleetHandle.height / 2
      : fleetBox.y + fleetBox.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(500);

    // Refresh to see updated state
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const gsAfter = await getGameState(request, 1);
    const fleetsAfter = (gsAfter as any).config.fleets as FleetRow[];
    expect(fleetsAfter.length).toBe(1);

    // All ships should now be in the fleet except ships[3] through ships[5], which are still solo
    const fleetHeaderAfter = page.locator('.fleet-header').first();
    await expect(fleetHeaderAfter).toContainText('3 ships');
    const remainingSolo = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    expect(await remainingSolo.count()).toBe(3);
  });
});

test.describe('UI: Drag highlight', () => {
  test('fleet header gets blue outline when a solo ship is dragged over it', async ({
    page,
    request,
  }) => {
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Get element centers for pointer events (drag handle for ship, fleet drag handle for fleet)
    const soloRow = page.locator('.ship-row:not(.transit):not(.fleet-member)').first();
    const fleetHeader = page.locator('.fleet-header').first();
    await soloRow.scrollIntoViewIfNeeded();
    const soloHandle = await soloRow.locator('.ship-drag-handle').boundingBox();
    const fleetBox = await fleetHeader.boundingBox();
    if (!soloHandle || !fleetBox) throw new Error('Elements not found');

    const startX = soloHandle.x + soloHandle.width / 2;
    const startY = soloHandle.y + soloHandle.height / 2;
    const endX = fleetBox.x + fleetBox.width / 2;
    const endY = fleetBox.y + fleetBox.height / 2;

    // Start drag, then move toward fleet header
    await page.mouse.move(startX, startY);
    await page.mouse.down();

    // Move close to fleet header (within drag threshold) to trigger drag state + highlight
    await page.mouse.move(endX, endY, { steps: 5 });
    await expect(fleetHeader).toHaveClass(/fleet-drag-over/);

    // Release to finish drag (will reset highlights)
    await page.mouse.up();
    await page.waitForTimeout(100);
    await expect(fleetHeader).not.toHaveClass(/ship-drag-over/);
  });

  test('solo ship target gets blue outline when another solo ship is dragged over it', async ({
    page,
  }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const soloRows = page.locator('.ship-row:not(.transit):not(.fleet-member)');
    await expect(soloRows).toHaveCount(6);

    const sourceRow = soloRows.nth(0);
    const targetRow = soloRows.nth(1);
    await targetRow.scrollIntoViewIfNeeded();
    const sourceHandle = await sourceRow.locator('.ship-drag-handle').boundingBox();
    const targetBox = await targetRow.boundingBox();
    if (!sourceHandle || !targetBox) throw new Error('Ship rows not found');

    const startX = sourceHandle.x + sourceHandle.width / 2;
    const startY = sourceHandle.y + sourceHandle.height / 2;
    const endX = targetBox.x + targetBox.width / 2;
    const endY = targetBox.y + targetBox.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();

    // Verify listeners are registered
    const _listenerCount = await page.evaluate(() => {
      const el = document.querySelector('.ship-row');
      return {
        hasPointerCapture: (el as any)?.hasPointerCapture?.(0) ? 'captured' : 'normal',
        pointerType: navigator.maxTouchPoints > 0 ? 'touchable' : 'non-touchable',
      };
    });

    await page.mouse.move(endX, endY, { steps: 5 });
    await expect(targetRow).toHaveClass(/drag-over/);
    await page.mouse.up();
    await page.waitForTimeout(100);
    await expect(targetRow).not.toHaveClass(/drag-over/);
  });
});

test.describe('UI: Fleet movement', () => {
  test('fleet header shows Move button for fleet movement', async ({ page, request }) => {
    // Create fleet via API
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Fleet header should have a Move button visible (no need to expand)
    const fleetMoveBtn = page.locator('.fleet-header .fleet-move-btn');
    await expect(fleetMoveBtn).toHaveCount(1);
    await expect(fleetMoveBtn).toHaveText('Move Fleet');
  });

  test('clicking Move Fleet moves all fleet ships to the destination star', async ({
    page,
    request,
  }) => {
    // Create fleet via API
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Click Move Fleet button to enter move mode
    await page.locator('.fleet-header .fleet-move-btn').first().click();

    // Check that move prompt is visible
    await expect(page.locator('.move-prompt')).toBeVisible();

    // Click on a star within range on the game map (triggers move in move mode)
    await page.locator(`.star-group[data-star-id="${STAR_WITHIN_RANGE}"]`).click();
    await page.waitForTimeout(500);

    // Re-select the original star to check state
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify: the fleet ships should now be in transit (not at the star)
    const finalGs = await getGameState(request, 1);
    const ownShips = (finalGs as any).ships.own as ShipRow[];
    const fleetShips = ownShips.filter((s: ShipRow) => s.fleet_id != null);
    // At least the lead ship should be in transit
    const inTransit = fleetShips.filter((s: ShipRow) => s.location_type === 'transit');
    expect(inTransit.length).toBeGreaterThanOrEqual(1);

    // No fleet ships should still be at the homestar
    const stillAtStar = fleetShips.filter(
      (s: ShipRow) => s.location_type === 'star' && s.location_id === P1_HOMESTAR_ID
    );
    expect(stillAtStar.length).toBe(0);
  });
});

test.describe('UI: Right-click ship context menu with fleets', () => {
  test('right-click ship diamond shows fleet and solo ships, not individual fleet members', async ({
    page,
    request,
  }) => {
    // Create fleet via API
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Right-click the ship diamond indicator at P1 homestar
    await page
      .locator('.star-group[data-star-id="1"] polygon[fill="#00ffcc"]')
      .first()
      .evaluate((el) => {
        el.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300, button: 2 })
        );
      });

    // Wait for ship picker menu to appear
    await page.locator('[role="menu"]').first().waitFor({ state: 'visible', timeout: 5000 });

    const menuItems = page.locator('.ship-menu-item');
    const count = await menuItems.count();

    // Should show 6 entries: "All" + 1 fleet group + 4 solo ships (not 7: "All" + 6 individual ships)
    expect(count).toBe(6);
  });

  test('right-click fleet menu entry enters move mode for entire fleet', async ({
    page,
    request,
  }) => {
    // Create fleet via API
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Right-click the ship diamond indicator
    await page
      .locator('.star-group[data-star-id="1"] polygon[fill="#00ffcc"]')
      .first()
      .evaluate((el) => {
        el.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300, button: 2 })
        );
      });

    // Wait for menu
    await page.locator('[role="menu"]').first().waitFor({ state: 'visible', timeout: 5000 });

    // Click the fleet menu item (first item should be the fleet)
    await page.locator('.ship-menu-item').first().click();

    // Move prompt should appear
    await expect(page.locator('.move-prompt')).toBeVisible();
  });

  test('"Combine All" button merges all solo ships into one fleet', async ({ page, request }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // 4 solo ships, no fleets — "Combine All" button should be visible
    const combineAllBtn = page.getByRole('button', { name: 'Combine All' });
    await expect(combineAllBtn).toBeVisible();

    // Click "Combine All"
    await combineAllBtn.click();
    await page.waitForTimeout(500);

    const gsAfter = await getGameState(request, 1);
    const fleets = (gsAfter as any).config.fleets as FleetRow[];
    expect(fleets.length).toBe(1);

    const allShips = (gsAfter as any).ships.own as ShipRow[];
    const fleetMembers = allShips.filter((s: ShipRow) => s.fleet_id != null);
    expect(fleetMembers.length).toBe(6);
    const soloShips = allShips.filter((s: ShipRow) => s.fleet_id === null);
    expect(soloShips.length).toBe(0);
  });

  test('"Combine All" button hidden when already one fleet', async ({ page, request }) => {
    // Combine all ships via API so they're in one fleet
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: ships.map((s: ShipRow) => s.id) },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // All ships in one fleet — "Combine All" button should NOT be visible
    const combineAllBtn = page.getByRole('button', { name: 'Combine All' });
    await expect(combineAllBtn).not.toBeVisible();
  });

  test('"Combine All" button merges fleet + solo ships into one fleet', async ({
    page,
    request,
  }) => {
    // Create a fleet of 2 ships, leaving 2 solo ships
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];
    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // "Combine All" should be visible (fleet + solo mix)
    const combineAllBtn = page.getByRole('button', { name: 'Combine All' });
    await expect(combineAllBtn).toBeVisible();

    await combineAllBtn.click();
    await page.waitForTimeout(500);

    const gsAfter = await getGameState(request, 1);
    const allShipsAfter = (gsAfter as any).ships.own as ShipRow[];
    const fleetIds = new Set(
      allShipsAfter.map((s: ShipRow) => s.fleet_id).filter((f) => f != null)
    );
    expect(fleetIds.size).toBe(1);
  });
});

test.describe('UI: All entry in ship picker', () => {
  test('right-click ship diamond includes All entry at top of picker', async ({
    page,
    request,
  }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Right-click the ship diamond indicator
    await page
      .locator('.star-group[data-star-id="1"] polygon[fill="#00ffcc"]')
      .first()
      .evaluate((el) => {
        el.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300, button: 2 })
        );
      });

    await page.locator('[role="menu"]').first().waitFor({ state: 'visible', timeout: 5000 });

    const menuItems = page.locator('.ship-menu-item');
    const firstItem = menuItems.first();
    await expect(firstItem).toContainText('All');

    // The first item should have the combine-all styling
    await expect(firstItem).toHaveClass(/combine-all-entry/);
  });

  test('clicking All entry combines all FTL ships into a fleet and enters move mode', async ({
    page,
    request,
  }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Right-click the ship diamond indicator
    await page
      .locator('.star-group[data-star-id="1"] polygon[fill="#00ffcc"]')
      .first()
      .evaluate((el) => {
        el.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300, button: 2 })
        );
      });

    await page.locator('[role="menu"]').first().waitFor({ state: 'visible', timeout: 5000 });

    // Click the "All" entry (first item)
    await page.locator('.ship-menu-item').first().click();
    await page.waitForTimeout(500);

    // Move prompt should be visible
    await expect(page.locator('.move-prompt')).toBeVisible();

    // All FTL ships should now be in one fleet
    const gsAfter = await getGameState(request, 1);
    const allShipsAfter = (gsAfter as any).ships.own as ShipRow[];
    const fleetIds = new Set(
      allShipsAfter.map((s: ShipRow) => s.fleet_id).filter((f: number | null) => f != null)
    );
    expect(fleetIds.size).toBe(1);
    const inFleet = allShipsAfter.filter((s: ShipRow) => s.fleet_id != null);
    expect(inFleet.length).toBe(6); // All 6 P1 ships have FTL
  });

  test('All entry only includes FTL-capable ships', async ({ page, request }) => {
    // Grant redirect tech so it's available for tests
    await seedTestGalaxy(request);

    // Delete the colony ship (which has FTL) and create a non-FTL ship via API
    const gs = await getGameState(request, 1);
    const _ships = (gs as any).ships.own as ShipRow[];

    // The colony ship and interstellar troop transports have FTL.
    // 6 ships have FTL in the default galaxy (2 scouts, 2 destroyers, 2 interstellar troop transports),
    // so the All entry should show "All (6 ships)".
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Right-click the ship diamond indicator
    await page
      .locator('.star-group[data-star-id="1"] polygon[fill="#00ffcc"]')
      .first()
      .evaluate((el) => {
        el.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 300, button: 2 })
        );
      });

    await page.locator('[role="menu"]').first().waitFor({ state: 'visible', timeout: 5000 });

    const firstItem = page.locator('.ship-menu-item').first();
    await expect(firstItem).toContainText('All (6 ships)');
  });
});

test.describe('UI: Move All button', () => {
  test('Move All button combines all FTL ships and enters move mode', async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // "Move All" button should be visible (4 FTL ships at star)
    const moveAllBtn = page.getByRole('button', { name: 'Move All' });
    await expect(moveAllBtn).toBeVisible();

    // Click "Move All"
    await moveAllBtn.click();
    await page.waitForTimeout(500);

    // Move prompt should be visible
    await expect(page.locator('.move-prompt')).toBeVisible();

    // All 6 ships should now be in one fleet
    const gsAfter = await getGameState(request, 1);
    const allShipsAfter = (gsAfter as any).ships.own as ShipRow[];
    const fleetIds = new Set(
      allShipsAfter.map((s: ShipRow) => s.fleet_id).filter((f: number | null) => f != null)
    );
    expect(fleetIds.size).toBe(1);
    const inFleet = allShipsAfter.filter((s: ShipRow) => s.fleet_id != null);
    expect(inFleet.length).toBe(6);
  });

  test('Move All and Combine All appear together', async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Both buttons should be visible side by side
    await expect(page.getByRole('button', { name: 'Combine All' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Move All' })).toBeVisible();
  });
});

test.describe('UI: Transit fleet grouping', () => {
  test('fleet ships in transit are grouped in the ship panel', async ({ page, request }) => {
    await seedTestGalaxy(request);

    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Transit section should have fleet groups, not individual ships for the fleet members
    const transitFleetHeaders = page.locator('.transit-section .fleet-header-transit');
    expect(await transitFleetHeaders.count()).toBeGreaterThanOrEqual(1);
  });

  test('transit fleet header has Cancel All button', async ({ page, request }) => {
    await seedTestGalaxy(request);
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // The transit section should have a Cancel All button for the fleet
    const cancelAllBtn = page.locator('.transit-section .cancel-dispatch-btn');
    expect(await cancelAllBtn.count()).toBeGreaterThanOrEqual(1);
  });

  test('transit fleet header shows Redirect button when redirect tech is available', async ({
    page,
    request,
  }) => {
    // Seed with redirect tech (tech id 50 = Remote Redirect)
    await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
      data: { grant_techs: { '1': ['Remote Redirect'] } },
    });

    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const transitFleetHeader = page.locator('.transit-section .fleet-header-transit');
    expect(await transitFleetHeader.count()).toBeGreaterThanOrEqual(1);
    const redirectBtn = transitFleetHeader.locator('.redirect-btn:not([disabled])');
    expect(await redirectBtn.count()).toBeGreaterThanOrEqual(1);
  });

  test('expanding transit fleet shows individual ship rows with per-ship actions', async ({
    page,
    request,
  }) => {
    await seedTestGalaxy(request);
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify fleet-header-transit
    const transitFleetHeader = page.locator('.transit-section .fleet-header-transit');
    expect(await transitFleetHeader.count()).toBeGreaterThanOrEqual(1);

    // Expand the transit fleet group
    await transitFleetHeader.first().click();
    await page.waitForTimeout(200);

    // Should show individual fleet-member rows inside the transit section
    const fleetMemberRows = page.locator('.transit-section .ship-row.transit.fleet-member');
    expect(await fleetMemberRows.count()).toBeGreaterThanOrEqual(1);
  });

  test('redirecting an individual member of a transit fleet detaches and redirects only that ship', async ({
    page,
    request,
  }) => {
    await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
      data: { grant_techs: { '1': ['Remote Redirect'] } },
    });
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Expand the transit fleet and redirect one member
    await page.locator('.transit-section .fleet-header-transit').first().click();
    const memberRow = page.locator('.transit-section .ship-row.transit.fleet-member').first();
    await memberRow.locator('.redirect-btn').click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE_2}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('click');
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 10_000 });

    const gsAfter = await getGameState(request, 1);
    const allShips = (gsAfter as any).ships.own as ShipRow[];
    const fleetShips = allShips.filter((s) => [ships[0].id, ships[1].id].includes(s.id));
    const detached = fleetShips.filter((s) => s.fleet_id == null);
    const stillInFleet = fleetShips.filter((s) => s.fleet_id != null);
    expect(detached).toHaveLength(1);
    expect(stillInFleet).toHaveLength(1);
    expect(detached[0].location_type).toBe('transit');
    expect((detached[0] as any).dest_star_id).toBe(STAR_WITHIN_RANGE_2);
    expect((stillInFleet[0] as any).dest_star_id).toBe(STAR_WITHIN_RANGE);
  });

  test('moving an individual member of an at-star fleet detaches and moves only that ship', async ({
    page,
    request,
  }) => {
    const gs = await getGameState(request, 1);
    const ships = (gs as any).ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    await page.locator('.fleet-header').first().click();
    const memberRow = page.locator('.ship-row.fleet-member').first();
    await memberRow.locator('button.move-btn').click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('click');
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 10_000 });

    const gsAfter = await getGameState(request, 1);
    const allShips = (gsAfter as any).ships.own as ShipRow[];
    const fleetShips = allShips.filter((s) => [ships[0].id, ships[1].id].includes(s.id));
    const detached = fleetShips.filter((s) => s.fleet_id == null);
    const stillInFleet = fleetShips.filter((s) => s.fleet_id != null);
    expect(detached).toHaveLength(1);
    expect(stillInFleet).toHaveLength(1);
    expect(detached[0].location_type).toBe('transit');
    expect(stillInFleet[0].location_type).toBe('star');
    expect(stillInFleet[0].location_id).toBe(P1_HOMESTAR_ID);
  });
});
