/**
 * E2E tests for war-state confirmation warnings.
 *
 * Verifies the ConfirmModal appears when attacking players not at war,
 * and that confirming/canceling the modal produces the expected behavior.
 */

import {
  test,
  expect,
  viteBaseUrl,
  apiBaseUrl,
  waitForReady,
  seedWarTestGalaxy,
  getGameState,
} from './fixtures/api.js';

// ----------------------------------------------------------------
// Shared helpers
// ----------------------------------------------------------------

type PlanetRow = { id: number; star_id: number; name: string; owner_id: number | null };

/** Reload game state from server. */
async function reloadGameState(
  page: import('@playwright/test').Page,
  currentPlayer: number
): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).__reloadGameState === 'function', {
    timeout: 10_000,
  });
  await page.evaluate((cp: number) => (window as any).__reloadGameState(cp), currentPlayer);
}

/** Navigate to a star by ID and wait for planet entries to appear. */
async function selectStar(page: import('@playwright/test').Page, starId: number): Promise<void> {
  await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
    timeout: 10_000,
  });
  await page.evaluate((id: number) => (window as any).__selectStar(id), starId);
  await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
  // Wait for planet entries to render in the sidebar
  await expect(page.locator('.planet-entry')).not.toHaveCount(0, { timeout: 5_000 });
}

/** Click the Confirm button on the target-selection dialog. */
async function confirmWarModal(page: import('@playwright/test').Page): Promise<void> {
  await page.locator('.target-selection-modal button.danger').click();
  await page.waitForTimeout(300);
}

/** Click the Cancel button on the target-selection dialog. */
async function cancelWarModal(page: import('@playwright/test').Page): Promise<void> {
  await page.locator('.target-selection-modal button.secondary').click();
  await page.waitForTimeout(300);
}

/** Assert the target-selection dialog is visible and optionally check text content. */
async function expectConfirmModal(
  page: import('@playwright/test').Page,
  messageContains?: string
): Promise<void> {
  const modal = page.locator('.target-selection-modal');
  await expect(modal).toBeVisible({ timeout: 5_000 });
  if (messageContains) {
    const text = await modal.textContent();
    expect(text?.toLowerCase()).toContain(messageContains.toLowerCase());
  }
}

/** Assert the target-selection dialog is NOT present. */
async function expectNoConfirmModal(page: import('@playwright/test').Page): Promise<void> {
  const modal = page.locator('.target-selection-modal');
  await expect(modal).toHaveCount(0);
}

/** Click a planet entry in the sidebar by planet name, then wait for it to become active. */
async function clickPlanetEntry(
  page: import('@playwright/test').Page,
  planetName: string
): Promise<void> {
  const clicked = await page.evaluate((name: string) => {
    const entries = document.querySelectorAll('.planet-entry [class*="planet-entry-name"] span');
    for (const el of entries) {
      if (
        el.textContent &&
        el.textContent.startsWith(name) &&
        !el.className.includes('inline-rename') &&
        !el.className.includes('rename-display')
      ) {
        const header = el.closest('.planet-entry')?.querySelector('.planet-entry-header');
        if (header) {
          (header as HTMLElement).click();
          return true;
        }
      }
    }
    return false;
  }, planetName);
  if (!clicked) {
    throw new Error(`Could not find planet entry for "${planetName}"`);
  }
  await page.waitForTimeout(300);
  await expect(page.locator('.planet-entry.active')).toHaveCount(1, { timeout: 5_000 });
}

// ----------------------------------------------------------------
// Test setup
// ----------------------------------------------------------------

