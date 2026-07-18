/**
 * UI E2E tests for the ship production section.
 *
 * Tests design selection, queue build, queue item display, and queue item removal.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, waitForReady } from './fixtures/api.js';

type PlanetRow = { id: number; star_id: number };

/** Navigate to the ship panel at the homeworld star. */
async function openShipPanel(
  page: import('@playwright/test').Page,
  request: import('@playwright/test').APIRequestContext
): Promise<number> {
  const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer: 1 },
  });
  const state = await gs.json();
  const ownedPlanets = Object.values(state.planets.owned as Record<string, PlanetRow>);
  const homeworldStarId = ownedPlanets[0].star_id;

  await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
    timeout: 10_000,
  });
  await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
  await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
  return homeworldStarId;
}

test.describe('UI: ship production section', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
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
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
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
      await expect
        .poll(async () => page.locator('.queue-item').count(), { timeout: 10_000 })
        .toBe(countBefore - 1);
    }
  });

  test('drag-down reorder places item in correct position', async ({ page, request }) => {
    const starId = await openShipPanel(page, request);

    // Queue three ships
    for (let i = 0; i < 3; i++) {
      await page.selectOption('#build-design-select', { index: 0 });
      await page.locator('.build-btn').click();
      await expect(page.locator('.queue-item').nth(i)).toBeVisible({ timeout: 10_000 });
    }

    // Capture IDs before drag
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, any>;
    const queueBefore = state.config.shipBuildQueues[String(starId)] as Array<{ id: number }>;
    expect(queueBefore).toHaveLength(3);
    const [idA, idB, idC] = queueBefore.map((i) => i.id);

    // Drag first item (A) onto third item (C) using pointer events on drag handle
    const firstItem = page.locator('.queue-item').nth(0);
    const thirdItem = page.locator('.queue-item').nth(2);
    await thirdItem.scrollIntoViewIfNeeded();
    const firstHandle = await firstItem.locator('.queue-drag-handle').boundingBox();
    const thirdBox = await thirdItem.boundingBox();
    if (!firstHandle || !thirdBox) throw new Error('Queue items not found');

    const startX = firstHandle.x + firstHandle.width / 2;
    const startY = firstHandle.y + firstHandle.height / 2;
    const endX = thirdBox.x + thirdBox.width / 2;
    const endY = thirdBox.y + thirdBox.height / 2;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();

    // Wait for the UI to update
    await page.waitForTimeout(1_000);

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = (await gsAfter.json()) as Record<string, any>;
    const queueAfter = stateAfter.config.shipBuildQueues[String(starId)] as Array<{ id: number }>;
    expect(queueAfter).toHaveLength(3);
    // A was dragged to the position of C (drag-down): A takes C's slot → B, A, C
    expect(queueAfter.map((i) => i.id)).toEqual([idB, idA, idC]);
  });

  test('drag-up reorder places item in correct position', async ({ page, request }) => {
    const starId = await openShipPanel(page, request);

    // Queue three ships
    for (let i = 0; i < 3; i++) {
      await page.selectOption('#build-design-select', { index: 0 });
      await page.locator('.build-btn').click();
      await expect(page.locator('.queue-item').nth(i)).toBeVisible({ timeout: 10_000 });
    }

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, any>;
    const queueBefore = state.config.shipBuildQueues[String(starId)] as Array<{ id: number }>;
    expect(queueBefore).toHaveLength(3);
    const [idA, idB, idC] = queueBefore.map((i) => i.id);

    // Drag third item (C) onto first item (A) using pointer events on drag handle
    // Scroll into view first since the queue may extend below viewport
    const thirdItem = page.locator('.queue-item').nth(2);
    await thirdItem.scrollIntoViewIfNeeded();
    const firstItem = page.locator('.queue-item').nth(0);
    const thirdHandle = await thirdItem.locator('.queue-drag-handle').boundingBox();
    const firstBox = await firstItem.boundingBox();
    if (!thirdHandle || !firstBox) throw new Error('Queue items not found');

    const startX = thirdHandle.x + thirdHandle.width / 2;
    const startY = thirdHandle.y + thirdHandle.height / 2;
    const endX = firstBox.x + firstBox.width / 2;
    const endY = firstBox.y + firstBox.height / 2;

    await page.mouse.move(startX, startY);

    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();

    // Wait for the UI to update
    await page.waitForTimeout(1_000);

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = (await gsAfter.json()) as Record<string, any>;
    const queueAfter = stateAfter.config.shipBuildQueues[String(starId)] as Array<{ id: number }>;
    expect(queueAfter).toHaveLength(3);
    // C dragged onto A (drag-up): C takes A's slot → C, A, B
    expect(queueAfter.map((i) => i.id)).toEqual([idC, idA, idB]);
  });

  test('drag-to-end reorder moves item to the end of the queue', async ({ page, request }) => {
    const starId = await openShipPanel(page, request);

    // Queue three ships
    for (let i = 0; i < 3; i++) {
      await page.selectOption('#build-design-select', { index: 0 });
      await page.locator('.build-btn').click();
      await expect(page.locator('.queue-item').nth(i)).toBeVisible({ timeout: 10_000 });
    }

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, any>;
    const queueBefore = state.config.shipBuildQueues[String(starId)] as Array<{ id: number }>;
    expect(queueBefore).toHaveLength(3);
    const [idA, idB, idC] = queueBefore.map((i) => i.id);

    // Drag first item (A) to the end zone below the last item
    const firstItem = page.locator('.queue-item').nth(0);
    const lastItem = page.locator('.queue-item').nth(2);
    await lastItem.scrollIntoViewIfNeeded();
    const firstHandle = await firstItem.locator('.queue-drag-handle').boundingBox();
    const lastBox = await lastItem.boundingBox();
    if (!firstHandle || !lastBox) throw new Error('Queue items not found');

    const startX = firstHandle.x + firstHandle.width / 2;
    const startY = firstHandle.y + firstHandle.height / 2;
    // Target a point below the last queue item (where the end zone should be)
    const endX = lastBox.x + lastBox.width / 2;
    const endY = lastBox.y + lastBox.height + 8;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();

    // Wait for the UI to update
    await page.waitForTimeout(1_000);

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = (await gsAfter.json()) as Record<string, any>;
    const queueAfter = stateAfter.config.shipBuildQueues[String(starId)] as Array<{ id: number }>;
    expect(queueAfter).toHaveLength(3);
    // A dragged to end: B, C, A
    expect(queueAfter.map((i) => i.id)).toEqual([idB, idC, idA]);
  });
});

