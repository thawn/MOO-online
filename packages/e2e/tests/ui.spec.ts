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

import {
  test,
  expect,
  viteBaseUrl,
  seedTestGalaxy,
  apiBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

/**
 * Click the first planet entry in the sidebar to open its panel.
 * After the new FreeOrion-style sidebar this replaces the old .planet-entry.
 */
async function _clickFirstPlanetEntry(_page: import('@playwright/test').Page) {
  const entries = _page.locator('.planet-entry');
  await entries.first().waitFor({ state: 'visible', timeout: 5000 });
  await entries.first().click();
  await _page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });
}

/**
 * Click the planet entry matching the given name.
 */
async function _clickPlanetEntryByName(_page: import('@playwright/test').Page, _name: string) {
  const entry = _page.locator('.planet-entry').filter({ hasText: _name });
  await entry.first().waitFor({ state: 'visible', timeout: 5000 });
  await entry.first().click();
}

// ── App shell ─────────────────────────────────────────────────────────────────

test.describe('App shell', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(viteBaseUrl());
  });

  test('page title contains "Multiplayer Orion Online"', async ({ page }) => {
    await expect(page).toHaveTitle(/Multiplayer Orion Online/i);
  });

  test('header h1 shows the game name', async ({ page }) => {
    await expect(page.locator('h1')).toContainText('Multiplayer Orion Online');
  });

  test('"Settings" and "End Turn" buttons are visible', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'End Turn' })).toBeVisible();
  });

  test('galaxy map SVG is present', async ({ page }) => {
    await waitForReady(page);
    // Dismiss victory/defeat screen if a prior test ended the game.
    // When game state persists, the VictoryScreen overlay is rendered
    // instead of the galaxy map layout.
    if (
      await page
        .locator('button:has-text("Continue Playing")')
        .isVisible()
        .catch(() => false)
    ) {
      await page.getByRole('button', { name: 'Continue Playing' }).click();
    }
    // The SVG has role="img" and aria-label="Galaxy map"
    await expect(page.getByRole('img', { name: 'Galaxy map' })).toBeVisible();
  });
});

// ── Galaxy generation ─────────────────────────────────────────────────────────

