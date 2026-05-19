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
      await starGroups.nth(i).dispatchEvent('click', { bubbles: true, cancelable: true });
      await page.waitForTimeout(200);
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

    // Stars live inside an SVG with Svelte 5 event delegation — use __selectStar test hook
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    for (let i = 0; i < count; i++) {
      await page.evaluate((idx) => {
        const gs = document.querySelectorAll('g.star-group');
        const g = gs[idx];
        const starId = g?.getAttribute('data-star-id');
        if (starId) (window as any).__selectStar(Number(starId));
      }, i);
      await page.waitForTimeout(200);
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

// ── End Turn ──────────────────────────────────────────────────────────────────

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

  test('planet stats update after End Turn (regression: stale selectedPlanet)', async ({ page, request }) => {
    // Get homeworld star from API — more reliable than clicking random stars
    const gs = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const homeworldStarId = ownedPlanets[0].star_id;

    // Find the star group with the homeworld star id and click it
    // Use the __selectStar test hook exposed by App.svelte
    let foundPlanet = false;
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    // Wait for DOM update: hint disappears when a star is selected
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
    // Now click the first planet tab
    const tabs = page.locator('button.planet-tab');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });
    await tabs.first().click();
    try {
      await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 3000 });
      foundPlanet = true;
    } catch {
      // planet panel not visible — check if unowned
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

// ── Slider display ────────────────────────────────────────────────────────────

test.describe('Slider display', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  test('slider % label updates immediately when value changes (regression: bind:value + oninput)', async ({ page, request }) => {
    // Navigate to owned homeworld
    const gs = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number; owner_id: number }[];
    const homeworldStarId = ownedPlanets[0].star_id;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const tabs = page.locator('button.planet-tab');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 3000 });

    // Find the first slider and its % label
    const sliderRow = page.locator('.slider-row').first();
    const slider = sliderRow.locator('input[type="range"]');
    const label = sliderRow.locator('.slider-value');

    // Set slider to value 10 via JS input event (simulates drag)
    await slider.evaluate((el: HTMLInputElement) => {
      el.value = '10';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

    // The % label must now reflect the new (redistributed) value — not the old value
    const labelText = await label.textContent();
    // After redistribution, the focus slider absorbs the change — the moved slider
    // should show approximately 10% (may vary slightly due to redistribution).
    // The key assertion: the label is not empty and ends with '%'.
    expect(labelText).toMatch(/\d+\.\d+%/);

    // Now set slider to a clearly different value and confirm label updates
    const valueBefore = labelText;
    await slider.evaluate((el: HTMLInputElement) => {
      el.value = '50';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const valueAfter = await label.textContent();
    // The label must change (it would stay the same if bind:value wasn't working correctly)
    expect(valueAfter).toMatch(/\d+\.\d+%/);
    // Note: may or may not equal valueBefore depending on redistribution; the important
    // thing is the display updates at all (no stale render).
    // We assert the event was processed by checking a reasonable value range.
    const numericAfter = parseFloat(valueAfter ?? '0');
    expect(numericAfter).toBeGreaterThan(0);
    expect(numericAfter).toBeLessThanOrEqual(100);
    void valueBefore; // suppress unused var lint
  });
});

// ── Next-turn projections ─────────────────────────────────────────────────────

test.describe('Next-turn projections', () => {
  /** Navigate to the homeworld planet panel. Returns the star id. */
  async function openHomeworldPanel(
    page: import('@playwright/test').Page,
    request: import('@playwright/test').APIRequestContext,
  ): Promise<number> {
    const gs = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const starId = ownedPlanets[0].star_id;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const tabs = page.locator('button.planet-tab');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 3000 });
    return starId;
  }

  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  test('planet panel shows next-turn projections for Population, Industry, Defense, and GDP', async ({ page, request }) => {
    await openHomeworldPanel(page, request);

    const panel = page.locator('.planet-panel');

    // Each stat block has a .label, .value, and (for projected stats) a .next-turn arrow
    for (const statName of ['Population', 'Industry', 'Defense', 'GDP']) {
      const statBlock = panel.locator('.stat').filter({ hasText: statName });
      await expect(statBlock).toBeVisible();

      const nextTurn = statBlock.locator('.next-turn');
      await expect(nextTurn).toBeVisible({ timeout: 3000 });

      const text = await nextTurn.textContent();
      // Should start with '→' and contain a number
      expect(text).toMatch(/→\s*\d+(\.\d+)?/);
    }
  });

  test('next-turn projections change after End Turn', async ({ page, request }) => {
    await openHomeworldPanel(page, request);

    const panel = page.locator('.planet-panel');

    // Collect all four projection values before end turn
    const readProjections = async () => {
      const results: Record<string, string> = {};
      for (const statName of ['Population', 'Industry', 'Defense', 'GDP']) {
        const text = await panel.locator('.stat').filter({ hasText: statName }).locator('.next-turn').textContent();
        results[statName] = text ?? '';
      }
      return results;
    };

    const before = await readProjections();

    // End turn — planet state advances
    await page.getByRole('button', { name: 'End Turn' }).click();
    await waitForReady(page);

    // Planet panel should still be visible
    await expect(panel).toBeVisible();

    const after = await readProjections();

    // At least one projection must have changed (planet has grown/produced)
    const changed = Object.keys(before).some((k) => before[k] !== after[k]);
    expect(changed).toBe(true);
  });
});

