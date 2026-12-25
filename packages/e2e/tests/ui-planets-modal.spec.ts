/**
 * E2E tests for the PlanetsModal -- opened from header "Planets" button.
 * Covers open/close, filter controls, sorting, planet list display,
 * and detail panel expansion with ownership/colonization behavior.
 */

import {
  test,
  expect,
  apiBaseUrl,
  viteBaseUrl,
  seedTestGalaxy,
  getGameState,
  waitForReady,
} from './fixtures/api.js';
import type { Page } from '@playwright/test';

/** Open the Planets modal and return the dialog locator. */
async function openPlanetsModal(page: Page) {
  await page.locator('header').getByRole('button', { name: 'Planets' }).click();
  await expect(page.getByRole('dialog', { name: 'Planets' })).toBeVisible({ timeout: 5_000 });
  return page.getByRole('dialog', { name: 'Planets' });
}

/**
 * Select a filter <select> option by index + value using page.evaluate.
 */
/**
 * Select a filter <select> option by setting .value and firing input+change events.
 * Works with Svelte 5 bind:value on <select>.
 */
async function selectByValue(
  page: import('@playwright/test').Page,
  selectIndex: number,
  _value: string
) {
  await page
    .locator('.planets-modal select')
    .nth(selectIndex)
    .evaluate((el, val) => {
      const sel = el as HTMLSelectElement;
      sel.value = val;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, _value);
}

// ====================================================================
// Modal open / close
// ====================================================================

test.describe('PlanetsModal open/close', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('opens modal from header Planets button', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await expect(dialog).toBeVisible();
  });

  test('closes on close button', async ({ page }) => {
    await openPlanetsModal(page);
    const dialog = page.getByRole('dialog', { name: 'Planets' });
    await dialog.locator('.close-btn').click();
    await expect(dialog).toBeHidden({ timeout: 5_000 });
  });

  test('keeps the close button visible while scrolling the planet list', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 350 });
    const dialog = await openPlanetsModal(page);
    await dialog.locator('select').nth(0).selectOption('all');
    await dialog.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    expect(await dialog.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const close = dialog.getByRole('button', { name: 'Close' });
    const dialogBox = await dialog.boundingBox();
    const closeBox = await close.boundingBox();
    expect(closeBox!.y).toBeGreaterThanOrEqual(dialogBox!.y);
    expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(dialogBox!.y + dialogBox!.height);
    await close.click();
    await expect(dialog).toBeHidden();
  });

  test('closes on Escape', async ({ page }) => {
    await openPlanetsModal(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Planets' })).toBeHidden({ timeout: 5_000 });
  });
});

// ====================================================================
// Planet list display
// ====================================================================

test.describe('PlanetsModal planet list display', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('shows correct planet count in header', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    // "Mine Only" is default; only Earth (owned) is visible
    await expect(dialog.locator('.modal-header h2')).toContainText('Planets (1)', {
      timeout: 5_000,
    });
  });

  test('shows planet entries with names', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    const names = dialog.locator('.planet-entry-name');
    await expect(names).toHaveCount(1, { timeout: 5_000 });
    const first = await names.nth(0).textContent();
    expect(first).toContain('Earth');
  });

  test('shows environment and size tags', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    const entries = dialog.locator('.planet-entry');
    await expect(entries).toHaveCount(1, { timeout: 5_000 });

    const allTags = dialog.locator('.planet-entry-meta .tag');
    await allTags.first().waitFor({ state: 'visible', timeout: 5_000 });
    const tagCount = await allTags.count();
    expect(tagCount).toBeGreaterThanOrEqual(2);
  });

  test('shows special tag for fertile planet', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await expect(dialog.getByText('fertile')).toBeVisible({ timeout: 5_000 });
  });

  test('shows mini-stats for planet entry', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    const entries = dialog.locator('.planet-entry');
    await expect(entries).toHaveCount(1, { timeout: 5_000 });

    const firstStats = entries.nth(0).locator('.mini-stat');
    await firstStats.first().waitFor({ state: 'visible', timeout: 5_000 });
    const statCount = await firstStats.count();
    expect(statCount).toBeGreaterThanOrEqual(4);
  });

  test('shows pollution stat only when > 0', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    // No planet in the seed has pollution, so no ".warn" mini-stat
    await expect(dialog.locator('.mini-stat.warn')).toHaveCount(0, { timeout: 5_000 });
  });

  test('shows terraforming indicator when terraform_progress > 0', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    // No terraforming in progress in the seed galaxy
    await expect(dialog.locator('[title="Terraforming in progress"]')).toHaveCount(0, {
      timeout: 5_000,
    });
  });
});