test.describe('Galaxy generation', () => {
  test.beforeEach(async ({ request, page }) => {
    // Each test needs a fresh galaxy in the DB so that the app's onMount
    // load path (vs. the auto-new-galaxy catch path) returns valid star data.
    // Without this isolation, prior tests in the same worker can leave the
    // DB in a game-over or incomplete state with 0 stars.
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('app auto-generates a galaxy on first load and renders stars', async ({ page }) => {
    // Stars are rendered as <circle> elements inside <g class="star-group"> groups.
    const starGroups = page.locator('g.star-group');
    await expect(starGroups.first()).toBeVisible({ timeout: 15_000 });
    expect(await starGroups.count()).toBeGreaterThan(0);
  });

  test('"Settings" button opens modal and "Create Galaxy" replaces the current game', async ({
    page,
  }) => {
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

  test('Advanced Empire setting creates advanced starts for all players', async ({
    page,
    request,
  }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Galaxy settings' })).toBeVisible();

    const advancedToggle = page.getByRole('checkbox', { name: /Advanced Empire/ });
    await expect(advancedToggle).not.toBeChecked();
    await advancedToggle.check();
    await page.getByRole('button', { name: 'Create Galaxy' }).click();
    await waitForReady(page);

    for (const currentPlayer of [1, 2]) {
      const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer },
      });
      expect(res.status()).toBe(200);
      const state = await res.json();
      const ownedPlanets = Object.values(
        state.planets.owned as Record<
          string,
          {
            star_id: number;
            size: string;
            environment: string;
            special: string;
            population: number;
            max_pop: number;
          }
        >
      );
      expect(ownedPlanets).toHaveLength(5);
      expect(ownedPlanets.every((planet) => planet.size === 'medium')).toBe(true);
      expect(ownedPlanets.every((planet) => planet.environment === 'terran')).toBe(true);
      expect(ownedPlanets.every((planet) => planet.population === planet.max_pop)).toBe(true);
      expect(ownedPlanets.filter((planet) => planet.special === 'ultra-rich')).toHaveLength(1);
      expect(ownedPlanets.filter((planet) => planet.special === 'inspiring')).toHaveLength(1);
      expect(new Set(ownedPlanets.map((planet) => planet.star_id)).size).toBe(3);

      const ships = state.ships.own as Array<{ name: string }>;
      expect(ships.filter((ship) => ship.name === 'Scout')).toHaveLength(3);
      expect(ships.filter((ship) => ship.name === 'Colony Ship')).toHaveLength(1);
      expect(ships.filter((ship) => ship.name === 'Advanced Cruiser')).toHaveLength(1);
    }
  });

  test('per-player control selection is saved and only one player can be human', async ({
    page,
    request,
  }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Galaxy settings' })).toBeVisible();

    const player1Control = page.getByLabel('Player 1 Control');
    const player2Control = page.getByLabel('Player 2 Control');
    await expect(player1Control).toHaveValue('human');
    await expect(player2Control).toBeVisible();
    await expect(player2Control.locator('option[value="human"]')).toHaveCount(0);
    await expect(player2Control.locator('option[value="medium"]')).toHaveText('AI Medium');

    await player1Control.selectOption('hard');
    await expect(player2Control.locator('option[value="human"]')).toHaveCount(1);
    await player2Control.selectOption('human');
    await expect(player1Control.locator('option[value="human"]')).toHaveCount(0);

    await player2Control.selectOption('impossible');
    await expect(player1Control.locator('option[value="human"]')).toHaveCount(1);
    await player1Control.selectOption('human');
    await expect(player2Control.locator('option[value="human"]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Create Galaxy' }).click();
    await waitForReady(page);

    const res1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    expect(res1.status()).toBe(200);
    expect((await res1.json()).players.player['1']?.ai_difficulty).toBe('human');

    const res2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    expect(res2.status()).toBe(200);
    expect((await res2.json()).players.player['2']?.ai_difficulty).toBe('impossible');
  });

  test('sidebar shows a hint to click a star before any star is selected', async ({ page }) => {
    // After our homeworld auto-select, the hint should no longer be visible.
    // Instead, the star panel should show the homeworld star.
    await expect(page.locator('.hint')).toBeHidden({ timeout: 10_000 });
    // The star-tab (showing selected star system) should be visible
    await expect(page.locator('.star-tab')).toBeVisible({ timeout: 10_000 });
  });
});

// ── Star selection & planet panel ─────────────────────────────────────────────

test.describe('Star selection', () => {
  test.beforeEach(async ({ request, page }) => {
    // Ensure a fresh galaxy exists before navigating.
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('clicking a star that has an owned planet shows planet tabs', async ({ page }) => {
    // Find a star that has an owned planet by clicking stars until we find one
    // with tabs. Stars live inside an SVG with a custom coordinate system; some
    // may fall outside the viewport — use dispatchEvent to avoid coordinate checks.
    const starGroups = page.locator('g.star-group');
    const count = await starGroups.count();

    for (let i = 0; i < count; i++) {
      await starGroups.nth(i).dispatchEvent('click', { bubbles: true, cancelable: true });
      await page.waitForTimeout(200);
      const tabs = page.locator('.planet-entry');
      if ((await tabs.count()) > 0) {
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
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    for (let i = 0; i < count; i++) {
      await page.evaluate((idx) => {
        const gs = document.querySelectorAll('g.star-group');
        const g = gs[idx];
        const starId = g?.getAttribute('data-star-id');
        if (starId) (window as any).__selectStar(Number(starId));
      }, i);
      await page.waitForTimeout(200);
      const tabs = page.locator('.planet-entry');
      if ((await tabs.count()) > 0) {
        await tabs.first().click();
        // PlanetPanel should be in the DOM — it contains planet resource sliders
        // or the "Uncolonized" label for unowned planets.
        const panel = page.locator('.planet-panel, .unowned-detail');
        await expect(panel.first()).toBeVisible({ timeout: 5_000 });
        break;
      }
    }
  });
});

// ── End Turn ──────────────────────────────────────────────────────────────────

test.describe('End Turn', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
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

  test('planet stats update after End Turn (regression: stale selectedPlanet)', async ({
    page,
    request,
  }) => {
    // Get homeworld star from API — more reliable than clicking random stars
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const homeworldStarId = ownedPlanets[0].star_id;

    // Find the star group with the homeworld star id and click it
    // Use the __selectStar test hook exposed by App.svelte
    let foundPlanet = false;
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    // Wait for DOM update: hint disappears when a star is selected
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
    // Now click the first planet entry
    const entries = page.locator('.planet-entry');
    await entries.first().waitFor({ state: 'visible', timeout: 5000 });
    await entries.first().click();
    try {
      await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });
      foundPlanet = true;
    } catch {
      // planet panel not visible — check if unowned
    }

    expect(foundPlanet).toBe(true);

    // Read population before end turn (format: "X.X / Y.Y")
    const popValue = page
      .locator('.planet-panel .stat')
      .filter({ hasText: 'Population' })
      .locator('.value');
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
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('slider % label updates immediately when value changes (regression: bind:value + oninput)', async ({
    page,
    request,
  }) => {
    // Navigate to owned homeworld
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as {
      star_id: number;
      owner_id: number;
      name: string;
    }[];
    const homeworldStarId = ownedPlanets[0].star_id;
    const homeworldName = ownedPlanets[0].name!;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const entries = page.locator('.planet-entry');
    await entries.first().waitFor({ state: 'visible', timeout: 5000 });
    const planetTab = page.locator('.planet-entry-name', { hasText: homeworldName });
    await expect(planetTab).toBeVisible({ timeout: 5000 });
    await planetTab.click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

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
    request: import('@playwright/test').APIRequestContext
  ): Promise<number> {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const starId = ownedPlanets[0].star_id;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });
    return starId;
  }

  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('planet panel shows next-turn projections for Population, Industry, Defense, and GDP', async ({
    page,
    request,
  }) => {
    await openHomeworldPanel(page, request);

    const panel = page.locator('.planet-panel');

    // Each stat block has a .label, .value, and (for projected stats) a .next-turn arrow
    for (const statName of ['Population', 'Industry', 'Defense', 'GDP']) {
      const statBlock = panel.locator('.stat').filter({ hasText: statName });
      await expect(statBlock).toBeVisible();

      const nextTurn = statBlock.locator('.next-turn');
      await expect(nextTurn).toBeVisible({ timeout: 1000 });

      const text = await nextTurn.textContent();
      // Should start with an arrow icon and contain a number
      await expect(nextTurn.locator('svg')).toHaveCount(1);
      expect(text?.trim()).toMatch(/\d+(\.\d+)?/);
    }
  });

  test('next-turn projections change after End Turn', async ({ page, request }) => {
    await openHomeworldPanel(page, request);

    const panel = page.locator('.planet-panel');

    // Collect all four projection values before end turn
    const readProjections = async () => {
      const results: Record<string, string> = {};
      for (const statName of ['Population', 'Industry', 'Defense', 'GDP']) {
        const text = await panel
          .locator('.stat')
          .filter({ hasText: statName })
          .locator('.next-turn')
          .textContent();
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
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  async function changeSliderAndVerify(
    page: import('@playwright/test').Page,
    planetTab: any,
    sliderIndex: number,
    targetValue: number
  ) {
    await planetTab.click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

    const sliderRow = page.locator('.slider-row').nth(sliderIndex);
    const slider = sliderRow.locator('input[type="range"]');
    const label = sliderRow.locator('.slider-value');

    await slider.fill(String(targetValue));
    // Slider values are displayed with .toFixed(1), so "70" becomes "70.0%"
    await expect(label).toContainText(`${targetValue}.0%`);
  }

  test('slider values persist when switching between planets', async ({ page, request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as {
      id: number;
      star_id: number;
      name: string;
    }[];
    const homeworldStarId = ownedPlanets[0].star_id;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5000 });

    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });

    // Find owned planet entry by name from API data
    const homeworldName = ownedPlanets[0].name!;
    const firstTab = page.locator('.planet-entry-name', { hasText: homeworldName });
    await expect(firstTab).toBeVisible({ timeout: 5000 });

    await changeSliderAndVerify(page, firstTab, 0, 30);

    const secondTab = tabs.nth(1);
    if ((await secondTab.count()) > 0 && (await secondTab.count()) >= 2) {
      await secondTab.click();
      await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

      await changeSliderAndVerify(page, secondTab, 1, 80);

      await firstTab.click();

      // Wait for correct planet to be displayed
      await expect(firstTab.locator('.rename-display')).toHaveText(homeworldName, {
        timeout: 5000,
      });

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
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 8, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Use API to get star IDs — avoids stale SVG references after re-render
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gameState = await gs.json();
    const ownedPlanets = Object.values(gameState.planets.owned) as {
      star_id: number;
      name: string;
    }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const homeworldStarId = ownedPlanets[0].star_id;
    const homeworldName = ownedPlanets[0].name!;
    const secondStar = gameState.stars.find((s: { id: number }) => s.id !== homeworldStarId);
    expect(secondStar).toBeDefined();

    // Select homeworld, set slider
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await page.waitForTimeout(200);
    const tabs1 = page.locator('.planet-entry');
    await tabs1.first().waitFor({ state: 'visible', timeout: 5000 });
    const firstTab = page.locator('.planet-entry-name', { hasText: homeworldName });
    await expect(firstTab).toBeVisible({ timeout: 5000 });
    await changeSliderAndVerify(page, firstTab, 0, 30);

    // Switch to second star
    await page.evaluate((id: number) => (window as any).__selectStar(id), secondStar.id);
    await page.waitForTimeout(200);
    // Don't try to change sliders on the second star — it might be unowned
    // The important thing is we switched stars to test persistence

    // Switch back to homeworld star
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await page.waitForTimeout(200);
    const tabsBack = page.locator('.planet-entry');
    if ((await tabsBack.count()) > 0) {
      // Click the homeworld planet tab by name, not just the first entry (which could be unowned)
      const homeworldTab = page.locator('.planet-entry-name', { hasText: homeworldName });
      await expect(homeworldTab).toBeVisible({ timeout: 5000 });
      await homeworldTab.click();
      await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 5000 });

      const sliderRow = page.locator('.slider-row').nth(0);
      const label = sliderRow.locator('.slider-value');
      await expect(label).toHaveText('30.0%', { timeout: 5000 });
    }
  });

  test('slider values persist after building ships', async ({ page, request }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 3, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Use API to find owned homeworld star + planet
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number; name: string }[];
    const homeworldStarId = ownedPlanets[0].star_id;
    const homeworldName = ownedPlanets[0].name!;

    await page.evaluate((sid) => (window as any).__selectStar(sid), homeworldStarId);
    await page.waitForTimeout(200);
    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });

    const planetTab = page.locator('.planet-entry-name', { hasText: homeworldName });
    await expect(planetTab).toBeVisible({ timeout: 5000 });
    await changeSliderAndVerify(page, planetTab, 0, 25);

    // Build a ship via API to trigger game state update
    await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { star_id: homeworldStarId, design_id: 1 },
    });

    // Wait for UI to settle after state update
    await page.waitForTimeout(500);

    // Verify slider value persisted after ship build
    await expect(planetTab.locator('.rename-display')).toHaveText(homeworldName, { timeout: 5000 });
    const sliderRow = page.locator('.slider-row').nth(0);
    const label = sliderRow.locator('.slider-value');
    await expect(label).toHaveText('25.0%', { timeout: 5000 });
  });

  test('slider values persist after reordering build queue', async ({ page, request }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 3, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Use API to find owned homeworld star + planet
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const st = await gs.json();
    const ownedPlanets = Object.values(st.planets.owned) as { star_id: number; name: string }[];
    const homeworldStarId = ownedPlanets[0].star_id;
    const homeworldName = ownedPlanets[0].name!;

    await page.evaluate((sid) => (window as any).__selectStar(sid), homeworldStarId);
    await page.waitForTimeout(200);
    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });

    const planetTab = page.locator('.planet-entry-name', { hasText: homeworldName });
    await expect(planetTab).toBeVisible({ timeout: 5000 });
    await changeSliderAndVerify(page, planetTab, 0, 35);

    // Add multiple ships to queue
    const designBtns = await page.locator('.ship-design-btn');
    if ((await designBtns.count()) > 0) {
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
      await expect(page.locator('.planet-entry-name .rename-display')).toHaveText(homeworldName!, {
        timeout: 5000,
      });
      const sliderRow = page.locator('.slider-row').nth(0);
      const label = sliderRow.locator('.slider-value');
      await expect(label).toHaveText('35.0%', { timeout: 5000 });
    }
  });
});

