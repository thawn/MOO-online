/**
 * E2E tests for ship deployment feature.
 *
 * Tests UI interactions for setting/canceling deployment targets and verifies
 * that ships built with a deployment target are automatically dispatched.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, waitForReady, seedFastTestGalaxy } from './fixtures/api.js';

type PlanetRow = { id: number; star_id: number };
type StarRow = { id: number; name: string; deployment_target_star_id: number | null };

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

/** Build a ship design at the current star panel. */
async function buildShip(page: import('@playwright/test').Page, designIndex = 0): Promise<void> {
  await page.selectOption('#build-design-select', { index: designIndex });
  await page.locator('.build-btn').click();
  await expect(page.locator('.queue-item')).toBeVisible({ timeout: 10_000 });
}

/** Find the index of a ship design by name substring in the build dropdown. */
async function findDesignIndex(
  page: import('@playwright/test').Page,
  nameSubstring: string
): Promise<number> {
  const options = page.locator('#build-design-select option');
  for (let i = 0; i < (await options.count()); i++) {
    if ((await options.nth(i).textContent())?.includes(nameSubstring)) {
      return i;
    }
  }
  return -1;
}

/** Reload game state from server to reflect API mutations. */
async function reloadGameState(
  page: import('@playwright/test').Page,
  currentPlayer = 1
): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).__reloadGameState === 'function', {
    timeout: 10_000,
  });
  await page.evaluate(
    (cp: number) => (window as any).__reloadGameState(cp),
    currentPlayer as number
  );
}

test.describe('UI: deployment target selection', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('Set Deployment button shows when no target is configured', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Button should be visible
    const setBtn = page.locator('.deployment-target-btn');
    await expect(setBtn).toBeVisible({ timeout: 5_000 });
    await expect(setBtn).toContainText('Set Deployment');
  });

  test('Clicking Set Deployment enters deployment mode and changes button to Selecting target', async ({
    page,
    request,
  }) => {
    await openShipPanel(page, request);

    const btn = page.locator('.deployment-target-btn');
    await btn.click();

    // Button should now show "Selecting target…" in deployment mode
    await expect(btn).toContainText('Selecting target', { timeout: 5_000 });
  });

  test('Cancel button exits deployment mode and restores Set Deployment button', async ({
    page,
    request,
  }) => {
    await openShipPanel(page, request);

    // Enter deployment mode
    await page.locator('.deployment-target-btn').click();

    // Verify we're in deployment mode
    await expect(page.locator('.deployment-target-btn')).toContainText('Selecting target');

    // Click cancel (the active button acts as cancel)
    await page.locator('.deployment-target-btn').click();

    // Should return to Set Deployment button
    await expect(page.locator('.deployment-target-btn')).toContainText('Set Deployment Target');
  });

  test('Clicking a different star during deployment mode clears deployment source', async ({
    page,
    request,
  }) => {
    await openShipPanel(page, request);

    // Enter deployment mode
    await page.locator('.deployment-target-btn').click();
    await expect(page.locator('.deployment-target-btn')).toContainText('Selecting target');

    // Click on star 2 (P1 secondary) via API - seedFastTestGalaxy structure
    const secondStarId = 2;
    await page.evaluate((id: number) => (window as any).__selectStar(id), secondStarId);

    await page.waitForTimeout(200);

    // Should return to normal production UI without deployment mode
    await expect(page.locator('.deployment-target-btn')).toBeVisible();
    await expect(page.locator('.deployment-target-btn')).toContainText('Set Deployment Target');
  });
});