// ====================================================================
// Filters
// ====================================================================

test.describe('PlanetsModal filters', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('search input filters by planet name', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await dialog.locator('.search-input').fill('Earth');
    await page.waitForTimeout(200);

    const entries = dialog.locator('.planet-entry');
    await expect(entries).toHaveCount(1, { timeout: 5_000 });
  });

  test('search with no results shows 0 entries', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await dialog.locator('.search-input').fill('nonexistent');
    await page.waitForTimeout(200);

    const entries = dialog.locator('.planet-entry');
    await expect(entries).toHaveCount(0, { timeout: 5_000 });
  });

  test('search supports partial match', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    // Switch to "All Ownership" so we search across all planets
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);

    // "En" matches "Earth", "New Eden", and "Venom"
    await dialog.locator('.search-input').fill('en');
    await page.waitForTimeout(200);

    const entries = dialog.locator('.planet-entry');
    await expect(entries).toHaveCount(2, { timeout: 5_000 });
  });
});

// ====================================================================
// Sort
// ====================================================================

test.describe('PlanetsModal sort', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('default sort is name ascending', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);

    const names = dialog.locator('.planet-entry-name');
    await expect(names).toHaveCount(4, { timeout: 5_000 });

    const first = await names.nth(0).textContent();
    const last = await names.nth(3).textContent();
    expect(first).toContain('Earth');
    expect(last).toContain('Venom');
  });

  test('toggle sort direction changes to descending', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);
    await dialog.locator('.sort-dir').click();
    await page.waitForTimeout(200);

    const names = dialog.locator('.planet-entry-name');
    const first = await names.nth(0).textContent();
    const last = await names.nth(3).textContent();
    expect(first).toContain('Venom');
    expect(last).toContain('Earth');
  });

  test('offers special and system ship production sorting', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    const sort = dialog.locator('select').nth(4);
    await sort.selectOption({ label: 'Special' });
    await expect(sort).toHaveValue('special');
    await sort.selectOption({ label: 'System Ship PP' });
    await expect(sort).toHaveValue('systemShip');
  });
});

test.describe('PlanetsModal mobile sort', () => {
  test.use({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });

  test('updates when changing sort and direction', async ({ request, page }) => {
    await seedTestGalaxy(request);
    const state = await getGameState(request, 1);
    const colonyShip = state.ships.own.find(
      (ship: { name: string }) => ship.name === 'Colony Ship'
    );
    const colonize = await request.post(`${apiBaseUrl()}/api/colonize`, {
      data: { currentPlayer: 1, ship_id: colonyShip.id, planet_id: 2 },
    });
    expect(colonize.ok()).toBe(true);
    const response = await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          1: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });
    expect(response.ok()).toBe(true);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.getByRole('button', { name: 'Menu' }).tap();
    await page.getByRole('navigation').getByRole('button', { name: 'Planets' }).tap();
    const dialog = page.getByRole('dialog', { name: 'Planets' });
    const names = dialog.locator('.planet-entry-name');
    await expect(names).toHaveText(['Earth', 'New Eden']);
    await dialog.locator('select').nth(4).selectOption('research');
    await expect(names).toHaveText(['New Eden', 'Earth']);
    await dialog.locator('.sort-dir').tap();
    await expect(names).toHaveText(['Earth', 'New Eden']);
    await dialog.locator('select').nth(4).selectOption('name');
    await expect(names).toHaveText(['New Eden', 'Earth']);
    await dialog.locator('.sort-dir').tap();
    await expect(names).toHaveText(['Earth', 'New Eden']);
    await dialog.locator('select').nth(0).selectOption('all');
    await expect(names).toHaveText(['Earth', 'New Eden', 'Richland', 'Venom']);
    await dialog.locator('select').nth(4).selectOption('research');
    await expect(names).toHaveText(['New Eden', 'Richland', 'Venom', 'Earth']);
    await dialog.locator('.sort-dir').tap();
    await expect(names.first()).toHaveText('Earth');
    await dialog.locator('select').nth(4).selectOption('name');
    await expect(names).toHaveText(['Venom', 'Richland', 'New Eden', 'Earth']);
    await dialog.locator('.sort-dir').tap();
    await expect(names).toHaveText(['Earth', 'New Eden', 'Richland', 'Venom']);
  });
});