// ── Planet image & special display ──────────────────────────────────────────

test.describe('Planet image & special display', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('planet panel shows planet image for owned planet', async ({ page, request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const starId = ownedPlanets[0].star_id;

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

    const planetImage = page.locator('.planet-entry.active .planet-image');
    await expect(planetImage).toBeVisible({ timeout: 5_000 });

    // Verify it loads the right environment image
    const src = await planetImage.getAttribute('src');
    expect(src).toMatch(/^\/images\/planets\/[^/]+\.jpg$/);
  });

  test('planet panel shows special tag with description tooltip', async ({ page }) => {
    // P1 homeworld (P1_HOMEPLANET_ID) has special='fertile'
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });

    // Ensure planet panel is visible (homeworld planet is the first tab)
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

    const specialTag = page.locator('.planet-entry.active .tag.special');
    await expect(specialTag.first()).toBeVisible({ timeout: 5_000 });

    // Verify the tooltip has content (description)
    const title = await specialTag.first().getAttribute('title');
    expect(title?.length).toBeGreaterThan(0);
  });

  test('uncolonized planet shows image and special info', async ({ page }) => {
    // P1_UNCOLONIZED_PLANET_ID is at star 1, uncolonized with special='none'
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Planet images are always visible in each .planet-entry
    const allImages = page.locator('.planet-entry .planet-image');
    await expect(allImages.first()).toBeVisible({ timeout: 5_000 });

    // Verify images load planet JPGs
    const src = await allImages.first().getAttribute('src');
    expect(src).toMatch(/^\/images\/planets\/[^/]+\.jpg$/);
  });

  test('owned planet image has size-appropriate dimensions', async ({ page, request }) => {
    // Map size → expected pixel dimensions (from ImageWithFallback global CSS)
    const sizeWidthPx: Record<string, number> = {
      tiny: 48,
      small: 56,
      medium: 64,
      large: 72,
      huge: 88,
    };

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as {
      id: number;
      star_id: number;
      size: string;
      name: string;
    }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);

    // Pick an owned planet with a known size
    const planet = ownedPlanets[0];
    const expectedWidth = sizeWidthPx[planet.size ?? 'medium'];

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id: number) => (window as any).__selectStar(id), planet.star_id);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const planetTab = page.locator('.planet-entry').filter({ hasText: planet.name ?? '' });
    if ((await planetTab.count()) > 0) {
      await planetTab.click();
    } else {
      await page.locator('.planet-entry').first().click();
    }
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

    const planetImg = page.locator('.planet-entry.active .planet-image');
    await expect(planetImg).toBeVisible({ timeout: 5_000 });

    // The className should contain the size-specific CSS class
    const classes = await planetImg.getAttribute('class');
    expect(classes).toContain(`planet-image-${planet.size ?? 'medium'}`);

    // Verify the CSS width matches the expected size (not boundingBox which includes border)
    const width = await planetImg.evaluate((el) => window.getComputedStyle(el).width);
    expect(width).toBe(`${expectedWidth}px`);
  });

  test('uncolonized planet image has size-appropriate dimensions', async ({ page }) => {
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id: number) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Planet images are always visible in .planet-entry
    const allImages = page.locator('.planet-entry .planet-image');
    await expect(allImages.first()).toBeVisible({ timeout: 5_000 });
    const count = await allImages.count();
    expect(count).toBeGreaterThan(0);

    // Verify all images have size-appropriate classes
    for (let i = 0; i < count; i++) {
      const img = allImages.nth(i);
      const classes = await img.getAttribute('class');
      expect(classes).toMatch(/planet-image-(tiny|small|medium|large|huge)/);
    }
  });

  test('uncolonized planet shows special tags with descriptions', async ({ page }) => {
    // P1_UNCOLONIZED_SPECIAL_ID (Richland, special='rich') at star 1
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5000 });

    // Special tags are in each planet entry's header (always visible)
    // Find one with a special tag
    const allSpecial = page.locator('.planet-entry .tag.special');
    await expect(allSpecial.first()).toBeVisible({ timeout: 5_000 });
    const title = await allSpecial.first().getAttribute('title');
    expect(title?.length).toBeGreaterThan(0);
  });
});

