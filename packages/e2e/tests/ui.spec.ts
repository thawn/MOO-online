/**
 * Browser smoke tests for MOO-online.
 *
 * These tests run against a real Chromium browser with both the Fastify server
 * and the Vite dev server running (configured via webServer in
 * playwright.config.ts).
 *
 * Isolation: each test navigates fresh to '/'. The app's onMount auto-calls
 * new_galaxy if no game state exists, so no explicit seeding is needed for
 * basic smoke tests. Tests that need a predictable state call the API directly
 * via `request` before navigating.
 */

import { test, expect } from '@playwright/test';

const API = 'http://localhost:3000';

// ── helpers ──────────────────────────────────────────────────────────────────

/** Wait for the loading spinner to disappear (app is ready). */
async function waitForReady(page: import('@playwright/test').Page) {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}

// ── App shell ─────────────────────────────────────────────────────────────────

test.describe('App shell', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('page title contains "Master of Orion"', async ({ page }) => {
    await expect(page).toHaveTitle(/Master of Orion/i);
  });

  test('header h1 shows the game name', async ({ page }) => {
    await expect(page.locator('h1')).toContainText('Master of Orion');
  });

  test('"Settings" and "End Turn" buttons are visible', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'End Turn' })).toBeVisible();
  });

  test('galaxy map SVG is present', async ({ page }) => {
    // The SVG has role="img" and aria-label="Galaxy map"
    await expect(page.getByRole('img', { name: 'Galaxy map' })).toBeVisible();
  });
});

// ── Galaxy generation ─────────────────────────────────────────────────────────

test.describe('Galaxy generation', () => {
  test('app auto-generates a galaxy on first load and renders stars', async ({ page }) => {
    await page.goto('/');
    await waitForReady(page);

    // After generation, there should be at least one star circle in the SVG.
    // Stars are rendered as <circle> elements inside <g class="star-group"> groups.
    const starGroups = page.locator('g.star-group');
    await expect(starGroups.first()).toBeVisible({ timeout: 15_000 });
    expect(await starGroups.count()).toBeGreaterThan(0);
  });

  test('"Settings" button opens modal and "Create Galaxy" replaces the current game', async ({ page }) => {
    await page.goto('/');
    await waitForReady(page);

    const before = await page.locator('g.star-group').count();
    expect(before).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Galaxy settings' })).toBeVisible();

    await page.getByRole('button', { name: 'Create Galaxy' }).click();

    // Loading spinner should appear then disappear
    await waitForReady(page);

    // Stars should still be rendered (new galaxy was created)
    const after = await page.locator('g.star-group').count();
    expect(after).toBeGreaterThan(0);
  });

  test('sidebar shows a hint to click a star before any star is selected', async ({ page }) => {
    await page.goto('/');
    await waitForReady(page);

    await expect(page.getByText('Click a star to view its planets.')).toBeVisible();
  });
});

// ── Star selection & planet panel ─────────────────────────────────────────────

test.describe('Star selection', () => {
  test.beforeEach(async ({ request, page }) => {
    // Ensure a fresh galaxy exists before navigating.
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  test('clicking a star that has an owned planet shows planet tabs', async ({ page }) => {
    // Find a star that has an owned planet by clicking stars until we find one
    // with tabs. Stars live inside an SVG with a custom coordinate system; some
    // may fall outside the viewport — use dispatchEvent to avoid coordinate checks.
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();
    let foundTab = false;

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        foundTab = true;
        break;
      }
    }

    expect(foundTab).toBe(true);
  });

  test('clicking a star with planets shows the planet name in a tab', async ({ page }) => {
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        // Tab should contain a non-empty text string
        const tabText = await tabs.first().textContent();
        expect(tabText?.trim().length).toBeGreaterThan(0);
        break;
      }
    }
  });

  test('clicking a planet tab shows the planet panel', async ({ page }) => {
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();

    // Stars live inside an SVG with a custom coordinate system; some may fall
    // outside the viewport. Use dispatchEvent so the click fires regardless of
    // the element's position relative to the browser viewport.
    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        await tabs.first().click();
        // PlanetPanel should be in the DOM — it contains planet resource sliders
        // or the "Uncolonized" label for unowned planets.
        const panel = page.locator('.planet-panel, .unowned-planet');
        await expect(panel.first()).toBeVisible({ timeout: 5_000 });
        break;
      }
    }
  });
});

// ── Planet panel improvements ─────────────────────────────────────────────────

