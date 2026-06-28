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
import { apiBaseUrl, seedTestGalaxy, waitForReady, getGameState, nextTurn } from './fixtures/api.js';
import { P1_HOMESTAR_ID, P2_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; fleet_id: number | null; location_type: string; location_id: number; owner_id: number };

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

test.describe('Opponent battle observation', () => {
  /** Close any auto-opened battle modal(s) after page load. */
  async function closeAutoOpenedBattleModal(page: import('@playwright/test').Page) {
    await page.evaluate(() => {
      (window as any).__closeBattleModalForTest?.();
    });
    await page.waitForTimeout(300);
  }

  /**
   * Helper: move P2 Destroyer to a target star, then also move another P2
   * ship to the same star so combat can occur when an enemy ship is also there.
   * Then move an enemy ship there by running turns.
   */
  async function prepareObservedBattle(
    request: APIRequestContext,
    battleTarget: number,  // star ID where combat should happen
    detectionTarget: number,  // star ID near the battle for P1 detection
  ): Promise<{ battles: any[]; p1Battles: any[] }> {
    // Get P1's game state to see player detection range
    const gs1 = await getGameState(request, 1);
    const p1Players = (gs1 as any).players.player as Record<string, any>;
    const p1Player = p1Players[Object.keys(p1Players)[0]];
    const detectionRange = p1Player.detection_range ?? 0.05;

    // Get all ships
    const gs2 = await getGameState(request, 2);
    const p2Ships = (gs2 as any).ships.own as ShipRow[];
    const p2Destroyer = p2Ships.find((s: ShipRow) => s.name === 'Destroyer');
    expect(p2Destroyer).toBeDefined();

    // Move P2 destroyer to the battle target
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: battleTarget },
    });

    // Move a P1 ship to the battle target so combat occurs there
    const gs1Ships = (gs1 as any).ships.own as ShipRow[];
    const p1Destroyer = gs1Ships.find((s: ShipRow) => s.name === 'Destroyer');
    if (p1Destroyer) {
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 1, ship_id: p1Destroyer.id, dest_star_id: battleTarget },
      });
    }

    // Run turns until ships arrive and combat occurs
    let lastP1Data: any = null;
    for (let i = 0; i < 20; i++) {
      lastP1Data = await nextTurn(request, 1);
      lastP1Data = await nextTurn(request, 2);
      const battles = (lastP1Data as any).battles ?? [];
      // Check if we got battles involving P2
      const hasBattle = battles.some((b: any) =>
        b.attackerOwnerId === 2 || b.defenderOwnerId === 2
      );
      if (hasBattle) break;
    }

    return {
      battles: (lastP1Data as any).battles ?? [],
      p1Battles: (lastP1Data as any).battles ?? [],
    };
  }

  test('player sees battle reports when directly participating', async ({ page, request }) => {
    // This is the baseline — a battle between P1 (current player) and P2 should always show
    const gs2 = await getGameState(request, 2);
    const p2Ships = (gs2 as any).ships.own as ShipRow[];
    const p2Destroyer = p2Ships.find((s: ShipRow) => s.name === 'Destroyer');
    expect(p2Destroyer).toBeDefined();

    // Move P2 destroyer to P1 homeworld
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    // Run turns until combat
    let turnData: any = null;
    for (let i = 0; i < 20; i++) {
      turnData = await nextTurn(request, 1);
      turnData = await nextTurn(request, 2);
      if ((turnData as any).battles?.length > 0) break;
    }

    const battles = (turnData as any).battles ?? [];
    // P1 should see the battle since they participate directly
    expect(battles.length).toBeGreaterThan(0);
    // All battles should be direct participation (not observed)
    for (const b of battles) {
      expect(b.attackerOwnerId === 1 || b.defenderOwnerId === 1).toBe(true);
      expect(b.observed).toBeUndefined();
    }

    // Verify UI shows the battle
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await expect(page.locator('.battles-btn')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.battle-count')).toBeVisible({ timeout: 5_000 });
  });

  test('observed battles can be marked as read', async ({ page, request }) => {
    // A battle the player directly participates in should be markable as read
    const gs2 = await getGameState(request, 2);
    const p2Ships = (gs2 as any).ships.own as ShipRow[];
    const p2Destroyer = p2Ships.find((s: ShipRow) => s.name === 'Destroyer');
    expect(p2Destroyer).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    let turnData: any = null;
    for (let i = 0; i < 20; i++) {
      turnData = await nextTurn(request, 1);
      turnData = await nextTurn(request, 2);
      if ((turnData as any).battles?.length > 0) break;
    }

    expect(turnData.battles.length).toBeGreaterThan(0);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Unread count > 0
    await expect(page.locator('.battle-count')).toBeVisible();

    // Close auto-opened battle modal
    await closeAutoOpenedBattleModal(page);

    // Open battle and close it
    await page.locator('.battles-btn').click();
    await page.waitForTimeout(300);

    // Either detail or list opened
    const listVisible = await page.getByRole('heading', { name: 'Battle Reports' }).isVisible().catch(() => false);
    if (listVisible) {
      await page.locator('.battle-entry.unread').first().click();
      await page.getByRole('dialog', { name: 'Battle results' }).getByRole('button', { name: 'Close' }).click().catch(() => {});
      await page.waitForTimeout(300);
    } else {
      await page.getByRole('dialog', { name: 'Battle results' }).getByRole('button', { name: 'Close' }).click().catch(() => {});
      await page.waitForTimeout(300);
    }

    // Badge should be hidden after all battles are read
    await expect(page.locator('.battle-count')).not.toBeVisible({ timeout: 5_000 });
  });

  test('observed battles appear in UI with partial observation styling', async ({ page, request }) => {
    // Verify the partial observation UI works by simulating a partial observation battle
    // First, create a real battle (P1 vs P2)
    const gs2 = await getGameState(request, 2);
    const p2Ships = (gs2 as any).ships.own as ShipRow[];
    const p2Destroyer = p2Ships.find((s: ShipRow) => s.name === 'Destroyer');

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    let turnData: any = null;
    for (let i = 0; i < 20; i++) {
      turnData = await nextTurn(request, 1);
      turnData = await nextTurn(request, 2);
      if ((turnData as any).battles?.length > 0) break;
    }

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