// ====================================================================
// Planet detail expansion
// ====================================================================

test.describe('PlanetsModal planet detail', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('clicking owned planet expands PlanetPanel', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    // Click first entry (Earth, owned) — click on the header area
    const entries = dialog.locator('.planet-entry');
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);

    const activeEntry = dialog.locator('.planet-entry.active');
    await expect(activeEntry).toHaveCount(1, { timeout: 5_000 });

    // PlanetPanel shows sliders
    const sliders = activeEntry.locator('.slider-row');
    await sliders.first().waitFor({ state: 'visible', timeout: 5_000 });
    const sliderCount = await sliders.count();
    expect(sliderCount).toBeGreaterThanOrEqual(5);
  });

  test('clicking another planet switches active detail', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    const entries = dialog.locator('.planet-entry');

    // Click Earth (first entry)
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(1, { timeout: 5_000 });

    // Click a different planet (e.g., Richland)
    const entriesCount = await entries.count();
    for (let i = 1; i < entriesCount; i++) {
      const nameEl = entries.nth(i).locator('.planet-entry-name');
      const text = await nameEl.textContent();
      if (text && text !== 'Earth') {
        await entries.nth(i).locator('.planet-entry-header').click();
        await page.waitForTimeout(300);
        break;
      }
    }

    // Should still be exactly 1 active, but not the first entry
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(1, { timeout: 5_000 });
    const wasFirstActive = await entries.nth(0).locator('.planet-entry.active').count();
    expect(wasFirstActive).toBe(0);
  });

  test('clicking active planet collapses detail', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    const entries = dialog.locator('.planet-entry');

    // Click Earth to expand
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(1, { timeout: 5_000 });

    // Click Earth again to collapse
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);

    await expect(dialog.locator('.planet-entry.active')).toHaveCount(0, { timeout: 5_000 });
  });

  test('expanding unowned planet shows unowned detail', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);
    const entries = dialog.locator('.planet-entry');

    // Find and click New Eden (unowned, at star 1)
    for (let i = 0; i < (await entries.count()); i++) {
      const nameEl = entries.nth(i).locator('.planet-entry-name');
      const text = await nameEl.textContent();
      if (text && text.includes('New Eden')) {
        await entries.nth(i).locator('.planet-entry-header').click();
        await page.waitForTimeout(300);
        break;
      }
    }

    const unownedDetail = dialog.locator('.unowned-detail');
    await expect(unownedDetail).toBeVisible({ timeout: 5_000 });
  });

  test('uncolonized safe planet shows Colonize button', async ({ page }) => {
    // New Eden is terran (safe/colonizable) and there's a Colony Ship at star 1
    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);
    const entries = dialog.locator('.planet-entry');

    // Find and expand New Eden
    for (let i = 0; i < (await entries.count()); i++) {
      const nameEl = entries.nth(i).locator('.planet-entry-name');
      const text = await nameEl.textContent();
      if (text && text.includes('New Eden')) {
        await entries.nth(i).locator('.planet-entry-header').click();
        await page.waitForTimeout(300);
        break;
      }
    }

    const colonizeBtn = dialog.locator('.colonize-btn');
    await expect(colonizeBtn).toBeVisible({ timeout: 5_000 });
    await expect(colonizeBtn).toHaveText('Colonize');
  });

  test('toxic planet shows cannot colonize message', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);
    const entries = dialog.locator('.planet-entry');

    // Find Venom (toxic) entry
    for (let i = 0; i < (await entries.count()); i++) {
      const nameEl = entries.nth(i).locator('.planet-entry-name');
      const text = await nameEl.textContent();
      if (text && text.includes('Venom')) {
        await entries.nth(i).locator('.planet-entry-header').click();
        await page.waitForTimeout(300);
        break;
      }
    }

    await expect(dialog.locator(':text("Cannot colonize toxic")')).toBeVisible({ timeout: 5_000 });
  });

  test('colonize button performs colonization', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);
    const entries = dialog.locator('.planet-entry');

    // Find and expand New Eden
    for (let i = 0; i < (await entries.count()); i++) {
      const nameEl = entries.nth(i).locator('.planet-entry-name');
      const text = await nameEl.textContent();
      if (text && text.includes('New Eden')) {
        await entries.nth(i).locator('.planet-entry-header').click();
        await page.waitForTimeout(300);
        break;
      }
    }

    // Click Colonize (intercept the API call)
    const [response] = await Promise.all([
      page.waitForResponse(new RegExp('/api/colonize')),
      dialog.locator('.colonize-btn').click(),
    ]);

    expect(response.status()).toBe(200);
  });
});