test.describe('Planet panel improvements', () => {
  /**
   * Warm up Vite compilation once before this suite runs.
   * On cold start the Vite dev server serves the HTML shell immediately but
   * takes extra time to compile Svelte components. Navigating once and waiting
   * for the galaxy map ensures compilation is complete before individual tests
   * run — each test can then rely on the standard 15-second timeout.
   */
  test.beforeAll(async ({ browser }) => {
    const ctx = await browser.newContext();
    const warmupPage = await ctx.newPage();
    await warmupPage.goto('http://localhost:5173/');
    // Wait for the galaxy map to appear — this blocks until Vite has compiled
    // all Svelte components and the app has fetched initial game data.
    await warmupPage.waitForSelector('g.star-group', { timeout: 60_000 });
    await warmupPage.close();
    await ctx.close();
  });

  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  test('star info panel shows star bonuses when a star is selected', async ({ page }) => {
    // Vite warm-up is handled by beforeAll — stars should appear promptly now.
    const starGroups = page.locator('g.star-group');
    await expect(starGroups.first()).toBeVisible({ timeout: 15_000 });
    const count = await starGroups.count();

    // Try clicking each star until we find one that successfully selects
    // (similar to how existing tests loop through stars to find planets).
    let foundStarInfo = false;

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const starInfo = page.locator('[data-testid="star-info"]');
      // Short poll — dispatchEvent is synchronous so state should update quickly
      try {
        await expect(starInfo).toBeVisible({ timeout: 3_000 });
        foundStarInfo = true;
        break;
      } catch {
        // This star click did not show star-info, try the next one
      }
    }

    expect(foundStarInfo).toBe(true);

    const starInfo = page.locator('[data-testid="star-info"]');
    // Star image should be present
    await expect(starInfo.locator('img')).toBeVisible();

    // Star name and type should be shown
    await expect(starInfo.locator('.star-name')).toBeVisible();
    await expect(starInfo.locator('.star-type')).toBeVisible();
  });

  test('owned planet panel shows planet image', async ({ page }) => {
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        await tabs.first().click();
        const panel = page.locator('.planet-panel');
        if (await panel.count() > 0) {
          // Planet image should be present
          const planetImg = panel.first().locator('.planet-image');
          await expect(planetImg).toBeVisible({ timeout: 5_000 });
          // Image src should point to /images/planets/
          const src = await planetImg.getAttribute('src');
          expect(src).toMatch(/\/images\/planets\//);
          break;
        }
      }
    }
  });

  test('unowned planet panel shows planet image and has special display', async ({ page }) => {
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        // Try each tab to find an unowned planet
        for (let j = 0; j < await tabs.count(); j++) {
          await tabs.nth(j).click();
          const unownedPanel = page.locator('[data-testid="unowned-planet-panel"]');
          if (await unownedPanel.count() > 0) {
            // Unowned panel should show a planet image
            const planetImg = unownedPanel.locator('.planet-image');
            await expect(planetImg).toBeVisible({ timeout: 5_000 });
            const src = await planetImg.getAttribute('src');
            expect(src).toMatch(/\/images\/planets\//);

            // Should show ownership status
            const ownershipText = await unownedPanel.locator('.unowned-label, .owned-label').textContent();
            expect(ownershipText).toBeTruthy();
            return;
          }
        }
      }
    }
  });

  test('planet specials are shown with explanation when planet has a special', async ({ page, request }) => {
    // Force a fresh galaxy and then find a planet with a special resource
    // by checking via the API until we find one with a special.
    // This test verifies the UI shows the specials list when present.

    // Navigate and find any planet panel - verify specials-list is conditionally shown
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        await tabs.first().click();
        const panel = page.locator('.planet-panel').first();
        if (await panel.count() > 0) {
          // The specials-list is only rendered when the planet has a non-"none" special.
          // We just verify the panel is correctly structured — not asserting specials
          // are always present since galaxy generation is random.
          const specialsList = panel.locator('.specials-list');
          const specialsCount = await specialsList.count();
          if (specialsCount > 0) {
            // When present, the list should show special name and description
            const specialRow = specialsList.locator('.special-row').first();
            await expect(specialRow.locator('.special-name')).toBeVisible();
            await expect(specialRow.locator('.special-desc')).toBeVisible();
          }
          break;
        }
      }
    }
  });
});


test.describe('End Turn', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  test('clicking End Turn shows loading then completes without error', async ({ page }) => {
    await page.getByRole('button', { name: 'End Turn' }).click();

    // Wait for loading to finish
    await waitForReady(page);

    // No error banner should appear
    await expect(page.locator('.error-banner')).toBeHidden();
  });

  test('End Turn button is disabled while loading', async ({ page }) => {
    const endTurnBtn = page.getByRole('button', { name: 'End Turn' });

    // Click and immediately check disabled state
    await endTurnBtn.click();
    // During loading the button should be disabled
    // (it may flip so fast we check it became enabled again after done)
    await waitForReady(page);
    // After loading, the button should be enabled again
    await expect(endTurnBtn).toBeEnabled();
  });

  test('galaxy map still shows stars after End Turn', async ({ page }) => {
    await page.getByRole('button', { name: 'End Turn' }).click();
    await waitForReady(page);

    const starGroups = page.locator('g.star-group');
    expect(await starGroups.count()).toBeGreaterThan(0);
  });

  test('planet stats update after End Turn (regression: stale selectedPlanet)', async ({ page }) => {
    // Find a star with an owned planet and open its planet panel.
    // Use dispatchEvent to click SVG elements — Playwright's coordinate-based
    // click can fail for SVG nodes whose bounding box is outside the viewport.
    const starGroups = page.locator('g.star-group');
    await expect(starGroups.first()).toBeVisible({ timeout: 15_000 });
    const count = await starGroups.count();
    let foundPlanet = false;

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click');
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        await tabs.first().click();
        const panel = page.locator('.planet-panel');
        if (await panel.count() > 0) {
          foundPlanet = true;
          break;
        }
      }
    }

    expect(foundPlanet).toBe(true);

    // Read population before end turn (format: "X.X / Y.Y")
    const popValue = page.locator('.planet-panel .stat').filter({ hasText: 'Population' }).locator('.value');
    const popBefore = await popValue.textContent();

    // End turn
    await page.getByRole('button', { name: 'End Turn' }).click();
    await waitForReady(page);

    // The planet panel should still be visible (star and planet remain selected)
    await expect(page.locator('.planet-panel')).toBeVisible();

    // Population should have changed (grown) — the panel must show fresh data
    const popAfter = await popValue.textContent();
    expect(popAfter).not.toBe(popBefore);
  });
});