test.describe('UI: queue item ETA with repeat/trade goods', () => {
  test.beforeEach(async ({ request, page }) => {
    const state = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Set ship resources to 50 on the homeworld planet so shipPp > 0 for ETA testing
    const gameData = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gdState = await gameData.json();
    const ownedPlanets = Object.values(
      (gdState as Record<string, any>).planets.owned as Record<string, PlanetRow>
    );
    const homeworldPlanetId = ownedPlanets[0].id;

    // Set ship resources slider to give production output (>0 shipPp)
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [String(homeworldPlanetId)]: {
            shipResources: 80,
            industryResources: 20,
            ecoResources: 0,
          },
        },
      },
    });
  });

  test('ships after repeat item show infinite ETA', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Queue first ship
    await page.selectOption('#build-design-select', { index: 0 });
    await page.locator('.build-btn').click();
    await expect(page.locator('.queue-item')).toHaveCount(1, { timeout: 10_000 });

    // Queue repeat
    await page.locator('.repeat-btn').click();
    await expect(page.locator('.queue-item')).toHaveCount(2, { timeout: 10_000 });

    // Queue another ship
    await page.selectOption('#build-design-select', { index: 1 });
    await page.locator('.build-btn').click();
    await expect(page.locator('.queue-item')).toHaveCount(3, { timeout: 10_000 });

    const queueItems = page.locator('.queue-item');

    // First ship (before repeat) should have a finite ETA (not infinity)
    const firstProgress = queueItems.nth(0).locator('.queue-progress');
    await expect(firstProgress).toBeVisible({ timeout: 10_000 });
    expect(await firstProgress.textContent()).not.toMatch(/∞/);

    // Repeat item should show the repeat label
    const repeatItem = queueItems.nth(1);
    await expect(repeatItem.locator('.queue-gen-info')).toBeVisible();
    expect(await repeatItem.locator('.queue-gen-info').textContent()).toBe('Repeat');

    // Third item (after repeat) should show infinite
    const thirdProgress = queueItems.nth(2).locator('.queue-progress');
    await expect(thirdProgress).toBeVisible();
    expect(await thirdProgress.textContent()).toMatch(/∞/);
  });
});