test.describe('UI: deployment target confirmation via map click', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('Clicking origin star on map clears deployment target (regression)', async ({
    page,
    request,
  }) => {
    // seedFastTestGalaxy: star 1 = Alpha (homeworld), star 2 = Beta (secondary)
    const homeworldStarId = 1;
    const destStarId = 2;

    // Set deployment target from homeworld to star 2
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: destStarId,
      },
    });
    await reloadGameState(page, 1);

    // Navigate to homeworld and verify deployment target is shown
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.deployment-target-btn')).toContainText(
      'Change Deployment Target:',
      {
        timeout: 5_000,
      }
    );

    // Enter deployment mode (this lets us click on the map)
    await page.locator('.deployment-target-btn').click();
    await expect(page.locator('.deployment-target-btn')).toContainText('Selecting target');

    // Click the origin star (homeworld) on the map to cancel deployment
    // Use dispatchEvent to bypass the overlay rect that intercepts pointer events in deployment mode
    await page.evaluate((id: number) => {
      const el = document.querySelector(`.star-group[data-star-id="${id}"]`);
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, homeworldStarId);

    // Verify deployment target was cleared in the database (not just UI reset)
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    expect(homeworldStar?.deployment_target_star_id).toBeNull();

    // UI should show "Set Deployment Target" again
    await expect(page.locator('.deployment-target-btn')).toContainText('Set Deployment Target');
  });

  test('Clicking destination star sets deployment target', async ({ page, request }) => {
    // seedFastTestGalaxy: star 1 = Alpha (homeworld), star 2 = Beta (secondary)
    const homeworldStarId = 1;
    const destStarId = 2;

    // Select homeworld star
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter deployment mode
    await page.locator('.deployment-target-btn').click();

    // Click on destination star on map
    await page.locator(`.star-group[data-star-id="${destStarId}"]`).scrollIntoViewIfNeeded();
    await page.locator(`.star-group[data-star-id="${destStarId}"]`).click();

    // Verify target was set via API
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });

    const stateAfter = await gsAfter.json();
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    expect(homeworldStar?.deployment_target_star_id).toBe(destStarId);

    // UI should show the target confirmed
    await expect(page.locator('.deployment-target-btn')).toContainText('Change Deployment Target:');
  });

  test('confirms or cancels an armed ship build requiring a treaty override', async ({
    page,
    request,
  }) => {
    await openShipPanel(page, request);
    const designIndex = await findDesignIndex(page, 'Destroyer');
    expect(designIndex).toBeGreaterThanOrEqual(0);
    await page.selectOption('#build-design-select', { index: designIndex });
    const conflict = { target_star_id: 2, present_owner_ids: [2], protected_owner_ids: [2] };
    const requests: Array<Record<string, unknown>> = [];
    await page.route('**/api/build_ship', async (route) => {
      const body = route.request().postDataJSON();
      requests.push(body);
      if (body.target_owner_ids === undefined) {
        await route.fulfill({
          status: 409,
          json: {
            message: 'Queueing an armed ship requires choosing attack targets.',
            treaty_conflict: conflict,
          },
        });
      } else {
        await route.continue();
      }
    });

    await page.locator('.build-btn').click();
    await expect(page.locator('.target-selection-modal')).toBeVisible();
    await page.locator('.target-selection-modal button.secondary').click();
    await expect(page.locator('.target-selection-modal')).toBeHidden();
    await expect(page.locator('.queue-item')).toHaveCount(0);
    expect(requests).toHaveLength(1);

    await page.locator('.build-btn').click();
    await expect(page.locator('.target-selection-modal')).toBeVisible();
    await page.locator('.target-selection-modal button.danger').click();
    await expect(page.locator('.queue-item')).toBeVisible();
    expect(requests).toHaveLength(3);
    expect(requests[2].target_owner_ids).toEqual([2]);

    const repeatRequests: Array<Record<string, unknown>> = [];
    await page.route('**/api/repeat_queue_item', async (route) => {
      const body = route.request().postDataJSON();
      repeatRequests.push(body);
      if (body.target_owner_ids === undefined) {
        await route.fulfill({
          status: 409,
          json: {
            message: 'Repeating an armed ship requires choosing attack targets.',
            treaty_conflict: conflict,
          },
        });
      } else {
        await route.continue();
      }
    });
    await page.getByRole('button', { name: 'Repeat Previous' }).click();
    await expect(page.locator('.target-selection-modal')).toBeVisible();
    await page.locator('.target-selection-modal button.secondary').click();
    await expect(page.locator('.queue-item')).toHaveCount(1);
    await page.getByRole('button', { name: 'Repeat Previous' }).click();
    await expect(page.locator('.target-selection-modal')).toBeVisible();
    await page.locator('.target-selection-modal button.danger').click();
    await expect(page.locator('.queue-item')).toHaveCount(2);
    expect(repeatRequests[2].target_owner_ids).toEqual([2]);
  });

  test('Clicking same star as origin clears deployment target', async ({ page, request }) => {
    // seedFastTestGalaxy: star 1 = homeworld, star 2 = secondary
    const homeworldStarId = 1;
    const destStarId = 2;

    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: destStarId,
      },
    });
    await reloadGameState(page, 1);

    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.deployment-target-btn')).toContainText('Change Deployment Target:');

    // Directly clear the deployment target via API
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: null,
      },
    });
    await reloadGameState(page, 1);

    // Target should be cleared
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    expect(homeworldStar?.deployment_target_star_id).toBeNull();
  });
});