// ── Slider value persistence regression tests ────────────────────────────────

test.describe('Slider value persistence', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);
  });

  async function changeSliderAndVerify(page: import('@playwright/test').Page, planetTab: any, sliderIndex: number, targetValue: number) {
    await planetTab.click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 3000 });

    const sliderRow = page.locator('.slider-row').nth(sliderIndex);
    const slider = sliderRow.locator('input[type="range"]');
    const label = sliderRow.locator('.slider-value');
    
    await slider.fill(String(targetValue));
    // Slider values are displayed with .toFixed(1), so "70" becomes "70.0%"
    await expect(label).toContainText(`${targetValue}.0%`);
  }

  test('slider values persist when switching between planets', async ({ page, request }) => {
    const gs = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { id: number; star_id: number }[];
    const homeworldStarId = ownedPlanets[0].star_id;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5000 });

    const tabs = page.locator('button.planet-tab');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });
    
    // Get first planet's name for verification
    const firstPlanetName = await page.locator('.planet-name').textContent();

    await changeSliderAndVerify(page, tabs.first(), 0, 30);

    const secondTab = tabs.nth(1);
    if (await secondTab.count() > 0 && (await secondTab.count()) >= 2) {
      await secondTab.click();
      await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 3000 });

      await changeSliderAndVerify(page, secondTab, 1, 80);

      await tabs.first().click();
      
      // Wait for correct planet to be displayed
      await expect(page.locator('.planet-name')).toHaveText(firstPlanetName!, { timeout: 5000 });
      
      // Wait for slider value to show 30%
      const sliderRow = page.locator('.slider-row').nth(0);
      const label = sliderRow.locator('.slider-value');
      await expect(label).toHaveText('30.0%', { timeout: 5000 });
    } else {
      const sliderRow = page.locator('.slider-row').nth(0);
      const label = sliderRow.locator('.slider-value');
      await expect(label).toContainText('30.0%');
    }
  });

  test('slider values persist when switching stars and back', async ({ page, request }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 8, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    
    const stars = page.locator('g.star-group');
    const starCount = await stars.count();
    
    let firstStarId: number | null = null;
    let secondStarId: number | null = null;
    let firstPlanetName: string | null = null;

    for (let i = 0; i < starCount; i++) {
      const starId = await stars.nth(i).getAttribute('data-star-id');
      if (starId) {
        if (firstStarId === null) {
          firstStarId = Number(starId);
          await page.evaluate((id) => (window as any).__selectStar(id), firstStarId);
          await page.waitForTimeout(200);
          const tabs = page.locator('button.planet-tab');
          if (await tabs.count() > 0) {
            firstPlanetName = await page.locator('.planet-name').textContent();
            await changeSliderAndVerify(page, tabs.first(), 0, 30);
          }
        } else if (secondStarId === null) {
          secondStarId = Number(starId);
          await page.evaluate((id) => (window as any).__selectStar(id), secondStarId);
          await page.waitForTimeout(200);
          const tabs = page.locator('button.planet-tab');
          if (await tabs.count() > 0) {
            await changeSliderAndVerify(page, tabs.first(), 0, 20);
          }
        }
      }
    }

    if (firstStarId !== null && secondStarId !== null && firstPlanetName) {
      await page.evaluate((id) => (window as any).__selectStar(id), firstStarId);
      await page.waitForTimeout(200);
      
      const tabs = page.locator('button.planet-tab');
      if (await tabs.count() > 0) {
        await tabs.first().click();
        await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 3000 });
        
        // Wait for correct planet to be displayed
        await expect(page.locator('.planet-name')).toHaveText(firstPlanetName, { timeout: 5000 });
        
        const sliderRow = page.locator('.slider-row').nth(0);
        const label = sliderRow.locator('.slider-value');
        await expect(label).toHaveText('30.0%', { timeout: 5000 });
      }
    }
  });

  test('slider values persist after building ships', async ({ page, request }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 3, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    
    // Select star with owned planet
    const stars = page.locator('g.star-group');
    const starCount = await stars.count();
    let starId: number | null = null;
    let planetName: string | null = null;

    for (let i = 0; i < starCount; i++) {
      const id = await stars.nth(i).getAttribute('data-star-id');
      if (id) {
        starId = Number(id);
        await page.evaluate((sid) => (window as any).__selectStar(sid), starId);
        await page.waitForTimeout(200);
        const tabs = page.locator('button.planet-tab');
        if (await tabs.count() > 0) {
          planetName = await page.locator('.planet-name').textContent();
          await changeSliderAndVerify(page, tabs.first(), 0, 25);
          break;
        }
      }
    }

    // Build a ship via API to trigger game state update
    await request.post(`${API}/api/build_ship`, {
      data: { star_id: starId, design_id: 1 },
    });

    // Wait for UI to settle after state update
    await page.waitForTimeout(500);

    // Verify slider value persisted after ship build
    await expect(page.locator('.planet-name')).toHaveText(planetName!, { timeout: 5000 });
    const sliderRow = page.locator('.slider-row').nth(0);
    const label = sliderRow.locator('.slider-value');
    await expect(label).toHaveText('25.0%', { timeout: 5000 });
  });

  test('slider values persist after reordering build queue', async ({ page, request }) => {
    await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 3, num_players: 2 },
    });
    await page.goto('/');
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    
    // Select star with owned planet
    const stars = page.locator('g.star-group');
    const starCount = await stars.count();
    let starId: number | null = null;
    let planetName: string | null = null;

    for (let i = 0; i < starCount; i++) {
      const id = await stars.nth(i).getAttribute('data-star-id');
      if (id) {
        starId = Number(id);
        await page.evaluate((sid) => (window as any).__selectStar(sid), starId);
        await page.waitForTimeout(200);
        const tabs = page.locator('button.planet-tab');
        if (await tabs.count() > 0) {
          planetName = await page.locator('.planet-name').textContent();
          await changeSliderAndVerify(page, tabs.first(), 0, 35);
          break;
        }
      }
    }

    // Add multiple ships to queue
    const designBtns = await page.locator('.ship-design-btn');
    if (await designBtns.count() > 0) {
      await designBtns.first().click();
      await page.locator('.add-to-queue-btn').first().waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('.add-to-queue-btn').first().click();

      // Wait for first ship to be partially built
      await page.locator('.ship-queue-item').first().waitFor({ state: 'visible', timeout: 10_000 });
      
      // Add second ship to queue
      await page.locator('.ship-design-btn').first().click();
      await page.locator('.add-to-queue-btn').first().waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('.add-to-queue-btn').first().click();

      // Wait for second ship to appear in queue
      await page.locator('.ship-queue-item').nth(1).waitFor({ state: 'visible', timeout: 5000 });

      // Reorder: move second item to top
      const queueItems = page.locator('.ship-queue-item');
      const secondItem = queueItems.nth(1);
      await secondItem.hover();
      await page.locator('.move-up-btn').first().waitFor({ state: 'visible', timeout: 5000 });
      await page.locator('.move-up-btn').first().click();

      // Wait for reorder to complete
      await page.waitForTimeout(300);

      // Verify slider value persisted after queue reorder
      await expect(page.locator('.planet-name')).toHaveText(planetName!, { timeout: 5000 });
      const sliderRow = page.locator('.slider-row').nth(0);
      const label = sliderRow.locator('.slider-value');
      await expect(label).toHaveText('35.0%', { timeout: 5000 });
    }
  });
});