test.describe('War-state confirmation warnings', () => {
  let p2PlanetName: string;
  let p2StarId: number;

  test.beforeEach(async ({ request, page }) => {
    const galaxy = (await seedWarTestGalaxy(request)) as any;
    const planetKeys = Object.keys(galaxy.planets.explored);
    const explored = galaxy.planets.explored as Record<string, PlanetRow>;
    const p2PlanetKeys = planetKeys.filter((id) => explored[id].owner_id === 2);
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    p2PlanetName = explored[p2PlanetKeys[0]].name;
    p2StarId = explored[p2PlanetKeys[0]].star_id;

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    // Reload to pick up seeded game data
    await reloadGameState(page, 1);
  });

  // ================================================================
  // Invasion: ConfirmModal shown when invading non-war opponent
  // ================================================================

  test('invading enemy planet shows war confirmation modal', async ({ page }) => {
    await selectStar(page, p2StarId);
    await clickPlanetEntry(page, p2PlanetName);
    await page.waitForTimeout(300);

    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });

    const podCountInput = page.locator('.land-count-input');
    await podCountInput.fill('1');
    await page.waitForTimeout(100);

    await invadeBtn.click();
    await page.waitForTimeout(500);

    // Target selection dialog should appear with a live not-at-war warning
    await expectConfirmModal(page, 'not at war');

    // The dialog should mention the opponent
    const text = await page.locator('.target-selection-modal').textContent();
    expect(text).toMatch(/Player 2|will damage diplomatic relations/i);
  });

  test('confirming war modal proceeds with invasion', async ({ page, request }) => {
    await selectStar(page, p2StarId);
    await clickPlanetEntry(page, p2PlanetName);
    await page.waitForTimeout(300);

    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });

    await invadeBtn.click();
    await page.waitForTimeout(500);
    await confirmWarModal(page);

    // Invasion confirmation message should appear
    const invReadyMsg = page.locator('.inv-ready');
    await expect(invReadyMsg).toBeVisible({ timeout: 5_000 });
    expect(await invReadyMsg.textContent()).toContain('orbiting');

    // End Turn
    await page.getByRole('button', { name: 'End Turn' }).click();
    await page.waitForTimeout(3000);

    // Verify ownership changed via API
    const p1State = await getGameState(request, 1);
    const owned = (p1State as any).planets.owned;
    expect(Object.keys(owned).length).toBeGreaterThan(0);
  });

  test('canceling war modal aborts invasion', async ({ page }) => {
    await selectStar(page, p2StarId);
    await clickPlanetEntry(page, p2PlanetName);
    await page.waitForTimeout(300);

    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });
    await invadeBtn.click();
    await page.waitForTimeout(500);

    await cancelWarModal(page);

    // Target selection dialog should no longer be visible
    await expect(page.locator('.target-selection-modal')).toBeHidden({ timeout: 5_000 });

    // Invasion confirmation should NOT appear
    await expect(page.locator('.inv-ready')).toBeHidden({ timeout: 2_000 });
  });

  test('target dialog updates treaty warning live as targets are toggled', async ({ page }) => {
    await page.route('**/api/get_player_game_data', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const states = Array.isArray(body.diplomaticStates) ? body.diplomaticStates : [];
      const existing = states.find((ds: any) => ds.opponentId === 2);
      if (existing) {
        existing.treaty = 'non_aggression';
        existing.state = 'peace';
      } else {
        states.push({
          opponentId: 2,
          standing: 50,
          state: 'peace',
          treaty: 'non_aggression',
          tradeActive: false,
          techsShared: [],
          opponentTechIds: [],
        });
      }
      body.diplomaticStates = states;
      await route.fulfill({ response, json: body });
    });
    await reloadGameState(page, 1);

    await selectStar(page, p2StarId);
    await clickPlanetEntry(page, p2PlanetName);
    await page.waitForTimeout(300);

    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });
    await invadeBtn.click();

    const modal = page.locator('.target-selection-modal');
    await expect(modal).toBeVisible({ timeout: 5_000 });
    const checkbox = modal.locator('input[type="checkbox"]').first();
    await expect(checkbox).not.toBeChecked();
    await expect(modal.locator('.target-treaty-warning')).toHaveCount(0);

    await checkbox.check();
    const warning = modal.locator('.target-treaty-warning');
    await expect(warning).toContainText('Non-Aggression Pact');
    await expect(warning).toContainText('standing');
    await expect(modal.locator('button.danger')).toHaveText('Confirm Invasion');

    await checkbox.uncheck();
    await expect(modal.locator('.target-treaty-warning')).toHaveCount(0);
    await expect(modal.locator('button.danger')).toBeDisabled();

    await modal.locator('button.secondary').click();
    await expect(modal).toBeHidden();
    await expect(page.locator('.inv-ready')).toBeHidden({ timeout: 2_000 });
  });

  // ================================================================
  // Combat Arena: target dialog shown even when already at war
  // ================================================================

  test('target dialog is shown and confirms directly when already at war', async ({
    page,
    request,
  }) => {
    // Combat arena initializes all players at war
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as any;

    // Find P2's planet
    const exploredPlanets: Record<string, PlanetRow> = galaxyData.planets.explored;
    const p2PlanetKeys = Object.keys(exploredPlanets).filter(
      (id) => exploredPlanets[id].owner_id === 2
    );
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    const enemyPlanetName = exploredPlanets[p2PlanetKeys[0]].name;
    const starId = galaxyData.stars[0].id;

    // Move P2's armed ships away so invasion isn't blocked
    const p2State = await getGameState(request, 2);
    const neutralPlanetId = Number(
      Object.keys(exploredPlanets).find((id: string) => exploredPlanets[id].owner_id === null)
    );
    const p2ArmedShips = (p2State as any).ships.own.filter(
      (s: any) =>
        s.design &&
        s.design.components.some((c: string) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    if (neutralPlanetId > 0) {
      for (const as of p2ArmedShips) {
        await request.post(`${apiBaseUrl()}/api/move_ship`, {
          data: { currentPlayer: 2, ship_id: as.id, dest_planet_id: neutralPlanetId },
        });
      }
    }

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await selectStar(page, starId);
    await expect(page.locator('.planet-entry')).toHaveCount(4, { timeout: 5_000 });

    await clickPlanetEntry(page, enemyPlanetName);
    await page.waitForTimeout(300);

    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });
    await invadeBtn.click();
    await expectConfirmModal(page);
    await confirmWarModal(page);

    // Invasion-ready indicator should appear after confirming
    await expect(page.locator('.inv-ready')).toBeVisible({ timeout: 5_000 });
  });

  // ================================================================
  // Modal UI: confirm and cancel buttons work correctly
  // ================================================================

  test('modal confirm and cancel buttons do not trigger invasion when not clicked', async ({
    page,
  }) => {
    await selectStar(page, p2StarId);
    await clickPlanetEntry(page, p2PlanetName);
    await page.waitForTimeout(300);

    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });
    await invadeBtn.click();
    await page.waitForTimeout(500);

    await expectConfirmModal(page, 'not at war');

    // Click a point in the backdrop area outside the modal to cancel
    await page.evaluate(() => {
      const backdrop = document.querySelector('.modal-backdrop') as HTMLElement;
      const modal = backdrop?.querySelector('.target-selection-modal') as HTMLElement;
      if (backdrop && modal) {
        const modalRect = modal.getBoundingClientRect();
        const backdropRect = backdrop.getBoundingClientRect();
        // Click top-left corner of backdrop (outside modal)
        const targetX = backdropRect.left + 10;
        const targetY = backdropRect.top + 10;
        // Only click if this point is outside the modal
        if (
          targetX < modalRect.left ||
          targetX > modalRect.right ||
          targetY < modalRect.top ||
          targetY > modalRect.bottom
        ) {
          const event = new MouseEvent('click', {
            clientX: targetX,
            clientY: targetY,
            bubbles: true,
          });
          backdrop.dispatchEvent(event);
        }
      }
    });
    await page.waitForTimeout(500);

    // Modal should be gone
    await expect(page.locator('.target-selection-modal')).toBeHidden({ timeout: 5_000 });

    // No invasion should have been initiated
    await expect(page.locator('.inv-ready')).toBeHidden({ timeout: 2_000 });
  });
});

