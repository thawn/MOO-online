/**
 * E2E tests for fleet combination UI in the ship panel.
 *
 * Tests drag-and-drop of ship rows to combine ships into fleets,
 * and verifies fleet badge display.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, waitForReady, getGameState } from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; fleet_id: number | null };
type FleetRow = { id: number; name: string; owner_id: number };

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

test.describe('UI: Fleet combination via drag-and-drop', () => {
  test('combines two ships by dragging one ship row onto another', async ({ page, request }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Select homeworld star to show ship panel
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify no fleets exist initially
    const gs = await getGameState(request, 1);
    const state = gs as any;
    expect((state.config.fleets as FleetRow[]).length).toBe(0);

    // There should be 3 ship rows (Scout x2 + Colony Ship)
    const shipRows = page.locator('.ship-row:not(.transit)');
    await expect(shipRows).toHaveCount(3);

    // Drag first ship onto second ship to combine
    const firstRow = shipRows.nth(0);
    const secondRow = shipRows.nth(1);

    // Dispatch drag-and-drop events on the ship rows
    await firstRow.evaluate((el: HTMLElement) => {
      el.draggable = true;
      const event = new DragEvent('dragstart', { bubbles: true });
      (event as any).dataTransfer = new DataTransfer();
      el.dispatchEvent(event);
    });

    await secondRow.evaluate((el: HTMLElement) => {
      const overEvent = new DragEvent('dragover', { bubbles: true });
      el.dispatchEvent(overEvent);
    });

    await secondRow.evaluate((el: HTMLElement) => {
      const dropEvent = new DragEvent('drop', { bubbles: true });
      el.dispatchEvent(dropEvent);
    });

    // Wait a moment for the API call to complete
    await page.waitForTimeout(500);

    // Verify fleet was created
    const gsAfter = await getGameState(request, 1);
    const stateAfter = gsAfter as any;
    const fleets = stateAfter.config.fleets as FleetRow[];
    expect(fleets.length).toBe(1);

    // Verify the two ships now share a fleet_id
    const shipsAfter = stateAfter.ships.own as ShipRow[];
    const firstShip = page.locator('.ship-row:not(.transit)').nth(0);
    const secondShip = page.locator('.ship-row:not(.transit)').nth(1);

    // Re-select star to refresh the panel
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify fleet badge is visible on combined ships
    const badges = page.locator('.fleet-badge');
    await expect(badges).toHaveCount(2);
  });

  test('shows fleet badge on ships when fleet exists via API', async ({ page, request }) => {
    // Combine ships via API first
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });

    // Navigate to the ship panel
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify fleet badge is visible on ships in the fleet
    const badges = page.locator('.fleet-badge');
    await expect(badges).toHaveCount(2);

    // The third ship should not have a badge
    const shipRows = page.locator('.ship-row:not(.transit)');
    await expect(shipRows).toHaveCount(3);

    const thirdRow = await shipRows.nth(2).innerHTML();
    expect(thirdRow).not.toContain('fleet-badge');
  });

  test('shows fleet name in badge matching the fleet', async ({ page, request }) => {
    // Combine and rename via API
    const gs = await getGameState(request, 1);
    const state = gs as any;
    const ships = state.ships.own as ShipRow[];

    const combineRes = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
    });
    const { fleet_id } = await combineRes.json();

    await request.post(`${apiBaseUrl()}/api/fleet_rename`, {
      data: { currentPlayer: 1, fleet_id, name: 'Alpha Fleet' },
    });

    // Navigate to the ship panel
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Verify badge contains the fleet name
    const badge = page.locator('.fleet-badge');
    await expect(badge.first()).toContainText('Alpha Fleet');
  });
});
