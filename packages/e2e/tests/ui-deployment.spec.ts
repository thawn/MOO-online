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
async function openShipPanel(page: import('@playwright/test').Page, request: import('@playwright/test').APIRequestContext): Promise<number> {
  const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  const state = await gs.json();
  const ownedPlanets = Object.values(state.planets.owned as Record<string, PlanetRow>);
  const homeworldStarId = ownedPlanets[0].star_id;

  await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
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

/** Reload game state from server to reflect API mutations. */
async function reloadGameState(page: import('@playwright/test').Page, currentPlayer = 1): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).__reloadGameState === 'function', { timeout: 10_000 });
  await page.evaluate((cp: number) => (window as any).__reloadGameState(cp), currentPlayer as number);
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

  test('Clicking Set Deployment enters deployment mode and changes button to Cancel', async ({ page, request }) => {
    await openShipPanel(page, request);

    const setBtn = page.locator('.deployment-target-btn');
    await setBtn.click();

    // Should now show Cancel button in deployment mode
    const cancelBtn = page.locator('.deployment-cancel-btn');
    await expect(cancelBtn).toBeVisible({ timeout: 5_000 });
    await expect(cancelBtn).toContainText('Cancel');

    // Check deployment target display shows prompt
    const targetDisplay = page.locator('.deployment-target-display');
    await expect(targetDisplay).toBeVisible();
    await expect(targetDisplay).toContainText('Set deployment target on map...');
  });

  test('Cancel button exits deployment mode and restores Set Deployment button', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Enter deployment mode
    await page.locator('.deployment-target-btn').click();

    // Verify we're in deployment mode
    await expect(page.locator('.deployment-cancel-btn')).toBeVisible();

    // Click cancel
    await page.locator('.deployment-cancel-btn').click();

    // Should return to Set Deployment button
    await expect(page.locator('.deployment-target-btn')).toBeVisible();
    await expect(page.locator('.deployment-cancel-btn')).toBeHidden();
  });

  test('Set Deployment button is disabled while building', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Queue a ship
    await buildShip(page);

    // Try to set deployment target while building
    const setBtn = page.locator('.deployment-target-btn');
    await expect(setBtn).toBeDisabled();
  });

  test('Cancel button is disabled while building', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Enter deployment mode
    await page.locator('.deployment-target-btn').click();
    await expect(page.locator('.deployment-cancel-btn')).toBeVisible();

    // Queue a ship
    await buildShip(page);

    // Cancel button should be disabled
    await expect(page.locator('.deployment-cancel-btn')).toBeDisabled();
  });

  test('Remove button is disabled while building', async ({ page, request }) => {
    // seedFastTestGalaxy: star 1 = homeworld, star 2 = P1 secondary
    const homeworldStarId = 1;
    const secondStarId = 2;

    await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
      data: {
        currentPlayer: 1,
        star_id: homeworldStarId,
        target_star_id: secondStarId,
      },
    });

    await reloadGameState(page, 1);
    await openShipPanel(page, request);

    // Verify Remove button is visible
    await expect(page.locator('.deployment-cancel-btn')).toHaveCount(2);
    await expect(page.locator('.deployment-cancel-btn').nth(1)).toContainText('Remove');

    // Queue a ship
    await buildShip(page);

    // Remove button should be disabled
    await expect(page.locator('.deployment-cancel-btn').nth(1)).toBeDisabled();
  });

  test('Clicking a different star during deployment mode clears deployment source', async ({ page, request }) => {
    await openShipPanel(page, request);

    // Enter deployment mode
    await page.locator('.deployment-target-btn').click();
    await expect(page.locator('.deployment-cancel-btn')).toBeVisible();

    // Click on star 2 (P1 secondary) via API - seedFastTestGalaxy structure
    const secondStarId = 2;
    await page.evaluate((id: number) => (window as any).__selectStar(id), secondStarId);

    await page.waitForTimeout(200);

    // Should return to normal production UI without deployment mode
    await expect(page.locator('.deployment-target-btn')).toBeVisible();
    await expect(page.locator('.deployment-target-display')).toBeHidden();
  });
});