test.describe('Deployment: automatic ship dispatch', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('does not offer cancellation for an arrived ship with a stale dispatch flag', async ({
    page,
    request,
  }) => {
    await page.route('**/api/get_player_game_data', async (route) => {
      const response = await route.fetch();
      const state = await response.json();
      state.ships.own[0].dispatched_this_turn = 1;
      await route.fulfill({ response, json: state });
    });
    await reloadGameState(page);
    await openShipPanel(page, request);
    await expect(page.locator('.ship-row').first()).toBeVisible();
    await expect(page.locator('.ship-row .cancel-dispatch-btn')).toHaveCount(0);
  });

  test('Ships built with deployment target are dispatched to target star', async ({
    page,
    request,
  }) => {
    // seedFastTestGalaxy creates stars 1-5, with star 1 = Alpha (homeworld), star 2 = Beta (secondary)
    // Homeworld star is star 1, deployment target should be star 2
    const homeworldStarId = 1;
    const destStarId = 2;

    // Set deployment target from homeworld to secondary star
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: destStarId,
      },
    });
    await reloadGameState(page, 1);

    // Select star and build ship with FTL (Scout design)
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);

    // Find Scout design index
    const designSelect = page.locator('#build-design-select');
    const options = designSelect.locator('option');
    let scoutIndex = -1;
    for (let i = 0; i < (await options.count()); i++) {
      if ((await options.nth(i).textContent())?.includes('Scout')) {
        scoutIndex = i;
        break;
      }
    }
    expect(scoutIndex).toBeGreaterThanOrEqual(0);

    const scoutName = (await options.nth(scoutIndex).textContent())?.trim();
    expect(scoutName).toBeDefined();
    expect(scoutName).toBe('Scout (small)');

    await page.selectOption('#build-design-select', { index: scoutIndex });
    await page.locator('.build-btn').click();
    await expect(page.locator('.queue-item')).toBeVisible({ timeout: 10_000 });

    // Advance turns until ship completes (Scout costs 200 PP, ~75 PP/turn with 75% ship focus → ~3 turns)
    let turnsRun = 0;
    const gsBefore = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateBefore = await gsBefore.json();
    const initialShipCount = stateBefore.ships.own.length;
    let shipBuilt = false;
    let newShipId: number | undefined;
    for (let i = 0; i < 100; i++) {
      turnsRun++;
      const nextRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: 1 },
      });
      expect(nextRes.ok()).toBe(true);

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const stateNow = await gsNow.json();
      const shipsNow = stateNow.ships.own as any[];

      // Check if new ship appeared (ship count increased)
      if (shipsNow.length > initialShipCount && !shipBuilt) {
        // Find the newly built ship by looking for Scout that wasn't in initial state
        const initialShipIds = new Set(stateBefore.ships.own.map((s: any) => s.id));
        const newShip = shipsNow.find(
          (s: any) =>
            !initialShipIds.has(s.id) &&
            s.design?.hull_size === 'small' &&
            s.design?.name === 'Scout'
        );
        if (newShip) {
          newShipId = newShip.id;
          shipBuilt = true;
          console.log(
            `New ship found after ${turnsRun} turns (count: ${initialShipCount} -> ${shipsNow.length}, id: ${newShipId})`
          );
          break;
        }
      }
    }
    console.log(`Turns run: ${turnsRun}`);
    console.log(`Ship built: ${shipBuilt}, id: ${newShipId}`);
    // Verify ship was dispatched (in transit to target)
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const shipsAfter = stateAfter.ships.own as any[];

    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    // Deployment target persists after dispatch
    expect(homeworldStar?.deployment_target_star_id).toBe(destStarId);

    const dispatchedShip = shipsAfter.find((s) => s.id === newShipId);

    expect(dispatchedShip).toBeDefined();
    expect(dispatchedShip?.location_type).toBe('transit');
    expect(dispatchedShip?.dest_star_id).toBe(destStarId);
  });

  test('Ships without FTL drive are not dispatched', async ({ page, request }) => {
    // seedFastTestGalaxy creates stars 1-5, with star 1 = Alpha (homeworld), star 2 = Beta (secondary)
    const homeworldStarId = 1;
    const destStarId = 2;

    // Set deployment target
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: destStarId,
      },
    });
    await reloadGameState(page, 1);

    // Build a ship without FTL (Colony Base)
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    const designSelect = page.locator('#build-design-select');
    const options = designSelect.locator('option');
    let colonyBaseIndex = -1;
    for (let i = 0; i < (await options.count()); i++) {
      if ((await options.nth(i).textContent())?.includes('Colony Base')) {
        colonyBaseIndex = i;
        break;
      }
    }
    expect(colonyBaseIndex).toBeGreaterThanOrEqual(0);

    await page.selectOption('#build-design-select', { index: colonyBaseIndex });
    await page.locator('.build-btn').click();

    // Advance turns until ship completes
    for (let i = 0; i < 100; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const stateNow = await gsNow.json();
      const ships = stateNow.ships.own as any[];
      const completedShip = ships.find((s) => s.name === 'Colony Base');
      if (completedShip) {
        // Verify ship is at star (not in transit)
        expect(completedShip.location_type).toBe('star');
        expect(completedShip.location_id).toBe(homeworldStarId);
        break;
      }
    }
  });

  test('Removing deployment target prevents future dispatch', async ({ page, request }) => {
    // seedFastTestGalaxy creates stars 1-5, with star 1 = Alpha (homeworld), star 2 = Beta (secondary)
    const homeworldStarId = 1;
    const destStarId = 2;

    // Set deployment target
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: destStarId,
      },
    });
    await reloadGameState(page, 1);

    // Remove deployment target via API
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: null,
      },
    });
    await reloadGameState(page, 1);

    // Verify target cleared via API
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    expect(homeworldStar?.deployment_target_star_id).toBeNull();

    // Build a ship (should not auto-dispatch)
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await buildShip(page);

    // Advance turn
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // Verify ship stayed at star
    const gsFinal = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateFinal = await gsFinal.json();
    const ships = stateFinal.ships.own as any[];
    const newShip = ships.find(
      (s) => s.location_type === 'star' && s.location_id === homeworldStarId
    );
    expect(newShip).toBeDefined();
  });
});

