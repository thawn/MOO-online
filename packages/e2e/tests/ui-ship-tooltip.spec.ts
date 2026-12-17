/**
 * E2E tests for ship hover tooltips on the galaxy map.
 *
 * Covers:
 *  - Own ships at a star show a tooltip with ship names on hover
 *  - Own ships in transit show a tooltip with ship name on hover
 *  - Enemy detected ships at a star show a tooltip with ship names on hover
 */

import {
  test,
  apiBaseUrl,
  viteBaseUrl,
  seedTestGalaxy,
  seedWithTechs,
  waitForReady,
} from './fixtures/api.js';
import { expect } from '@playwright/test';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

test.describe('Ship hover tooltips', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('hovering own ship diamond at a star shows ship names tooltip', async ({ page }) => {
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // The own ship diamond is a cyan polygon in the star group
    const ownDiamond = page
      .locator(`g.star-group[data-star-id="${P1_HOMESTAR_ID}"] polygon[fill="#00ffcc"]`)
      .first();
    await expect(ownDiamond).toBeVisible({ timeout: 5_000 });

    await ownDiamond.hover();

    const tooltip = page.locator('.ship-tooltip');
    await expect(tooltip).toBeVisible({ timeout: 2_000 });
    const text = await tooltip.textContent();
    expect(text).toBeTruthy();
    expect(text!.trim().length).toBeGreaterThan(0);
  });

  test('tooltip disappears when mouse leaves own ship diamond', async ({ page }) => {
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const ownDiamond = page
      .locator(`g.star-group[data-star-id="${P1_HOMESTAR_ID}"] polygon[fill="#00ffcc"]`)
      .first();
    await expect(ownDiamond).toBeVisible({ timeout: 5_000 });

    await ownDiamond.hover();
    await expect(page.locator('.ship-tooltip')).toBeVisible({ timeout: 2_000 });

    // Move mouse away to an empty part of the page
    await page.mouse.move(10, 10);
    await expect(page.locator('.ship-tooltip')).toBeHidden({ timeout: 2_000 });
  });

  test('hovering own ship in transit shows tooltip with ship name', async ({ page, request }) => {
    // Move a ship to put it in transit
    const state = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } })
    ).json();
    const scout = (state.ships.own as { id: number; name: string; location_type: string }[]).find(
      (s) => s.location_type === 'star'
    );
    expect(scout).toBeTruthy();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scout!.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // Verify the move was accepted
    const stateAfter = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } })
    ).json();
    const inTransit = (
      stateAfter.ships.own as { id: number; name: string; location_type: string }[]
    ).find((s) => s.id === scout!.id && s.location_type === 'transit');
    expect(inTransit).toBeTruthy();

    // Reload so map reflects the transit ship
    await page.reload();
    await waitForReady(page);

    // Transit ship diamond: use the aria-label set on own-transit polygons
    const transitDiamond = page
      .getByRole('button', { name: `Select transit ship ${scout!.name}` })
      .first();
    await expect(transitDiamond).toBeVisible({ timeout: 5_000 });

    await transitDiamond.hover();

    const tooltip = page.locator('.ship-tooltip');
    await expect(tooltip).toBeVisible({ timeout: 2_000 });
    const text = await tooltip.textContent();
    expect(text!.trim()).toContain(scout!.name);
  });

  test('clicking an own transit ship shows its details without unavailable actions', async ({
    page,
    request,
  }) => {
    const state = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } })
    ).json();
    const ship = state.ships.own.find((s: { location_type: string }) => s.location_type === 'star');
    const move = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ship.id, dest_star_id: STAR_WITHIN_RANGE },
    });
    expect(move.ok()).toBeTruthy();
    await page.reload();
    await waitForReady(page);

    await page.getByRole('button', { name: `Select transit ship ${ship.name}` }).click();
    const dialog = page.getByRole('dialog', { name: 'Ship details' });
    await expect(dialog).toContainText(ship.name);
    await expect(dialog).toContainText('In transit');
    await expect(dialog).toContainText('Beta');
    await expect(dialog).toContainText('ETA');
    await expect(dialog.getByRole('button', { name: 'Redirect' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Intercept' })).toHaveCount(0);
  });

  test('transit details start redirect and intercept actions when researched', async ({
    page,
    request,
  }) => {
    await seedWithTechs(request, ['Remote Redirect', 'FTL Interception']);
    const state = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } })
    ).json();
    const ship = state.ships.own.find((s: { location_type: string }) => s.location_type === 'star');
    const move = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ship.id, dest_star_id: STAR_WITHIN_RANGE },
    });
    expect(move.ok()).toBeTruthy();
    await page.reload();
    await waitForReady(page);

    const transitShip = page.getByRole('button', { name: `Select transit ship ${ship.name}` });
    await transitShip.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Ship details' });
    await dialog.getByRole('button', { name: 'Redirect' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('svg.move-mode')).toBeVisible();
    await page.locator('.cancel-btn').click();

    await transitShip.click();
    await dialog.getByRole('button', { name: 'Intercept' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('dialog', { name: 'Select intercept target' })).toBeVisible();
  });
});