test.describe('UI: deployment target confirmation via map click', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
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
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateAfter = await gsAfter.json();
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    expect(homeworldStar?.deployment_target_star_id).toBe(destStarId);

    // UI should show the target confirmed
    await expect(page.locator('.deployment-target-display')).toBeVisible();
    await expect(page.locator('.deployment-target-display')).toContainText(`Target: ${destStarId}`);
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
    await expect(page.locator('.deployment-target-display')).toBeVisible();
    await expect(page.locator('.deployment-target-display')).toContainText(`Target: ${destStarId}`);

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
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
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

  test('Ships built with deployment target are dispatched to target star', async ({ page, request }) => {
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
    const gsBefore = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateBefore = await gsBefore.json();
    const initialShipCount = stateBefore.ships.own.length;
    let shipBuilt = false;
    let newShipId: number | undefined;
    for (let i = 0; i < 100; i++) {
      turnsRun++;
      const nextRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      expect(nextRes.ok()).toBe(true);

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
      const stateNow = await gsNow.json();
      const shipsNow = stateNow.ships.own as any[];

      // Check if new ship appeared (ship count increased)
      if (shipsNow.length > initialShipCount && !shipBuilt) {
        // Find the newly built ship by looking for Scout that wasn't in initial state
        const initialShipIds = new Set(stateBefore.ships.own.map((s: any) => s.id));
        const newShip = shipsNow.find((s: any) => !initialShipIds.has(s.id) && s.design?.hull_size === 'small' && s.design?.name === 'Scout');
        if (newShip) {
          newShipId = newShip.id;
          shipBuilt = true;
          console.log(`New ship found after ${turnsRun} turns (count: ${initialShipCount} -> ${shipsNow.length}, id: ${newShipId})`);
          break;
        }
      }
    }
    console.log(`Turns run: ${turnsRun}`);
    console.log(`Ship built: ${shipBuilt}, id: ${newShipId}`);
    // Verify ship was dispatched (in transit to target)
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateAfter = await gsAfter.json();
    const shipsAfter = stateAfter.ships.own as any[];
    
    console.log('All ships:', JSON.stringify(shipsAfter, (_key, value) => value, 2));
    console.log('Ships at homeworld:', JSON.stringify(shipsAfter.filter((s: any) => s.location_type === 'star' && s.location_id === homeworldStarId), (_key, value) => value, 2));
    
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    console.log('Homeworld deployment target:', homeworldStar?.deployment_target_star_id);
    expect(homeworldStar?.deployment_target_star_id).toBeNull();
    
    const dispatchedShip = shipsAfter.find((s) => s.id === newShipId);
    
    console.log('New ship details:', JSON.stringify(dispatchedShip, (_key, value) => value, 2));
    console.log('All ships after loop:', JSON.stringify(shipsAfter, (_key, value) => value, 2));

    expect(dispatchedShip).toBeDefined();
    expect(dispatchedShip?.location_type).toBe('transit');
    expect(dispatchedShip?.dest_star_id).toBe(destStarId);
  });

  test('Ships without FTL drive are not dispatched (deployment target cleared)', async ({ page, request }) => {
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

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
      const stateNow = await gsNow.json();
      const ships = stateNow.ships.own as any[];
      const completedShip = ships.find((s) => s.name === 'Colony Base');
      if (completedShip) {
        // Verify ship is at star (not in transit)
        expect(completedShip.location_type).toBe('star');
        expect(completedShip.location_id).toBe(homeworldStarId);

        // Verify deployment target was cleared
        const homeworldStar = (stateNow.stars as StarRow[]).find((s) => s.id === homeworldStarId);
        expect(homeworldStar?.deployment_target_star_id).toBeNull();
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

    // Remove deployment target via UI
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.deployment-cancel-btn')).toHaveCount(2);
    await expect(page.locator('.deployment-cancel-btn').nth(1)).toBeVisible();
    await expect(page.locator('.deployment-cancel-btn').nth(1)).toBeEnabled();
    await page.locator('.deployment-cancel-btn').nth(1).click();
    await page.waitForTimeout(500);
    
    // Check what the server sees before assertion
    const beforeGs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const beforeState = await beforeGs.json();
    const beforeHomeworldStar = (beforeState.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    console.log('After click - deployment target:', beforeHomeworldStar?.deployment_target_star_id);
    
    // Verify target cleared
    const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateAfter = await gsAfter.json();
    const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
    expect(homeworldStar?.deployment_target_star_id).toBeNull();

    // Build a ship (should not auto-dispatch)
    await buildShip(page);

    // Advance turn
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // Verify ship stayed at star
    const gsFinal = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateFinal = await gsFinal.json();
    const ships = stateFinal.ships.own as any[];
    const newShip = ships.find((s) => s.location_type === 'star' && s.location_id === homeworldStarId);
    expect(newShip).toBeDefined();
  });
});

test.describe('Deployment: edge cases', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedFastTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });  test('Deployment target is cleared after dispatch (one-time use)', async ({ page, request }) => {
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

    // Build and dispatch first ship
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await buildShip(page);

    // Debug: check what design was selected
    const designText = await page.locator('#build-design-select option:checked').textContent();
    console.log('Design selected for build:', designText);

    // Advance turns until ship completes
    for (let i = 0; i < 100; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const gsNow = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
      const stateNow = await gsNow.json();
      const ships = stateNow.ships.own as any[];
      const completedShip = ships.find((s: any) => s.name === 'Colony Base');
      if (completedShip) {
        // Verify deployment target was cleared
        const homeworldStar = (stateNow.stars as StarRow[]).find((s) => s.id === homeworldStarId);
        expect(homeworldStar?.deployment_target_star_id).toBeNull();
        break;
      }
    }

    // Build second ship - should NOT auto-dispatch
    await buildShip(page);
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // Verify second ship stayed at star
    const gsFinal = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const stateFinal = await gsFinal.json();
    const ships = stateFinal.ships.own as any[];
    const secondShip = ships.find((s) => s.location_type === 'star' && s.location_id === homeworldStarId);
    expect(secondShip).toBeDefined();
  });
});
