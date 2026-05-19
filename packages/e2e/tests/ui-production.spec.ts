/**
 * UI E2E tests for the ship production section.
 *
 * Tests design selection, queue build, queue item display, and queue item removal.
 */

import { test, expect } from '@playwright/test';

const API = 'http://localhost:3000';

type PlanetRow = { id: number; star_id: number };

/** Wait for the loading spinner to disappear (app is ready). */
async function waitForReady(page: import('@playwright/test').Page) {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}

/** Navigate to the ship panel at the homeworld star. */
async function openShipPanel(page: import('@playwright/test').Page, request: import('@playwright/test').APIRequestContext): Promise<number> {
  const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  const state = await gs.json();
  const ownedPlanets = Object.values(state.planets.owned as Record<string, PlanetRow>);
  const homeworldStarId = ownedPlanets[0].star_id;

  await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
  await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
  await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
  return homeworldStarId;
}

test.describe('UI: ship production section', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  test('design selection shows available ship designs', async ({ page, request }) => {
    await openShipPanel(page, request);

    // The design dropdown exists in the ship panel
    const designSelect = page.locator('#build-design-select, .build-select');
    await expect(designSelect).toBeVisible({ timeout: 10_000 });

    // Options should be present
    const options = designSelect.locator('option');
    expect(await options.count()).toBeGreaterThan(0);
  });

  test('Queue Build button adds item with correct design name', async ({ page, request }) => {
    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const firstDesignName = state.config.shipDesigns[0].name;

    await openShipPanel(page, request);

    // Select first design from dropdown
    await page.selectOption('#build-design-select', { index: 0 });

    // Build button should be visible
    const buildBtn = page.locator('.build-btn');
    await expect(buildBtn).toBeVisible({ timeout: 5_000 });

    // Click queue build
    await buildBtn.click();

    // Wait for the queue item to appear
    const queueItem = page.locator('.queue-item').first();
    await expect(queueItem).toBeVisible({ timeout: 10_000 });

    // Queue item should contain the design name
    await expect(queueItem).toContainText(firstDesignName);
  });

  test('queue item displays cost and production info', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Select design and queue a ship
    await page.selectOption('#build-design-select', { index: 0 });
    await page.locator('.build-btn').click();

    const queueItem = page.locator('.queue-item').first();
    await expect(queueItem).toBeVisible({ timeout: 10_000 });

    // Verify production info is shown (progress span)
    const progress = queueItem.locator('.queue-progress');
    await expect(progress).toBeVisible();
    const progressText = await progress.textContent();
    expect(progressText).toMatch(/\d+\s*PP/);
  });

  test('queue delete button removes item from queue', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Queue a ship
    await page.selectOption('#build-design-select', { index: 0 });
    await expect(page.locator('.build-btn')).toBeVisible({ timeout: 5_000 });
    await page.locator('.build-btn').click();

    const queueItem = page.locator('.queue-item').first();
    await expect(queueItem).toBeVisible({ timeout: 10_000 });

    // Count items before
    const countBefore = await page.locator('.queue-item').count();
    expect(countBefore).toBeGreaterThan(0);

    // Delete the queue item
    const deleteBtn = queueItem.locator('.queue-delete-btn');
    await expect(deleteBtn).toBeVisible({ timeout: 5_000 });
    await deleteBtn.click();

    // Wait for queue count to decrease
    if (countBefore === 1) {
      await expect(page.locator('.queue-item')).toBeHidden({ timeout: 10_000 });
    } else {
      await expect.poll(async () => page.locator('.queue-item').count(), { timeout: 10_000 }).toBe(countBefore - 1);
    }
  });
});