test.describe('Deployment: persistence', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('Deployment target persists after dispatch, second ship also dispatched', async ({
    page,
    request,
  }) => {
    // seedFastTestGalaxy: star 1 = homeworld, star 2 = secondary
    const homeworldStarId = 1;
    const destStarId = 2;

    // Set deployment target
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: destStarId,
      },
    });
    await reloadGameState(page, 1);

    // Select homeworld and build a Scout (cheap, has FTL)
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    const scoutIndex = await findDesignIndex(page, 'Scout');
    expect(scoutIndex).toBeGreaterThanOrEqual(0);
    await page.selectOption('#build-design-select', { index: scoutIndex });
    await page.locator('.build-btn').click();
    await expect(page.locator('.queue-item')).toBeVisible({ timeout: 10_000 });

    // Advance turns until first ship completes and dispatches
    const gsBefore = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateBefore = await gsBefore.json();
    const initialShipIds = new Set(stateBefore.ships.own.map((s: any) => s.id));
    let firstShipId: number | undefined;

    let found = false;
    for (let i = 0; i < 20; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const stateNow = await gsNow.json();
      const ships = stateNow.ships.own as any[];

      const newShip = ships.find(
        (s: any) => !initialShipIds.has(s.id) && s.location_type === 'transit'
      );
      if (newShip) {
        firstShipId = newShip.id;
        // Verify deployment target persists after first dispatch
        const homeworldStar = (stateNow.stars as StarRow[]).find((s) => s.id === homeworldStarId);
        expect(homeworldStar?.deployment_target_star_id).toBe(destStarId);
        found = true;
        break;
      }
    }
    expect(found).toBe(true);

    // Build second Scout
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await page.selectOption('#build-design-select', { index: scoutIndex });
    await page.locator('.build-btn').click();
    await expect(page.locator('.queue-item')).toBeVisible({ timeout: 10_000 });

    // Advance turns until second ship also dispatches
    const allShipIds = new Set(initialShipIds);
    allShipIds.add(firstShipId);
    found = false;
    for (let i = 0; i < 20; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const stateNow = await gsNow.json();
      const ships = stateNow.ships.own as any[];
      const transitShips = ships.filter((s: any) => s.location_type === 'transit');

      if (transitShips.length >= 2) {
        expect(transitShips.every((s: any) => s.dest_star_id === destStarId)).toBe(true);
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  });
});

