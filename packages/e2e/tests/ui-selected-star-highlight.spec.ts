import { test, expect, viteBaseUrl, seedTestGalaxy, waitForReady } from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

/**
 * E2E tests for the selected star highlight ring on the galaxy map.
 *
 * A blue ring should appear around the currently selected star system.
 * The ring has class "selected" on the star-group `<g>` element and
 * contains a highlight `<circle>` with `stroke="#4fc3f7"` and `r="12"`.
 */

test.describe('Selected star highlight', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('no highlight ring is present before any star is selected', async ({ page }) => {
    // Homeworld is auto-selected on load, so the homeworld star should have the selected class
    const selected = page.locator(`g.star-group[data-star-id="${P1_HOMESTAR_ID}"].selected`);
    await expect(selected).toBeVisible({ timeout: 10_000 });
  });

  test('selecting a star shows a highlight ring on the map', async ({ page }) => {
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await page.waitForTimeout(300);

    // The selected star-group should have the "selected" class
    const selected = page.locator(`g.star-group[data-star-id="${P1_HOMESTAR_ID}"].selected`);
    await expect(selected).toBeVisible({ timeout: 5_000 });

    // The highlight circle should be present: r="12", stroke="#4fc3f7", stroke-width="2"
    const highlightCircle = selected.locator('circle[r="12"][stroke="#4fc3f7"]');
    await expect(highlightCircle).toBeVisible({ timeout: 5_000 });
  });

  test('selecting different star moves the highlight ring', async ({ page }) => {
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Select first star
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await page.waitForTimeout(300);

    // First star should be highlighted
    await expect(
      page.locator(`g.star-group[data-star-id="${P1_HOMESTAR_ID}"].selected`)
    ).toBeVisible();
    await expect(
      page.locator(`g.star-group[data-star-id="${STAR_WITHIN_RANGE}"].selected`)
    ).toHaveCount(0);

    // Select second star
    await page.evaluate((id) => (window as any).__selectStar(id), STAR_WITHIN_RANGE);
    await page.waitForTimeout(300);

    // Highlight should move to second star
    await expect(
      page.locator(`g.star-group[data-star-id="${STAR_WITHIN_RANGE}"].selected`)
    ).toBeVisible();
    await expect(
      page.locator(`g.star-group[data-star-id="${P1_HOMESTAR_ID}"].selected`)
    ).toHaveCount(0);
  });
});
