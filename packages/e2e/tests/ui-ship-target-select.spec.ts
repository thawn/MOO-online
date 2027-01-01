/**
 * E2E tests for ship target select mode: hovering over a destination star
 * in move mode updates the sidebar to show that star's information.
 */

import {
  test,
  expect,
  apiBaseUrl,
  nextTurn,
  seedTestGalaxy,
  seedWithTechs,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import {
  P1_HOMESTAR_ID,
  STAR_WITHIN_RANGE,
  STAR_WITHIN_RANGE_2,
} from './fixtures/galaxy.fixture.js';

test.describe('UI: ship target select mode sidebar', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
  });

  test('hovering destination star in move mode shows that star in sidebar', async ({ page }) => {
    // Select P1 homeworld star — ships spawn there
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Click Move on a ship to enter move mode
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Hover over the reachable destination star (STAR_WITHIN_RANGE)
    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('mouseenter');

    // The star-tab should now show the destination star's name ("Beta")
    await expect(page.locator('.star-tab .tab-name')).toContainText('Beta', { timeout: 5_000 });

    // The sidebar should reflect hover-target state (blue accent border)
    await expect(page.locator('.star-tab.hovered-target')).toBeVisible();

    // The "move target" label should be visible
    await expect(page.locator('.star-tab .tab-distance', { hasText: 'move target' })).toBeVisible();

    // Planet entries should be for the destination star's planets
    // Star 2 (Beta) has no planets and is unexplored — sidebar shows "Unexplored"
    await expect(page.locator('.no-planets.unexplored')).toBeVisible({ timeout: 5_000 });
  });

  test('moving away from destination star reverts sidebar to selected star', async ({ page }) => {
    // Select P1 homeworld star
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter move mode
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Hover over destination star
    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('mouseenter');
    await expect(page.locator('.star-tab .tab-name')).toContainText('Beta', { timeout: 5_000 });

    // Move away — dispatch mouseleave
    await destStar.dispatchEvent('mouseleave');

    // Sidebar should revert to the selected star (Alpha, P1 homeworld)
    await expect(page.locator('.star-tab .tab-name')).toContainText('Alpha', { timeout: 5_000 });
    await expect(page.locator('.star-tab.hovered-target')).toBeHidden({ timeout: 5_000 });
  });

  test('hovering another destination star updates sidebar accordingly', async ({ page }) => {
    // Select P1 homeworld star
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter move mode
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Hover over star 2 (Beta)
    const star2 = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(star2).toBeVisible();
    await star2.dispatchEvent('mouseenter');
    await expect(page.locator('.star-tab .tab-name')).toContainText('Beta', { timeout: 5_000 });

    // Hover over the origin star — it has class "origin" not "destination", so no hover callback fires
    // Instead, hover over origin (which is NOT a destination, so sidebar should stay on Beta)
    const originStar = page.locator('g.star-group[data-star-id="1"].origin').first();
    await expect(originStar).toBeVisible();
    await originStar.dispatchEvent('mouseenter');

    // Sidebar should still show Beta (origin star is not a destination)
    await expect(page.locator('.star-tab .tab-name')).toContainText('Beta', { timeout: 5_000 });
  });

  test('canceling move mode clears hover-target state', async ({ page }) => {
    // Select P1 homeworld star
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Enter move mode
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 1000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Hover over destination star
    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('mouseenter');
    await expect(page.locator('.star-tab.hovered-target')).toBeVisible({ timeout: 5_000 });

    // Move away from destination star so cancel button is accessible
    await destStar.dispatchEvent('mouseleave');

    // Cancel move mode
    await page.locator('.cancel-btn').click();
    await expect(page.locator('svg.move-mode')).toBeHidden();

    // Sidebar should no longer have hovered-target class
    await expect(page.locator('.star-tab.hovered-target')).toBeHidden({ timeout: 5_000 });
  });

  test('redirect ETA is measured from current transit position', async ({ page, request }) => {
    const seeded = (await seedWithTechs(request, ['Remote Redirect'])) as {
      ships: { own: Array<{ id: number; name: string; location_type: string }> };
    };
    const ship = seeded.ships.own.find((s) => s.location_type === 'star');
    expect(ship).toBeTruthy();

    const move = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ship!.id, dest_star_id: STAR_WITHIN_RANGE_2 },
    });
    expect(move.ok()).toBeTruthy();
    await nextTurn(request, 1);

    const state = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json();
    const inTransit = state.ships.own.find(
      (s: { location_type: string; dest_star_id: number | null }) =>
        s.location_type === 'transit' && s.dest_star_id === STAR_WITHIN_RANGE_2
    );
    expect(inTransit).toBeTruthy();
    expect(Number(inTransit.transit_progress)).toBeGreaterThan(0);

    const originStar = state.stars.find(
      (s: { id: number }) => s.id === Number(inTransit.location_id)
    );
    const currentDestStar = state.stars.find(
      (s: { id: number }) => s.id === Number(inTransit.dest_star_id)
    );
    const ox = Number(inTransit.origin_x ?? originStar.x);
    const oy = Number(inTransit.origin_y ?? originStar.y);
    const progress = Number(inTransit.transit_progress);
    const currentX = ox + (currentDestStar.x - ox) * progress;
    const currentY = oy + (currentDestStar.y - oy) * progress;
    const targetStar = state.stars.find((s: { id: number }) => s.id === STAR_WITHIN_RANGE_2);
    const dist = Math.hypot(currentX - targetStar.x, currentY - targetStar.y);
    const ftlSpeed = Number(state.players.player['1'].ftl_speed);
    const expectedTurns = Math.max(1, Math.ceil(dist / ftlSpeed));

    await page.reload();
    await waitForReady(page);

    await page.getByRole('button', { name: `Select transit ship ${inTransit.name}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Ship details' });
    await dialog.getByRole('button', { name: 'Redirect' }).click();
    await expect(dialog).toBeHidden();

    const destStar = page
      .locator(`g.star-group.destination[data-star-id="${STAR_WITHIN_RANGE_2}"]`)
      .first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('mouseenter');

    const etaText = destStar.locator('text', { hasText: /turn/ });
    await expect(etaText).toHaveText(`${expectedTurns} turn${expectedTurns === 1 ? '' : 's'}`);
  });
});