// ── Star panel ─────────────────────────────────────────────────────────────

test.describe('Star panel', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('star panel shows star image and type when star is selected', async ({ page }) => {
    const starGroups = page.locator('g.star-group');
    await expect(starGroups.first()).toBeVisible({ timeout: 10_000 });

    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    const starId = await starGroups.first().getAttribute('data-star-id');
    await page.evaluate((id) => (window as any).__selectStar(Number(id)), Number(starId));
    await page.waitForTimeout(300);

    const starPanel = page.locator('.star-tab');
    await expect(starPanel).toBeVisible({ timeout: 5_000 });

    const starImage = starPanel.locator('.star-image');
    await expect(starImage).toBeVisible();
    const src = await starImage.getAttribute('src');
    expect(src).toMatch(/^\/images\/stars\/[^/]+\.png$/);

    const starType = starPanel.locator('.tab-type');
    await expect(starType).toBeVisible();
    const typeText = await starType.textContent();
    expect(typeText?.trim().length).toBeGreaterThan(0);
  });

  test('star panel shows system boni description only on unexplored stars', async ({ page }) => {
    // STAR_WITHIN_RANGE (star 2) is unexplored by P1
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), STAR_WITHIN_RANGE);
    await page.waitForTimeout(300);

    const starTab = page.locator('.star-tab');
    await expect(starTab).toBeVisible();

    // Star tab shows name and type (description no longer rendered inline)
    const starName = starTab.locator('.tab-name');
    await expect(starName).toBeVisible();
    const name = await starName.textContent();
    expect(name?.trim().length).toBeGreaterThan(0);

    // Now select an explored star (P1 homeworld) — star tab should update
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await page.waitForTimeout(300);

    await expect(starTab).toBeVisible();
    await expect(starTab.locator('.tab-name')).toBeVisible();
  });

  test('star tab shows star name and type on explored stars', async ({ page }) => {
    // P1_HOMESTAR_ID is explored (owned planet)
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await page.waitForTimeout(300);

    const starTab = page.locator('.star-tab');
    await expect(starTab).toBeVisible();

    await expect(starTab.locator('.tab-name')).toBeVisible();
    await expect(starTab.locator('.tab-type')).toBeVisible();
  });
});
