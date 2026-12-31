import { test, expect, viteBaseUrl, seedTestGalaxy } from './fixtures/api.js';
import { waitForReady } from './fixtures/api.js';

const TUTORIAL_KEY = 'mooo_governor_tutorial_v1';

test.beforeEach(async ({ request, page }) => {
  await seedTestGalaxy(request);
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), TUTORIAL_KEY);
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
});

test('hamburger button opens and closes mobile menu', async ({ page }) => {
  const hamburger = page.locator('.hamburger-btn');
  await expect(hamburger).toBeVisible({ timeout: 5000 });

  await hamburger.click();
  await expect(page.locator('.mobile-menu')).toBeVisible({ timeout: 5000 });

  // Verify menu buttons are visible and clickable
  const menuItems = page.locator('.mobile-menu button');
  await expect(menuItems).toHaveText([
    'Settings',
    'Research',
    'Players',
    'Planets',
    'Ships',
    'Finances',
    'Battles',
    'Empire Focus',
  ]);

  // Close menu via hamburger to prove it toggles
  await hamburger.click();
  await expect(page.locator('.mobile-menu')).toBeHidden();
});

test('mobile menu buttons are clickable', async ({ page }) => {
  const hamburger = page.locator('.hamburger-btn');

  // Open menu and verify all buttons are visible and enabled
  await page.evaluate(() => {
    document.querySelector('header')?.scrollTo({ left: 0, behavior: 'instant' });
  });
  await hamburger.click();
  await expect(page.locator('.mobile-menu')).toBeVisible();

  // Verify each menu button is visible and enabled
  for (const text of [
    'Settings',
    'Research',
    'Players',
    'Planets',
    'Ships',
    'Finances',
    'Battles',
    'Empire Focus',
  ]) {
    const btn = page.locator('.mobile-menu button', { hasText: text });
    await expect(btn).toBeVisible();
    await expect(btn).toBeEnabled();
  }

  // Click "Empire Focus" button — simplest action, should close the menu
  await page.locator('.mobile-menu button', { hasText: 'Empire Focus' }).click();
  await expect(page.locator('.mobile-menu')).toBeHidden();

  // Menu is hidden, prove the button was actually clicked
  await hamburger.click();
  await expect(page.locator('.mobile-menu')).toBeVisible();

  // Click "Finances" — menu should close, dialog should open
  await page.locator('.mobile-menu button', { hasText: 'Finances' }).click();
  await expect(page.locator('.mobile-menu')).toBeHidden();
  await expect(page.locator('[aria-label="Empire Finances"]')).toBeVisible({ timeout: 5000 });

  // Close dialog via close button
  await page.locator('[aria-label="Empire Finances"]').locator('.close-btn').click();
  await expect(page.locator('[aria-label="Empire Finances"]')).toBeHidden({ timeout: 2000 });

  // Verify menu can be re-opened after dialog is closed
  await page.evaluate(() => {
    document.querySelector('header')?.scrollTo({ left: 0, behavior: 'instant' });
  });
  await hamburger.click();
  await expect(page.locator('.mobile-menu')).toBeVisible();
});

test('credits button is visible on mobile next to end turn', async ({ page }) => {
  await expect(page.locator('.mobile-end-turn')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.mobile-credits-btn')).toBeVisible({ timeout: 5000 });

  const creditsText = await page.locator('.mobile-credits-btn').textContent();
  expect(creditsText).toMatch(/\d+/);
});
