/**
 * E2E test: star type description for unexplored star systems in sidebar.
 *
 * When an unexplored star system is selected, the sidebar should show the star
 * type description above the "Unexplored" label.
 */

import { test } from './fixtures/api.js';
import { expect } from '@playwright/test';
import { seedTestGalaxy, viteBaseUrl, waitForReady, getGameState } from './fixtures/api.js';
import { FAR_UNEXPLORED_STAR } from './fixtures/galaxy.fixture.js';

test.describe('Unexplored star system sidebar', () => {
  test('shows star type description above Unexplored label', async ({ request, page }) => {
    await seedTestGalaxy(request);

    // Confirm the far unexplored star type from the API
    const gameState = (await getGameState(request, 1)) as any;
    const farStar = gameState.stars.find((s: any) => s.id === FAR_UNEXPLORED_STAR);
    expect(farStar).toBeDefined();
    expect(farStar.type).toBe('yellow');

    // Look up the star type description from config
    const starTypeConfig = gameState.config.starTypes.find((st: any) => st.type === farStar.type);
    expect(starTypeConfig).toBeDefined();
    expect(starTypeConfig.description.length).toBeGreaterThan(0);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Ensure page is fully interactive
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Select the far unexplored star via the test hook
    await page.evaluate((id: number) => {
      (window as any).__selectStar(id);
    }, FAR_UNEXPLORED_STAR);

    // Wait for the sidebar to show "Unexplored" text
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.no-planets.unexplored');
        return el !== null;
      },
      { timeout: 5_000 }
    );

    // Verify the star description appears above the Unexplored label
    const descriptionEl = page.locator('.star-description');
    await expect(descriptionEl).toBeVisible({ timeout: 5_000 });

    // The visible text should match the description from the config (trimmed)
    const visibleText = await descriptionEl.textContent();
    expect(visibleText?.trim()).toBe(starTypeConfig.description.trim());
  });

  test('does NOT show star description for explored empty system', async ({ request, page }) => {
    await seedTestGalaxy(request);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Select the unexplored star to verify it shows description
    await page.evaluate((id: number) => {
      (window as any).__selectStar(id);
    }, FAR_UNEXPLORED_STAR);

    await page.waitForFunction(
      () => {
        const el = document.querySelector('.no-planets.unexplored');
        return el !== null;
      },
      { timeout: 5_000 }
    );

    // The unexplored star should show the description
    await expect(page.locator('.star-description')).toBeVisible({ timeout: 5_000 });

    // Now select P1 homeworld (star 1) — explored, has planets — no description shown
    await page.evaluate((id: number) => {
      (window as any).__selectStar(id);
    }, 1);

    // Should NOT have the star description element for an explored system with planets
    await page.waitForFunction(
      () => {
        const el = document.querySelector('.star-description');
        return el === null || !el.classList.contains('star-description');
      },
      { timeout: 5_000 }
    );

    expect(await page.locator('.star-description').count()).toBe(0);
  });
});
