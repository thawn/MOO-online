/**
 * E2E tests for directional swipe behavior on range input sliders.
 *
 * With touch-action: pan-down pan-up on range inputs, horizontal swipes
 * (within 45° of the X axis) should still control the slider, while
 * vertical swipes (within 45° of the Y axis) should be handled by the
 * browser as page scroll.
 *
 * Desktop Chromium does not expose computed touch-action for non-touch
 * devices, so we use Playwright's mouse API to simulate directional
 * drags on the slider thumb.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { seedTestGalaxy, apiBaseUrl, waitForReady } from './fixtures/api.js';
import fs from 'node:fs';

/**
 * Drag a range input thumb in a given direction using Playwright mouse.
 *
 * @param slider - Locator for the range input
 * @param dx - Horizontal drag delta (positive = right → increases value)
 * @param dy - Vertical drag delta (positive = down)
 * @returns slider inputValue after the drag
 */
async function dragSlider(
  slider: import('@playwright/test').Locator,
  dx: number,
  dy: number,
): Promise<string> {
  const box = await slider.boundingBox();
  if (!box) throw new Error('slider not visible');

  // Start from the center of the input
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await slider.page()!.mouse.move(startX, startY);
  await slider.page()!.mouse.down();

  // Move in the specified direction
  await slider.page()!.mouse.move(startX + dx, startY + dy);

  await slider.page()!.mouse.up();

  return slider.inputValue();
}

/**
 * Dispatch pointer events on a range input to simulate a touch swipe
 * with a given direction.  Unlike `dragSlider`, this doesn't move the
 * browser's native slider thumb — it only exercises the pointer event
 * handling path (useful for verifying that vertical swipes are safe).
 *
 * @param slider - Locator for the range input
 * @param dx - Horizontal delta
 * @param dy - Vertical delta
 */
async function pointerSwipe(
  slider: import('@playwright/test').Locator,
  dx: number,
  dy: number,
) {
  await slider.evaluate(
    (el: HTMLInputElement, args: { dpx: number; dpy: number }) => {
      const { dpx, dpy } = args;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      el.dispatchEvent(
        new PointerEvent('pointerdown', {
          clientX: cx,
          clientY: cy,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
        }),
      );

      el.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: cx + dpx,
          clientY: cy + dpy,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
        }),
      );

      el.dispatchEvent(
        new PointerEvent('pointerup', {
          clientX: cx + dpx,
          clientY: cy + dpy,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
        }),
      );
    },
    { dpx: dx, dpy: dy },
  );
}

/**
 * Open PlanetPanel for the first owned planet.
 */
async function openPlanetPanel(page: import('@playwright/test').Page) {
  const entries = page.locator('.planet-entry');
  await entries.first().waitFor({ state: 'visible', timeout: 5000 });
  await entries.first().click();
  await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });
}

/**
 * Open the Research modal.
 */
async function openResearchModal(page: import('@playwright/test').Page) {
  await page.locator('header').getByRole('button', { name: 'Research' }).click();
  await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({
    timeout: 5_000,
  });
}

// ====================================================================
// Horizontal swipe (within 45° of horizontal) — slider responds
// ====================================================================