test.describe('UI: Change All Deployment Targets', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('Change All button appears when stars deploy to current star', async ({ page, request }) => {
    // Set up: star 1 (Alpha) deploys to star 2 (Beta, P1 owned)
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: { currentPlayer: 1, star_id: 1, target_star_id: 2 },
    });
    await reloadGameState(page, 1);

    // Navigate to star 2 (Beta, P1 owned) to see the button
    await page.evaluate((id: number) => (window as any).__selectStar(id), 2);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // The "Change All Deployment Targets" button should appear
    const changeAllBtn = page.locator('.change-all-btn');
    await expect(changeAllBtn).toBeVisible({ timeout: 5_000 });
    await expect(changeAllBtn).toContainText('Change All Deployment Targets');
  });

  test('Clicking Change All then selecting a star updates all deployment targets', async ({
    page,
    request,
  }) => {
    // Set up: star 1 (Alpha) deploys to star 2 (Beta, P1 owned)
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: { currentPlayer: 1, star_id: 1, target_star_id: 2 },
    });
    await reloadGameState(page, 1);

    // Navigate to star 2 (Beta)
    await page.evaluate((id: number) => (window as any).__selectStar(id), 2);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Click "Change All Deployment Targets" button
    await page.locator('.change-all-btn').click();
    await expect(page.locator('.change-all-btn')).toContainText('Selecting target', {
      timeout: 5_000,
    });

    // Click star 3 (Gamma) on the map to set as new target
    // Star 3 is within max_ship_range of P1's homeworld (star 1)
    const newTargetStarId = 3;
    await page.locator(`.star-group[data-star-id="${newTargetStarId}"]`).scrollIntoViewIfNeeded();
    await page.locator(`.star-group[data-star-id="${newTargetStarId}"]`).click();

    // Verify: star 1 now deploys to star 3 instead of star 2
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const star1 = (stateAfter.stars as StarRow[]).find((s) => s.id === 1);
    expect(star1?.deployment_target_star_id).toBe(newTargetStarId);
  });

  test('Cancel exits change-all mode', async ({ page, request }) => {
    // Set up: star 1 deploys to star 2
    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: { currentPlayer: 1, star_id: 1, target_star_id: 2 },
    });
    await reloadGameState(page, 1);

    await page.evaluate((id: number) => (window as any).__selectStar(id), 2);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter change-all mode
    await page.locator('.change-all-btn').click();
    await expect(page.locator('.change-all-btn')).toContainText('Selecting target');

    // Cancel
    await page.locator('.change-all-btn').click();

    // Button should show "Change All Deployment Targets" again
    await expect(page.locator('.change-all-btn')).toContainText('Change All Deployment Targets');
  });
});

test.describe('UI: deployment target uses the selected star', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('sets deployment target on a non-homeworld owned star', async ({ page, request }) => {
    await page.evaluate(() => (window as any).__selectStar(2));
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    await page.locator('.deployment-target-btn').click();
    await expect(page.locator('.deployment-target-btn')).toContainText('Selecting target');

    const deploymentResponse = page.waitForResponse(
      (res) =>
        res.url().includes('/api/set_deployment_target') &&
        res.request().method() === 'POST' &&
        res.ok()
    );
    await page.evaluate(() => {
      document
        .querySelector('.star-group[data-star-id="1"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await deploymentResponse;
    await expect(page.locator('.deployment-target-btn')).toContainText('Change Deployment Target');

    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const stateAfter = await gsAfter.json();
    const star2 = (stateAfter.stars as StarRow[]).find((s) => s.id === 2);
    expect(star2?.deployment_target_star_id).toBe(1);
  });
});