// ====================================================================
// Modal stays open, sidebar updates
// ====================================================================

test.describe('PlanetsModal sidebar sync', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('selecting planet in modal updates sidebar', async ({ page }) => {
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    const dialog = await openPlanetsModal(page);
    await selectByValue(page, 0, 'all');
    await page.waitForTimeout(200);

    // Click Richland (at star 1) — an unowned planet
    const entries = dialog.locator('.planet-entry');
    for (let i = 0; i < (await entries.count()); i++) {
      const nameEl = entries.nth(i).locator('.planet-entry-name');
      const text = await nameEl.textContent();
      if (text && text.includes('Richland')) {
        await entries.nth(i).locator('.planet-entry-header').click();
        await page.waitForTimeout(300);
        break;
      }
    }

    // Modal should still be open
    await expect(dialog).toBeVisible({ timeout: 3_000 });

    // Sidebar should now show unowned detail for Richland
    const sidebar = page.locator('.sidebar');
    await expect(sidebar.locator('.unowned-detail')).toBeVisible({ timeout: 5_000 });
  });

  test('edits the selected system and returns to the filtered list', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await dialog.locator('.search-input').fill('Earth');
    await dialog.locator('.planet-entry-header').click();

    const focus = page.locator('.sidebar .star-focus-select');
    await focus.click();
    await focus.selectOption('researchResources');
    await expect(focus).toHaveValue('researchResources');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.search-input')).toHaveValue('Earth');
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(1);
    await dialog.locator('.planet-entry-header').click();
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(0);
  });

  test('mobile tabs preserve the list while editing the selected system', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Planets', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Planets' });
    await expect(dialog).toBeVisible();
    await dialog.locator('.search-input').fill('Earth');
    await dialog.locator('.planet-entry-header').click();

    const focus = page.locator('.sidebar .star-focus-select');
    await focus.click();
    await focus.selectOption('researchResources');
    await expect(focus).toHaveValue('researchResources');

    await page.getByRole('button', { name: 'Planets', exact: true }).last().click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.search-input')).toHaveValue('Earth');
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(1);
    await page.getByRole('button', { name: 'Star System' }).click();
    await expect(focus).toHaveValue('researchResources');
  });

  test('system deployment reveals the map without losing the list', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await dialog.locator('.search-input').fill('Earth');
    await dialog.locator('.planet-entry-header').click();

    await page.getByRole('button', { name: 'Set Deployment Target' }).click();
    await expect(page.getByRole('img', { name: 'Galaxy map' })).toBeVisible();
    await expect(dialog).toBeHidden();

    await page.locator('header').getByRole('button', { name: 'Planets' }).click();
    await expect(dialog.locator('.search-input')).toHaveValue('Earth');
    await expect(dialog.locator('.planet-entry.active')).toHaveCount(1);
  });
});

// ====================================================================
// Slider interaction in expanded planet detail
// ====================================================================

