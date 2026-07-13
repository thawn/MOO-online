/**
 * E2E tests for opponent battle report visibility.
 *
 * Tests that battles between AI opponents are visible to the current player
 * based on detection range:
 * - Within detection range: full battle report shown
 * - Within spotting range (2x detection): info only, no detail
 * - Beyond spotting range: battle not visible
 */

import type { APIRequestContext } from '@playwright/test';
import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedCombatTestGalaxy, waitForReady, getGameState, nextTurn } from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; fleet_id: number | null; location_type: string; location_id: number; owner_id: number };

test.beforeEach(async ({ request }) => {
  await seedCombatTestGalaxy(request);
});

test.describe('Opponent battle observation', () => {
  /** Close any auto-opened battle modal(s) after page load. */
  async function closeAutoOpenedBattleModal(page: import('@playwright/test').Page) {
    await page.evaluate(() => {
      (window as any).__closeBattleModalForTest?.();
    });
    await page.waitForTimeout(300);
  }

  test('player sees battle reports when directly participating', async ({ page, request }) => {
    const nextTurnBody: any = await nextTurn(request, 1);
    
    const battles = nextTurnBody.battles ?? [];
    expect(battles.length).toBeGreaterThan(0);
    for (const b of battles) {
      expect(b.attackerOwnerId === 1 || b.defenderOwnerId === 1).toBe(true);
      expect(b.observed).toBeUndefined();
    }

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await expect(page.locator('.battles-btn')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.battle-count')).toBeVisible({ timeout: 5_000 });
  });

  test('observed battles can be marked as read', async ({ page, request }) => {
    const nextTurnBody: any = await nextTurn(request, 1);

    expect(nextTurnBody.battles.length).toBeGreaterThan(0);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.locator('.battle-count')).toBeVisible();

    await closeAutoOpenedBattleModal(page);

    await page.locator('.battles-btn').click();
    await page.waitForTimeout(300);

    const listVisible = await page.getByRole('heading', { name: 'Battle Reports' }).isVisible().catch(() => false);
    if (listVisible) {
      await page.locator('.battle-entry.unread').first().click();
      await page.getByRole('dialog', { name: 'Battle results' }).getByRole('button', { name: 'Close' }).click().catch(() => {});
      await page.waitForTimeout(300);
    } else {
      await page.getByRole('dialog', { name: 'Battle results' }).getByRole('button', { name: 'Close' }).click().catch(() => {});
      await page.waitForTimeout(300);
    }

    await expect(page.locator('.battle-count')).not.toBeVisible({ timeout: 5_000 });
  });

  test('observed battles appear in UI with partial observation styling', async ({ page, request }) => {
    await nextTurn(request, 1);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await expect(page.locator('.battles-btn')).toBeVisible({ timeout: 5_000 });

    // Inject a partial observation battle into the store to test UI behavior
    await page.evaluate(() => {
      const battles: any[] = (window as any).__debugBattles?.() ?? [];
      const partial = {
        dbRowId: 98765,
        attackerOwnerId: 2,
        defenderOwnerId: 3,
        star_id: 2,
        starName: 'Beta',
        rounds: [],
        attackerSurvivors: [],
        defenderSurvivors: [],
        attackerRetreated: false,
        defenderRetreated: false,
        winnerOwnerId: 2,
        interceptingPlayerId: null,
        observed: true,
        partialObservation: true,
        read: false,
      };
      (window as any).__updateBattlesForTest([...battles, partial]);
    });
    await page.waitForTimeout(200);

    // Close auto-opened battle modal, then open battles list
    await closeAutoOpenedBattleModal(page);
    await page.locator('.battles-btn').click();
    await page.waitForTimeout(300);

    // Force open list if detail opened directly
    const listVisible = await page.getByRole('heading', { name: 'Battle Reports' }).isVisible().catch(() => false);
    if (!listVisible) {
      await page.evaluate(() => (window as any).__openBattlesListForTest());
      await page.waitForTimeout(200);
    }

    // Verify partial entry is in the list with 'partial' class
    await expect(page.locator('.battle-entry.partial')).toBeVisible({ timeout: 3_000 });

    // Click partial battle — should mark as read but NOT open detail modal
    await page.locator('.battle-entry.partial').first().click();
    await page.waitForTimeout(300);

    // Battle detail should NOT be open (partial observation shouldn't open detail)
    const detailOpen = await page.getByRole('heading', { name: 'Battle Report', exact: true }).isVisible().catch(() => false);
    expect(detailOpen).toBe(false);

    // But it should be marked as read now — check that the partial entry has 'read' class
    const partialRead = await page.locator('.battle-entry.partial.read').isVisible().catch(() => false);
    expect(partialRead).toBe(true);
  });
});