test.describe('PlanetsModal battle target dialog', () => {
  test('confirms invasion through the target dialog when already at war', async ({
    request,
    page,
  }) => {
    const galaxy = (await seedWarTestGalaxy(request)) as any;
    const explored = galaxy.planets.explored as Record<string, PlanetRow>;
    const p2PlanetKey = Object.keys(explored).find((id) => explored[id].owner_id === 2)!;
    const p2PlanetName = explored[p2PlanetKey].name;

    let accepted = false;
    for (let i = 0; i < 20 && !accepted; i++) {
      const warRes = await request.post(`${apiBaseUrl()}/api/offer_treaty`, {
        data: { currentPlayer: 1, opponentId: 2, treatyType: 'war' },
      });
      expect(warRes.status()).toBe(200);
      accepted = (await warRes.json()).accepted === true;
    }
    expect(accepted).toBe(true);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await reloadGameState(page, 1);

    await page.locator('header').getByRole('button', { name: 'Planets' }).click();
    const dialog = page.getByRole('dialog', { name: 'Planets' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    await dialog
      .locator('select')
      .first()
      .evaluate((el) => {
        const sel = el as HTMLSelectElement;
        sel.value = 'all';
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
    await page.waitForTimeout(200);

    const entry = dialog.locator('.planet-entry').filter({ hasText: p2PlanetName }).first();
    await entry.locator('.planet-entry-header').click();
    await page.waitForTimeout(300);

    await dialog.locator('.invade-btn').click();
    await expectConfirmModal(page);
    const [landRes] = await Promise.all([
      page.waitForResponse(new RegExp('/api/land_troops')),
      page.locator('.target-selection-modal button.danger').click(),
    ]);
    expect(landRes.status()).toBe(200);
    await expectNoConfirmModal(page);
  });
});
