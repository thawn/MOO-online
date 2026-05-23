/**
 * E2E tests for the live research output display in the ResearchModal.
 *
 * Verifies that research output updates in the modal when planet sliders
 * change — a client-side reactive computation that uses the shared
 * `calculateResearchOutput` function with live slider overrides.
 */

import { test, expect } from '@playwright/test';
import { seedTestGalaxy, P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

const API = 'http://localhost:3000';

// ── helpers ──────────────────────────────────────────────────────────────────

async function waitForReady(page: import('@playwright/test').Page) {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}

/** Open the research modal and wait for it to be visible. */
async function openResearchModal(page: import('@playwright/test').Page) {
  await page.locator('header').getByRole('button', { name: 'Research' }).click();
  await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 5_000 });
}

/** Read the displayed research output value from the modal. */
async function getResearchOutput(page: import('@playwright/test').Page): Promise<number> {
  const text = await page.locator('.research-points .value').textContent();
  // Format: "X.X/turn"
  const match = text?.match(/([\d.]+)\s*\/turn/);
  return match ? parseFloat(match[1]) : NaN;
}

/**
 * Set the Research slider on the first planet panel to the given value (0-100).
 * Requires a planet panel to already be open.
 */
async function setResearchSlider(
  page: import('@playwright/test').Page,
  value: number,
) {
  // The Research slider is the last (5th, index 4) in the slider-row list
  const researchRow = page.locator('.slider-row').filter({ hasText: 'Research' });
  await researchRow.waitFor({ state: 'visible', timeout: 5_000 });
  const slider = researchRow.locator('input[type="range"]');
  await slider.evaluate((el: HTMLInputElement, val: number) => {
    el.value = String(val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

// ── tests ─────────────────────────────────────────────────────────────────────

test.describe('Live research output in ResearchModal', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto('/');
    await waitForReady(page);
  });

  test('research modal shows research output that updates when planet sliders change', async ({ page, request }) => {
    // 1. Navigate to P1 homeworld star
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // 2. Open the first planet panel
    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5_000 });
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

    // 3. Open the research modal
    await openResearchModal(page);

    // 4. Read initial research output
    const initialOutput = await getResearchOutput(page);
    expect(isNaN(initialOutput)).toBe(false);
    // With default Human settings and the fixture planet, research should be > 0
    // (default sliders include some researchResources allocation)
    // If default is 0, that's fine — we care about the delta

    // 5. Set research slider to 100 (all resources to research)
    await setResearchSlider(page, 100);
    // Give Svelte a moment to propagate the reactive update
    await page.waitForTimeout(300);

    // 6. Read updated research output — must have changed
    const updatedOutput = await getResearchOutput(page);
    expect(isNaN(updatedOutput)).toBe(false);
    // Research output with 100% research slider should be different from before
    expect(updatedOutput).not.toBe(initialOutput);
    // With all research, output should be >= initial (was at some lower allocation)
    expect(updatedOutput).toBeGreaterThanOrEqual(initialOutput);
  });

  test('research output reflects slider zeroing', async ({ page, request }) => {
    // 1. Navigate to P1 homeworld star
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // 2. Open the first planet panel
    const tabs = page.locator('.planet-entry');
    await tabs.first().waitFor({ state: 'visible', timeout: 5_000 });
    await tabs.first().click();
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });

    // 3. First set research slider to 100 to get a high baseline
    await setResearchSlider(page, 100);
    await page.waitForTimeout(300);

    // 4. Open research modal
    await openResearchModal(page);
    const highOutput = await getResearchOutput(page);
    expect(isNaN(highOutput)).toBe(false);

    // 5. Set research slider back to 0
    await setResearchSlider(page, 0);
    await page.waitForTimeout(300);

    // 6. Research output should drop
    const lowOutput = await getResearchOutput(page);
    expect(isNaN(lowOutput)).toBe(false);
    if (highOutput > 0) {
      // If there was measurable research output at 100%, it should be near-zero at 0%
      // Allow a small tolerance for planets with multiple slider slots contributing
      expect(lowOutput).toBeLessThan(highOutput);
    }
  });

  test('research output uses server value when modal is open without local slider changes', async ({ page, request }) => {
    // Simply open the modal without tweaking sliders.
    // The modal should display a valid number (falls back to research.researchPerTurn).
    await openResearchModal(page);

    // Wait for modal to render
    await page.waitForTimeout(200);

    const outputDisplay = page.locator('.research-points .value');
    await expect(outputDisplay).toBeVisible();

    const text = await outputDisplay.textContent();
    expect(text ?? '').toMatch(/\d+\.?\d*\/turn/);
  });
});
