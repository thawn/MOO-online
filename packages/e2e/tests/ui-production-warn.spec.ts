/**
 * E2E tests for the ship production warning badge reactivity in ShipPanel.
 *
 * Verifies that the inline ".production-warn" banner disappears after
 * queuing a ship, and reappears after the queue empties.  Uses API seeding
 * and __selectStar() for reliable navigation.
 */

import { test, expect, viteBaseUrl, apiBaseUrl, waitForReady } from './fixtures/api.js';
import { seedTestGalaxy } from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';
import type { APIRequestContext } from '@playwright/test';

/**
 * Select level-1 techs for all allocated categories to silence
 * research-no-tech warnings.
 */
async function selectTechsForAllAllocatedCategories(request: APIRequestContext, gameState: Record<string, unknown>) {
  const research = (gameState.research as Record<string, unknown>) as Record<string, unknown>;
  const currentTechs = (research.currentTechs as Record<string, unknown>) as Record<string, { name: string } | null>;
  const techAlloc = (research.allocation as Record<string, unknown>) as Record<string, number>;
  for (const cat of ['industry', 'research', 'defense', 'planetology', 'propulsion']) {
    if (!currentTechs[cat] && (techAlloc[cat] ?? 0) > 0) {
      const visibleTechs = ((research.visibleTechs as Record<string, unknown>[])
        .filter((t) => (t as Record<string, string>).category === cat && !(t as Record<string, number[]>).prerequisiteIds?.length)
        .map((t) => (t as Record<string, number>).id));
      if (visibleTechs.length > 0) {
        await request.post(`${apiBaseUrl()}/api/store_research`, {
          data: { currentPlayer: 1, category: cat, tech_id: visibleTechs[0] },
        });
      }
    }
  }
}

/** Set shipResources to the given percentage and zero out research to avoid research-no-tech warnings. */
async function setShipProduction(request: APIRequestContext, planetId: number, shipPct: number) {
  await request.post(`${apiBaseUrl()}/api/store_user_input`, {
    data: {
      currentPlayer: 1,
      planets: {
        [planetId]: {
          shipResources: shipPct,
          defenseResources: 10,
          industryResources: 10,
          ecoResources: 30,
          researchResources: 0,
          focus: 'shipResources',
        },
      },
    },
  });
}

test.describe('Ship production warning badge reactivity', () => {
  test('badge disappears after building a ship, reappears after queue empties', async ({ page, request }) => {
    await seedTestGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json() as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<string, Record<string, unknown>>;
    const planetId = Number(Object.keys(owned)[0]);

    // Select techs to avoid research-no-tech warnings
    await selectTechsForAllAllocatedCategories(request, state);

    // Set ship production high so there's waste with empty queue
    await setShipProduction(request, planetId, 50);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Navigate to the homestar
    await page.waitForFunction(
      () => typeof (window as unknown as Record<string, unknown>).__selectStar === 'function',
      { timeout: 10_000 },
    );
    await page.evaluate(
      (id: number) => (window as unknown as Record<string, (id: number) => void>).__selectStar(id),
      P1_HOMESTAR_ID,
    );

    // Hint disappears when a star is selected
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
    // Wait for ShipPanel to be visible
    await expect(page.locator('.ship-panel')).toBeVisible({ timeout: 5_000 });

    // End turn to trigger waste detection. Modal should appear with ship-no-queue.
    await page.getByRole('button', { name: 'End Turn' }).click();
    await expect(page.locator('.waste-modal')).toBeVisible({ timeout: 10_000 });

    // Dismiss the waste modal
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.locator('.waste-modal')).toBeHidden({ timeout: 5_000 });

    // Now the production warning inside ShipPanel should show
    await expect(page.locator('.production-warn')).toBeVisible({ timeout: 5_000 });

    // Build a ship — the warning should disappear
    const designRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const freshState = await designRes.json() as Record<string, unknown>;
    const cfg = freshState.config as Record<string, unknown>;
    const designs = cfg.shipDesigns as Array<{ id: number; owner_id: number }>;
    const p1Design = designs.find((d) => d.owner_id === 1)!;

    await page.locator('.build-select').selectOption({ value: String(p1Design.id) });
    await page.locator('.build-btn').click();

    // Wait for queue item to appear
    await expect(page.locator('.queue-item')).toBeVisible({ timeout: 10_000 });

    // The production warning should now be gone
    await expect(page.locator('.production-warn')).toBeHidden({ timeout: 10_000 });

    // End turn again to advance — the turn completes, queue progresses
    // Now remove the queue item — warning should come back
    const queueRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const queueState = await queueRes.json() as Record<string, unknown>;
    const qCfg = queueState.config as Record<string, unknown>;
    const queues = qCfg.shipBuildQueues as Record<string, Array<{ id: number }>>;
    const p1Queues = queues[String(P1_HOMESTAR_ID)] ?? [];

    if (p1Queues.length > 0) {
      // Remove all items in the queue via API, then reload game state
      for (const item of p1Queues) {
        await request.post(`${apiBaseUrl()}/api/remove_build_queue_item`, {
          data: { currentPlayer: 1, queue_item_id: item.id },
        });
      }

      // Reload the game state so the UI reflects the empty queue
      await page.reload();
      await waitForReady(page);

      // Re-navigate to the homestar
      await page.waitForFunction(
        () => typeof (window as unknown as Record<string, unknown>).__selectStar === 'function',
        { timeout: 10_000 },
      );
      await page.evaluate(
        (id: number) => (window as unknown as Record<string, (id: number) => void>).__selectStar(id),
        P1_HOMESTAR_ID,
      );
      await expect(page.locator('.ship-panel')).toBeVisible({ timeout: 5_000 });

      // Wait for queue to empty in the UI
      await expect(page.locator('.queue-item')).toBeHidden({ timeout: 10_000 });

      // End turn again to re-detect waste
      await page.getByRole('button', { name: 'End Turn' }).click();
      await expect(page.locator('.waste-modal')).toBeVisible({ timeout: 10_000 });

      // Dismiss the modal
      await page.getByRole('button', { name: 'Dismiss' }).click();
      await expect(page.locator('.waste-modal')).toBeHidden({ timeout: 5_000 });

      // The production warning should be back
      await expect(page.locator('.production-warn')).toBeVisible({ timeout: 5_000 });
    }
  });
});