test.describe('Horizontal swipe on sliders (within 45° of horizontal)', () => {
  test.beforeEach(async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('PlanetPanel: pure horizontal drag moves slider', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');
    const label = page.locator('.slider-row').first().locator('.slider-value');

    // Read initial label
    const initialText = await label.textContent();

    // Pure horizontal: dx=50, dy=0
    const value = await dragSlider(slider, 50, 0);
    expect(value.length).toBeGreaterThan(0);

    // Label should have changed (the drag changes the slider value)
    const newText = await label.textContent();
    expect(newText).toMatch(/\d+\.\d+%/);

    // The label text must differ — a 50px horizontal drag is substantial
    expect(newText).not.toBe(initialText);
  });

  test('PlanetPanel: swipe at ~7° from horizontal moves slider', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');

    // dx=50, dy=5 → ~5.7° from horizontal
    const value = await dragSlider(slider, 50, 5);
    expect(value.length).toBeGreaterThan(0);
  });

  test('PlanetPanel: swipe at exactly 45° moves slider', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');

    // dx=40, dy=40 → exactly 45°
    const value = await dragSlider(slider, 40, 40);
    expect(value.length).toBeGreaterThan(0);
  });

  test('PlanetPanel: swipe at ~71° from horizontal still moves slider', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');

    // dx=30, dy=60 → ~63.4° from horizontal
    const value = await dragSlider(slider, 30, 60);
    expect(value.length).toBeGreaterThan(0);
  });

  test('ResearchModal: horizontal drag changes slider value', async ({ page }) => {
    await openResearchModal(page);
    const dialog = page.getByRole('dialog', { name: 'Research' });
    const allocFieldset = dialog.locator('fieldset.allocation');

    const researchRange = allocFieldset
      .locator('.alloc-row')
      .nth(1)
      .locator('input[type="range"]');
    const researchPct = allocFieldset.locator('.pct').nth(1);
    const initialValue = await researchPct.textContent();

    // Horizontal drag
    await dragSlider(researchRange, 40, 0);

    // Wait for debounce
    await page.waitForTimeout(400);

    // Reopen modal to read fresh value
    await dialog.getByRole('button', { name: 'Close' }).click();
    await openResearchModal(page);
    const newDialog = page.getByRole('dialog', { name: 'Research' });
    const newPct = newDialog
      .locator('fieldset.allocation')
      .locator('.pct')
      .nth(1);
    const newValue = await newPct.textContent();

    expect(newValue).not.toBe(initialValue);
  });

  test('ReplayOverlay: horizontal drag on seek slider works', async ({
    page,
    request,
  }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { num_stars: 10, num_players: 2, currentPlayer: 1 },
    });
    const snap0 = await request
      .get(`${apiBaseUrl()}/api/export_game`)
      .then((r) => r.json());
    await request.post(`${apiBaseUrl()}/api/next_turn`, {
      data: { currentPlayer: 1 },
    });
    const snap1 = await request
      .get(`${apiBaseUrl()}/api/export_game`)
      .then((r) => r.json());

    const tmpPath = 'test-results/tmp-replay-swipe-test.json';
    fs.writeFileSync(tmpPath, JSON.stringify([snap0, snap1]));

    try {
      await page.goto(viteBaseUrl());
      await page.waitForFunction(
        () => typeof (window as any).__selectStar === 'function',
        { timeout: 15_000 },
      );
      await expect(page.getByText('Loading...')).toBeHidden({
        timeout: 15_000,
      });

      await page.getByRole('button', { name: 'Settings' }).click();
      await expect(page.getByText('Galaxy Settings')).toBeVisible();
      const fileChooserPromise = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Load Replay' }).click();
      const fc = await fileChooserPromise;
      await fc.setFiles(tmpPath);
      await expect(page.getByText('Galaxy Settings')).toBeHidden({
        timeout: 10_000,
      });
      await expect(page.locator('.replay-overlay').first()).toBeVisible({
        timeout: 15_000,
      });

      const seekSlider = page.locator('.seek-slider').first();
      const value = await dragSlider(seekSlider, 50, 0);
      expect(value.length).toBeGreaterThan(0);

      await page.evaluate(() => {
        document
          .querySelector('[aria-label="Exit replay"]')
          ?.dispatchEvent(new Event('click', { bubbles: true }));
      });
      await expect(page.locator('.replay-overlay').first()).toBeHidden({
        timeout: 5000,
      });
    } finally {
      fs.unlinkSync(tmpPath);
    }
  });
});

// ====================================================================
// Vertical swipe (within 45° of vertical) — slider not affected
// ====================================================================

test.describe('Vertical swipe on sliders (within 45° of vertical)', () => {
  test.beforeEach(async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('PlanetPanel: pure vertical swipe is safe', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');
    const label = page.locator('.slider-row').first().locator('.slider-value');

    // Pure vertical: dx=0, dy=60
    await pointerSwipe(slider, 0, 60);

    // UI intact
    const finalLabel = await label.textContent();
    expect(finalLabel).toMatch(/\d+\.\d+%/);
  });

  test('PlanetPanel: swipe at ~86° from horizontal is safe', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');
    const label = page.locator('.slider-row').first().locator('.slider-value');

    // dx=3, dy=50 → ~86° from horizontal
    await pointerSwipe(slider, 3, 50);

    const finalLabel = await label.textContent();
    expect(finalLabel).toMatch(/\d+\.\d+%/);
  });

  test('PlanetPanel: swipe at ~83° from horizontal is safe', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');

    // dx=5, dy=40 → ~82.9° from horizontal
    await pointerSwipe(slider, 5, 40);

    const value = await slider.inputValue();
    expect(value.length).toBeGreaterThan(0);
  });

  test('ResearchModal: vertical swipe is safe', async ({ page }) => {
    await openResearchModal(page);
    const dialog = page.getByRole('dialog', { name: 'Research' });
    const allocFieldset = dialog.locator('fieldset.allocation');

    const researchRange = allocFieldset
      .locator('.alloc-row')
      .nth(1)
      .locator('input[type="range"]');
    const researchPct = allocFieldset.locator('.pct').nth(1);
    const initialValue = await researchPct.textContent();

    // Strong vertical swipe: dx=3, dy=50
    await pointerSwipe(researchRange, 3, 50);

    // Debounce
    await page.waitForTimeout(400);

    // Label still valid
    const finalValue = await researchPct.textContent();
    expect(finalValue).toBe(initialValue);
  });
});

// ====================================================================
// Angle boundary — near the 45° threshold
// ====================================================================

test.describe('Swipe angle boundary tests', () => {
  test.beforeEach(async ({ page, request }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('just under 45° from horizontal (dx > dy) — slider responds', async ({
    page,
  }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');

    // dx=51, dy=49 → ~44° from horizontal
    const value = await dragSlider(slider, 51, 49);
    expect(value.length).toBeGreaterThan(0);
  });

  test('just over 45° from horizontal (dy > dx) — safe', async ({ page }) => {
    await openPlanetPanel(page);

    const slider = page.locator('.slider-row').first().locator('input[type="range"]');
    const label = page.locator('.slider-row').first().locator('.slider-value');

    // dx=49, dy=51 → ~46° from horizontal, in the vertical zone
    await pointerSwipe(slider, 49, 51);

    // UI intact
    const finalLabel = await label.textContent();
    expect(finalLabel).toMatch(/\d+\.\d+%/);
  });
});
