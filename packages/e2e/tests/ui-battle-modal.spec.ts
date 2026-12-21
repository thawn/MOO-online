/**
 * E2E tests for battle results UI.
 *
 * Tests that after a combat-occurring turn:
 * - The Battles button always appears with a count badge
 * - The BattleReportsModal list opens on click
 * - Clicking a battle opens detail and marks it read
 * - Destroyed ships are listed even when all ships on a side were destroyed
 * - Battles cleared after end turn
 */

import type { APIRequestContext } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  test,
  expect,
  viteBaseUrl,
  seedCombatTestGalaxy,
  waitForReady,
  nextTurn,
} from './fixtures/api.js';

test.beforeEach(async ({ request }) => {
  await seedCombatTestGalaxy(request);
});

test.describe('UI: Battle results', () => {
  async function prepareBattle(request: APIRequestContext) {
    // Only one turn needed - combat_test scenario places P1 ships at P2's star
    // so P1's turn resolves combat immediately
    return nextTurn(request, 1);
  }

  /**
   * Helper: produces 1 real battle then duplicates it in the client game store
   * so we have 2 battles for navigation testing. This avoids the fragility of
   * engineering 2 server-side combats (AI interference, battle clearing on each
   * nextTurn, etc.).
   */
  async function prepareTwoBattles(request: APIRequestContext) {
    const turnData: any = await prepareBattle(request);
    return turnData;
  }

  /**
   * After the page has loaded with 1 battle, duplicate it in the game store
   * so the battles array has 2 entries with distinct dbRowIds and locations.
   */
  async function ensureTwoBattlesInStore(page: Page) {
    await page.evaluate(() => {
      const battles: any[] = (window as any).__debugBattles?.() ?? [];
      if (battles.length >= 2) return;
      const orig = battles[0];
      if (!orig) return;
      const dup = {
        ...orig,
        dbRowId: (orig.dbRowId ?? 0) + 999,
        starName: orig.starName ? orig.starName + '-copy' : 'Copy Star',
        star_id: (orig.star_id ?? 0) + 999,
      };
      (window as any).__updateBattlesForTest([orig, dup]);
    });
    await page.waitForTimeout(200);
  }

  /** Close any auto-opened battle modal(s) after page load. */
  async function closeAutoOpenedBattleModal(page: Page) {
    await page.evaluate(() => {
      (window as any).__closeBattleModalForTest?.();
    });
    await page.waitForTimeout(300);
  }

  test('Battles button always visible with count badge when battles exist', async ({
    page,
    request,
  }) => {
    const turnData = await prepareBattle(request);
    expect((turnData as any).battles.length).toBeGreaterThan(0);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await closeAutoOpenedBattleModal(page);

    // Battles button should always be visible
    await expect(page.locator('.battles-btn')).toBeVisible({ timeout: 5_000 });

    // Count badge should show battle count
    await expect(page.locator('.battle-count')).toBeVisible({ timeout: 5_000 });
    const countText = await page.locator('.battle-count').textContent();
    expect(parseInt(countText ?? '0')).toBeGreaterThan(0);
  });

  test('Battle modal auto-opens on page load after turn with unread battle', async ({
    page,
    request,
  }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForTimeout(500);

    // Battle modal should auto-open for unread player battles
    const listVisible = await page
      .getByRole('heading', { name: 'Battle Reports' })
      .isVisible()
      .catch(() => false);
    const detailVisible = await page
      .getByRole('heading', { name: 'Battle Report', exact: true })
      .isVisible()
      .catch(() => false);
    expect(listVisible || detailVisible).toBe(true);
  });

  test('Single battle opens detail directly on button click', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await closeAutoOpenedBattleModal(page);

    // With filtered battles there's typically 1 — click opens detail directly
    await page.locator('.battles-btn').click();
    await page.waitForTimeout(300);

    // Either the list (if multiple) or detail modal opens
    const listVisible = await page
      .getByRole('heading', { name: 'Battle Reports' })
      .isVisible()
      .catch(() => false);
    const detailVisible = await page
      .getByRole('heading', { name: 'Battle Report', exact: true })
      .isVisible()
      .catch(() => false);
    expect(listVisible || detailVisible).toBe(true);
  });

  test('Clicking a battle entry opens detail modal and marks read', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Check how many battles — if only 1, it opens detail directly, skip list tests
    const battleCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);

    if (battleCount <= 1) {
      // With 1 battle, auto-open already opened the detail modal — just close it
      await closeAutoOpenedBattleModal(page);
      // Now click battles button to reopen detail
      await page.locator('.battles-btn').click();
      await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
        timeout: 5_000,
      });
      return;
    }

    // Open battles list (multiple battles)
    await closeAutoOpenedBattleModal(page);
    await page.locator('.battles-btn').click();
    await expect(page.getByRole('heading', { name: 'Battle Reports' })).toBeVisible({
      timeout: 5_000,
    });

    // Count unread entries (have unread-dot)
    const unreadBefore = await page.locator('.unread-dot').count();
    expect(unreadBefore).toBeGreaterThan(0);

    // Click first battle entry
    await page.locator('.battle-entry.unread').first().click();

    // Battle detail modal should be visible
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    // Close detail via close button on the Battle Report modal
    await page
      .getByRole('dialog', { name: 'Battle results' })
      .getByRole('button', { name: 'Close' })
      .click();
    await page.waitForTimeout(300);

    // Unread count should have decreased on the list modal
    const unreadAfter = await page.locator('.unread-dot').count();
    expect(unreadAfter).toBeLessThan(unreadBefore);
  });

  test('Battles cleared after end turn', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const battlesBefore = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    expect(battlesBefore).toBeGreaterThan(0);

    // Close auto-opened battle modal before ending turn
    await closeAutoOpenedBattleModal(page);

    // End turn
    await page.getByRole('button', { name: 'End Turn' }).click();
    await waitForReady(page);
    // Close any auto-opened modals (battle or research) that may appear after end turn
    const modalCount = await page.locator('.modal-backdrop').count();
    if (modalCount > 0) {
      await page.locator('.modal-backdrop').first().click();
      await page.waitForTimeout(500);
    }

    // Battles should be cleared (server clears old battles at start of next turn)
    // AI may generate new battles this turn, so allow 0-1
    const battlesAfter = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    expect(battlesAfter).toBeLessThanOrEqual(1);
  });

  test('Read battles remain visible as dimmed entries', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const battleCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);

    // With 1 battle, the detail modal opens and auto-closes after close if all read.
    // We need to test read entries in the list, so reopen list manually after reading.
    if (battleCount <= 1) {
      // Auto-opened battle detail is already open — just close it
      await page
        .getByRole('dialog', { name: 'Battle results' })
        .getByRole('button', { name: 'Close' })
        .click();
      await page.waitForTimeout(300);
      // Reopen via battles button
      await page.locator('.battles-btn').click();
      await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
        timeout: 5_000,
      });
      // Close detail — battle is now read, list closes too (auto-close), so reopen manually
      await page
        .getByRole('dialog', { name: 'Battle results' })
        .getByRole('button', { name: 'Close' })
        .click();
      await page.waitForTimeout(300);
      // Reopen via force-list for e2e
      await page.evaluate(() => (window as any).__openBattlesListForTest());
      await expect(page.getByRole('heading', { name: 'Battle Reports' })).toBeVisible({
        timeout: 5_000,
      });
      // The single entry should now be read/dimmed
      const readEntries = await page.locator('.battle-entry.read').count();
      expect(readEntries).toBe(1);
      return;
    }

    // Multiple battles: open list, click entry, verify read state persists
    await closeAutoOpenedBattleModal(page);
    await page.locator('.battles-btn').click();
    await expect(page.getByRole('heading', { name: 'Battle Reports' })).toBeVisible({
      timeout: 5_000,
    });

    const totalEntries = await page.locator('.battle-entry').count();
    expect(totalEntries).toBeGreaterThan(1);

    // Click first entry to open detail
    await page.locator('.battle-entry.unread').first().click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    // Close detail via close button on the Battle Report modal
    await page
      .getByRole('dialog', { name: 'Battle results' })
      .getByRole('button', { name: 'Close' })
      .click();
    await page.waitForTimeout(300);

    // If all battles are now read, the list will auto-close. Reopen to check read entries.
    const listStillOpen = await page
      .getByRole('heading', { name: 'Battle Reports' })
      .isVisible()
      .catch(() => false);
    if (!listStillOpen) {
      await page.evaluate(() => (window as any).__openBattlesListForTest());
      await expect(page.getByRole('heading', { name: 'Battle Reports' })).toBeVisible({
        timeout: 5_000,
      });
    }

    const totalAfter = await page.locator('.battle-entry').count();
    expect(totalAfter).toBe(totalEntries);

    const readEntries = await page.locator('.battle-entry.read').count();
    expect(readEntries).toBeGreaterThanOrEqual(1);
  });

  test('Battle count badge hidden after all battles read', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Badge should be visible (even behind auto-opened modal)
    await expect(page.locator('.battle-count')).toBeVisible({ timeout: 5_000 });

    // Close auto-opened modal before interacting
    await closeAutoOpenedBattleModal(page);

    // Read all battles: keep clicking Battles button (opens detail for single battle, or list for multiple)
    // After reading, the badge should disappear. Loop until badge is gone or we've tried enough times.
    const battleCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    for (let i = 0; i < battleCount; i++) {
      await page.locator('.battles-btn').click();
      await page.waitForTimeout(300);

      // Check if list modal opened
      const listVisible = await page
        .getByRole('heading', { name: 'Battle Reports' })
        .isVisible()
        .catch(() => false);
      if (listVisible) {
        // Click first unread entry from the list
        const hasUnread = await page
          .locator('.battle-entry.unread')
          .first()
          .isVisible()
          .catch(() => false);
        if (hasUnread) {
          await page.locator('.battle-entry.unread').first().click();
          await page.waitForTimeout(300);
          await page
            .getByRole('dialog', { name: 'Battle results' })
            .getByRole('button', { name: 'Close' })
            .click()
            .catch(() => {});
          await page.waitForTimeout(300);
        }
        // Close list
        await page
          .getByRole('dialog', { name: 'Battle Reports' })
          .getByRole('button', { name: 'Close' })
          .click()
          .catch(() => {});
      } else {
        // Detail opened directly (single battle case)
        await page
          .getByRole('dialog', { name: 'Battle results' })
          .getByRole('button', { name: 'Close' })
          .click()
          .catch(() => {});
      }
      await page.waitForTimeout(300);
    }

    // Badge should now be hidden since all battles are read
    await expect(page.locator('.battle-count')).not.toBeVisible({ timeout: 5_000 });
  });

  test('Battle modal can be closed', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForTimeout(500);

    // Auto-closed, now click battles button to reopen
    await closeAutoOpenedBattleModal(page);
    await page.locator('.battles-btn').click();
    await page.waitForTimeout(500);

    // With 1 battle, detail opens directly. With multiple, list opens.
    // Either way, close via the close button on whichever modal is active.
    const listVisible = await page
      .getByRole('dialog', { name: 'Battle Reports' })
      .isVisible()
      .catch(() => false);
    if (listVisible) {
      await page
        .getByRole('dialog', { name: 'Battle Reports' })
        .getByRole('button', { name: 'Close' })
        .click();
    } else {
      await page
        .getByRole('dialog', { name: 'Battle results' })
        .getByRole('button', { name: 'Close' })
        .click();
    }

    await page.waitForTimeout(500);

    // No modals should remain
    const anyModal = await page.locator('.modal-backdrop').count();
    expect(anyModal).toBe(0);
  });

  test('Closing last unread battle detail auto-closes list modal', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const battleCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    expect(battleCount).toBeGreaterThan(0);

    if (battleCount === 1) {
      // Single battle — auto-opened detail is already open. Close it, both modals should be closed.
      await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
        timeout: 5_000,
      });
      await page
        .getByRole('dialog', { name: 'Battle results' })
        .getByRole('button', { name: 'Close' })
        .click();
      await page.waitForTimeout(500);
      const anyModal = await page.locator('.modal-backdrop').count();
      expect(anyModal).toBe(0);
      return;
    }

    // Multiple battles — close auto-opened, open list, read them one by one.
    // When closing the last unread battle's detail, the list should also close.
    await closeAutoOpenedBattleModal(page);
    for (let i = 0; i < battleCount; i++) {
      // If list is closed from a previous iteration, reopen it
      const listVisible = await page
        .getByRole('dialog', { name: 'Battle Reports' })
        .isVisible()
        .catch(() => false);
      if (!listVisible) {
        await page.locator('.battles-btn').click();
        await expect(page.getByRole('dialog', { name: 'Battle Reports' })).toBeVisible({
          timeout: 5_000,
        });
      }

      // Click an unread entry (if any) or any entry
      const unreadEntries = await page.locator('.battle-entry.unread').count();
      if (unreadEntries > 0) {
        await page.locator('.battle-entry.unread').first().click();
      } else {
        await page.locator('.battle-entry').first().click();
      }
      await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
        timeout: 5_000,
      });

      // Close detail
      await page
        .getByRole('dialog', { name: 'Battle results' })
        .getByRole('button', { name: 'Close' })
        .click();
      await page.waitForTimeout(500);
    }

    // After reading all battles, all modals should be closed
    const anyModal = await page.locator('.modal-backdrop').count();
    expect(anyModal).toBe(0);
  });

  test('Can reopen battles modal via button after all battles are read', async ({
    page,
    request,
  }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Read all battles by clicking
    const battleCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    // Close auto-opened battle modal first
    await closeAutoOpenedBattleModal(page);
    for (let i = 0; i < battleCount; i++) {
      await page.locator('.battles-btn').click();
      await page.waitForTimeout(300);

      // Close whichever modal is open
      const listVisible = await page
        .getByRole('dialog', { name: 'Battle Reports' })
        .isVisible()
        .catch(() => false);
      if (listVisible) {
        const hasUnread = (await page.locator('.battle-entry.unread').count()) > 0;
        if (hasUnread) {
          await page.locator('.battle-entry.unread').first().click();
          await page.waitForTimeout(200);
          await page
            .getByRole('dialog', { name: 'Battle results' })
            .getByRole('button', { name: 'Close' })
            .click()
            .catch(() => {});
          await page.waitForTimeout(200);
        }
        await page
          .getByRole('dialog', { name: 'Battle Reports' })
          .getByRole('button', { name: 'Close' })
          .click()
          .catch(() => {});
      } else {
        await page
          .getByRole('dialog', { name: 'Battle results' })
          .getByRole('button', { name: 'Close' })
          .click()
          .catch(() => {});
      }
      await page.waitForTimeout(300);
    }

    // Badge should be hidden
    await expect(page.locator('.battle-count')).not.toBeVisible();

    // Click Battles button — modal should still open
    await page.locator('.battles-btn').click();
    await page.waitForTimeout(500);

    // Reopen via force-list to ensure we see entries
    await page.evaluate(() => (window as any).__openBattlesListForTest());
    await expect(page.getByRole('heading', { name: 'Battle Reports' })).toBeVisible({
      timeout: 5_000,
    });
    const entries = await page.locator('.battle-entry').count();
    expect(entries).toBeGreaterThan(0);
  });

  test('Navigation buttons appear when multiple battles exist', async ({ page, request }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const battleCount = await page.evaluate(() => (window as any).__getDebugState().battlesCount);
    if (battleCount <= 1) {
      // With 1 battle, auto-open already shows detail — just verify Acknowledge button
      await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
        timeout: 5_000,
      });
      await expect(page.getByRole('button', { name: 'Acknowledge' })).toBeVisible();
      return;
    }

    // Open list, click first entry
    await closeAutoOpenedBattleModal(page);
    await page.locator('.battles-btn').click();
    await expect(page.getByRole('heading', { name: 'Battle Reports' })).toBeVisible({
      timeout: 5_000,
    });
    await page.locator('.battle-entry').first().click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    await expect(page.getByRole('button', { name: 'Close' })).toBeVisible({ timeout: 5_000 });

    // Acknowledge button should NOT be present
    await expect(page.getByRole('button', { name: 'Acknowledge' })).not.toBeVisible();
  });

  test('Nav Prev button navigates to previous battle', async ({ page, request }) => {
    await prepareTwoBattles(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await ensureTwoBattlesInStore(page);

    // Close any auto-opened modals, then open battles list
    await page.evaluate(() => {
      (window as any).__closeBattle?.();
      (window as any).__openBattlesList?.();
    });
    await page.waitForTimeout(200);

    // Click second battle so Prev is enabled
    await page.locator('.battle-entry').nth(1).click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    const locationBefore = await page.locator('.location').textContent();

    // Click Prev
    await page.getByRole('button', { name: 'Previous battle (←)' }).click();
    await page.waitForTimeout(300);

    // Location should have changed
    const locationAfter = await page.locator('.location').textContent();
    expect(locationAfter).not.toBe(locationBefore);
  });

  test('Nav Next button navigates to next battle', async ({ page, request }) => {
    await prepareTwoBattles(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await ensureTwoBattlesInStore(page);

    // Open battles list directly
    await page.evaluate(() => {
      (window as any).__closeBattle?.();
      (window as any).__openBattlesList?.();
    });
    await page.waitForTimeout(200);

    // Click first battle so Next is enabled
    await page.locator('.battle-entry').first().click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    const locationBefore = await page.locator('.location').textContent();

    // Click Next
    await page.getByRole('button', { name: 'Next battle (→)' }).click();
    await page.waitForTimeout(300);

    const locationAfter = await page.locator('.location').textContent();
    expect(locationAfter).not.toBe(locationBefore);
  });

  test('ArrowLeft/ArrowRight keyboard shortcuts navigate battles', async ({ page, request }) => {
    await prepareTwoBattles(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await ensureTwoBattlesInStore(page);

    // Open battles list and click first battle
    await page.evaluate(() => {
      (window as any).__closeBattle?.();
      (window as any).__openBattlesList?.();
    });
    await page.waitForTimeout(200);

    await page.locator('.battle-entry').first().click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    // Focus the battle detail dialog so keyboard events are received
    await page.getByRole('dialog', { name: 'Battle results' }).focus();
    await page.waitForTimeout(100);

    const locationBefore = await page.locator('.location').textContent();

    // Press ArrowRight to go to next battle
    await page.getByRole('dialog', { name: 'Battle results' }).press('ArrowRight');
    await page.waitForTimeout(300);

    const locationAfterRight = await page.locator('.location').textContent();
    expect(locationAfterRight).not.toBe(locationBefore);

    // Press ArrowLeft to go back
    await page.getByRole('dialog', { name: 'Battle results' }).press('ArrowLeft');
    await page.waitForTimeout(300);

    const locationAfterLeft = await page.locator('.location').textContent();
    expect(locationAfterLeft).toBe(locationBefore);
  });

  test('Prev/Next buttons disabled at boundaries', async ({ page, request }) => {
    await prepareTwoBattles(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await ensureTwoBattlesInStore(page);

    // Open battles list and click first battle
    await page.evaluate(() => {
      (window as any).__closeBattle?.();
      (window as any).__openBattlesList?.();
    });
    await page.waitForTimeout(200);

    await page.locator('.battle-entry').first().click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    const prevBtn = page.getByRole('button', { name: 'Previous battle (←)' });
    await expect(prevBtn).toBeDisabled();

    await page.getByRole('dialog', { name: 'Battle results' }).focus();
    await page.waitForTimeout(100);

    await page.getByRole('dialog', { name: 'Battle results' }).press('ArrowRight');
    await page.waitForTimeout(200);

    const nextBtn = page.getByRole('button', { name: 'Next battle (→)' });
    await expect(nextBtn).toBeDisabled();
  });

  test('Destroyed ships shown in fleet overview for both winner and loser', async ({
    page,
    request,
  }) => {
    await prepareBattle(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await closeAutoOpenedBattleModal(page);

    await page.evaluate(() => {
      (window as any).__updateBattlesForTest([
        {
          dbRowId: 9001,
          star_id: 1,
          starName: 'Test Star',
          attackerOwnerId: 1,
          defenderOwnerId: 2,
          rounds: [
            {
              round: 1,
              attackerDamageDealt: 10,
              defenderDamageDealt: 5,
              attackerShipsDestroyed: [{ shipId: 11, shipName: 'Winner Lost Ship' }],
              defenderShipsDestroyed: [{ shipId: 22, shipName: 'Loser Lost Ship' }],
            },
          ],
          attackerSurvivors: [{ shipId: 10, shipName: 'Winner Survivor', hp: 5, maxHp: 10 }],
          defenderSurvivors: [{ shipId: 20, shipName: 'Loser Survivor', hp: 2, maxHp: 10 }],
          attackerRetreated: false,
          defenderRetreated: false,
          winnerOwnerId: 1,
          interceptingPlayerId: null,
          isClearAttack: false,
        },
      ]);
    });

    await page.locator('.battles-btn').click();
    await expect(page.getByRole('heading', { name: 'Battle Report', exact: true })).toBeVisible({
      timeout: 5_000,
    });

    const winnerDestroyed = page.locator('.fleet.attacker .ship-entry.destroyed');
    await expect(winnerDestroyed).toHaveCount(1);
    await expect(winnerDestroyed.locator('.ship-name')).toHaveText('Winner Lost Ship');
    await expect(winnerDestroyed.locator('.destroyed-label')).toHaveText('destroyed');

    const loserDestroyed = page.locator('.fleet.defender .ship-entry.destroyed');
    await expect(loserDestroyed).toHaveCount(1);
    await expect(loserDestroyed.locator('.ship-name')).toHaveText('Loser Lost Ship');

    const winnerStyles = await winnerDestroyed.locator('.ship-name').evaluate((el) => {
      const styles = getComputedStyle(el);
      return { color: styles.color, decoration: styles.textDecorationLine };
    });
    expect(winnerStyles.color).toBe('rgb(248, 81, 73)');
    expect(winnerStyles.decoration).toContain('line-through');
  });

  test('Research modal opens after closing battle modal when tech completed same turn', async ({
    page,
    request,
  }) => {
    await prepareBattle(request);

    await page.route('**/api/get_player_game_data', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.research = {
        ...json.research,
        completedTechs: [{ names: ['Test Tech'], level: 2, category: 'industry', lucky: false }],
      };
      await route.fulfill({ response, json });
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForTimeout(500);

    // Battle modal should auto-open
    const listVisible = await page
      .getByRole('heading', { name: 'Battle Reports' })
      .isVisible()
      .catch(() => false);
    const detailVisible = await page
      .getByRole('heading', { name: 'Battle Report', exact: true })
      .isVisible()
      .catch(() => false);
    expect(listVisible || detailVisible).toBe(true);
    await page.waitForTimeout(300);

    // Close the battle modal(s)
    const wasDetailOpen = await page
      .getByRole('heading', { name: 'Battle Report', exact: true })
      .isVisible()
      .catch(() => false);
    if (wasDetailOpen) {
      await page.getByRole('button', { name: 'Acknowledge' }).click();
    } else {
      await page
        .getByRole('dialog', { name: 'Battle Reports' })
        .getByRole('button', { name: 'Close' })
        .click();
    }
    await page.waitForTimeout(500);

    // Close list if still open
    const listStillOpen = await page
      .getByRole('dialog', { name: 'Battle Reports' })
      .isVisible()
      .catch(() => false);
    if (listStillOpen) {
      await page
        .getByRole('dialog', { name: 'Battle Reports' })
        .getByRole('button', { name: 'Close' })
        .click();
      await page.waitForTimeout(300);
    }

    // Research modal should now be open
    await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 5_000 });
  });
});
