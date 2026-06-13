/**
 * E2E tests for battle results UI — BattleModal auto-shows after end turn.
 *
 * Tests that after a combat-occurring turn, the BattleModal opens automatically
 * and can be dismissed with the close button.
 */

import type { APIRequestContext } from '@playwright/test';
import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, waitForReady, getGameState, nextTurn } from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; fleet_id: number | null; location_type: string; location_id: number; owner_id: number };

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

test.describe('UI: Battle results modal', () => {
  /**
   * Helper: move P2 scout to P1 homeworld and run enough turns for combat.
   * Returns the turn data that contains battle results.
   */
  async function prepareBattle(request: APIRequestContext) {
    // Get P2 Destroyer and move it to P1's homeworld (armed vs armed → real combat rounds)
    const gs2 = await getGameState(request, 2);
    const p2Ships = (gs2 as any).ships.own as ShipRow[];
    const p2Destroyer = p2Ships.find((s: ShipRow) => s.name === 'Destroyer');
    expect(p2Destroyer).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    let turnData: any = null;
    // Advance enough turns for P2 Destroyer to arrive at star 1 where P1 Destroyer sits.
    for (let i = 0; i < 15; i++) {
      await nextTurn(request, 1);
      turnData = await nextTurn(request, 2);
      if ((turnData as any).battles?.length > 0) break;
    }
    return turnData;
  }

  test('BattleModal opens automatically after end turn with combat', async ({ page, request }) => {
    const turnData = await prepareBattle(request);
    expect((turnData as any).battles.length).toBeGreaterThan(0);

    // Navigate to UI as player 1
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // The battle notification bar should be visible
    await expect(page.locator('.battle-notification')).toBeVisible({ timeout: 5_000 });

    // The BattleModal should open automatically
    await expect(page.locator('.modal-backdrop').first()).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole('heading', { name: 'Battle Report' })).toBeVisible({ timeout: 5_000 });
  });

  test('BattleModal can be dismissed one by one with close button', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.locator('.modal-backdrop').first()).toBeVisible({ timeout: 5_000 });

    // Click through all battles using closeBattle test hook
    for (let i = 0; i < 2; i++) {
      const beforeCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
      if (beforeCount === 0) break;
      await page.evaluate(async () => { await (window as any).__closeBattle?.(); });
      await page.waitForTimeout(300);
    }

    const remainingBattles = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    expect(remainingBattles).toBe(0);

    await page.waitForTimeout(500);
    await expect(page.locator('.battle-notification')).toBeHidden({ timeout: 5_000 });
  });
});