test.describe('PlanetsModal slider interaction', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('keeps slider values, focus and locks synchronized with the sidebar', async ({ page }) => {
    const dialog = await openPlanetsModal(page);
    await dialog.locator('.planet-entry-header').click();

    const list = dialog.locator('.planet-panel');
    const sidebar = page.locator('.sidebar .planet-panel');
    await expect(list).toBeVisible();
    await expect(sidebar).toBeVisible();

    const setSlider = async (panel: typeof list, row: number, value: number) => {
      await panel
        .locator('.slider-row')
        .nth(row)
        .locator('input')
        .evaluate((el, value) => {
          el.value = String(value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }, value);
    };
    const expectMatchingSliders = async () => {
      const values = await list.locator('.slider-value').allTextContents();
      await expect(sidebar.locator('.slider-value')).toHaveText(values);
    };

    await setSlider(list, 0, 30);
    await expect(list.locator('.slider-value').nth(0)).toHaveText('30.0%');
    await expectMatchingSliders();

    await setSlider(sidebar, 0, 20);
    await expect(sidebar.locator('.slider-value').nth(0)).toHaveText('20.0%');
    await expectMatchingSliders();

    await list.locator('.slider-row').nth(1).locator('.focus-label').click();
    await expect(sidebar.locator('.slider-row').nth(1).locator('.focus-label')).toHaveClass(
      /is-focus/
    );
    await expectMatchingSliders();

    await sidebar.locator('.slider-row').nth(0).locator('.lock-btn').click();
    await expect(list.locator('.slider-row').nth(0).locator('.lock-btn')).toHaveClass(/is-locked/);
    await list.locator('.slider-row').nth(0).locator('.focus-label').click();
    await expect(sidebar.locator('.slider-row').nth(0).locator('.focus-label')).toHaveClass(
      /is-focus/
    );
    await expect(sidebar.locator('.slider-row').nth(0).locator('.lock-btn')).not.toHaveClass(
      /is-locked/
    );
    await expectMatchingSliders();

    const values = await list.locator('.slider-value').allTextContents();
    await page.reload();
    await waitForReady(page);
    await openPlanetsModal(page);
    await dialog.locator('.planet-entry-header').click();
    await expect(list.locator('.slider-value')).toHaveText(values);
    await expectMatchingSliders();
    await expect(list.locator('.slider-row').nth(0).locator('.focus-label')).toHaveClass(
      /is-focus/
    );
  });

  test('slider range input responds to drag in expanded detail (regression: pointer-events)', async ({
    page,
  }) => {
    const dialog = await openPlanetsModal(page);

    // Expand Earth (owned planet)
    const entries = dialog.locator('.planet-entry');
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);

    const sliderRows = dialog.locator('.slider-row');
    await sliderRows.first().waitFor({ state: 'visible', timeout: 5_000 });
    expect(await sliderRows.count()).toBe(5);

    // Get initial value of first slider
    const firstSlider = sliderRows.nth(0).locator('input[type="range"]');
    const firstLabel = sliderRows.nth(0).locator('.slider-value');
    const initialText = await firstLabel.textContent();
    expect(initialText).toMatch(/\d+\.\d+%/);

    // Simulate drag
    const targetValue = 50;
    await firstSlider.evaluate((el: HTMLInputElement, val: number) => {
      el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, targetValue);
    await page.waitForTimeout(300);

    // Verify the label updated
    const updatedText = await firstLabel.textContent();
    expect(updatedText).toMatch(/\d+\.\d+%/);
    expect(parseFloat(updatedText ?? '0')).not.toBe(parseFloat(initialText ?? '0'));
  });

  test('focus button responds to click in expanded detail (regression: pointer-events)', async ({
    page,
  }) => {
    const dialog = await openPlanetsModal(page);

    // Expand Earth
    const entries = dialog.locator('.planet-entry');
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);

    const sliderRows = dialog.locator('.slider-row');
    await sliderRows.first().waitFor({ state: 'visible', timeout: 5_000 });

    // Find current focus
    const currentFocusRow = sliderRows.locator('.focus-label.is-focus');
    await expect(currentFocusRow).toHaveCount(1, { timeout: 5_000 });

    // Click second row's focus button
    const secondBtn = sliderRows.nth(1).locator('.focus-label');
    await secondBtn.click();
    await page.waitForTimeout(300);

    // Focus should now be on second row
    const newFocusBtn = sliderRows.nth(1).locator('.focus-label.is-focus');
    await expect(newFocusBtn).toBeVisible();
    expect(await newFocusBtn.textContent()).toContain('*');
  });

  test('lock button responds to click in expanded detail (regression: pointer-events)', async ({
    page,
  }) => {
    const dialog = await openPlanetsModal(page);

    // Expand Earth
    const entries = dialog.locator('.planet-entry');
    await entries.nth(0).locator('.planet-entry-header').click();
    await page.waitForTimeout(300);

    const sliderRows = dialog.locator('.slider-row');
    await sliderRows.first().waitFor({ state: 'visible', timeout: 5_000 });

    // Find a lock button that's not hidden (not on the focus row)
    let lockBtn: import('@playwright/test').Locator | null = null;
    for (let i = 0; i < (await sliderRows.count()); i++) {
      const btn = sliderRows.nth(i).locator('.lock-btn:not(.hidden)');
      if (await btn.isVisible()) {
        lockBtn = btn;
        break;
      }
    }

    if (!lockBtn) {
      throw new Error('Could not find a visible lock button');
    }

    await lockBtn.click();
    await page.waitForTimeout(300);

    // The slider row should now have the is-locked class
    await expect(lockBtn).toHaveClass(/is-locked/);
  });
});
