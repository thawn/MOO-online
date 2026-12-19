import { test, expect, apiBaseUrl, viteBaseUrl, waitForReady } from './fixtures/api.js';

test.beforeEach(async ({ request, page }) => {
  const response = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
  });
  expect(response.ok()).toBe(true);
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Ships' }).click();
  await page.getByRole('button', { name: 'Ship Designs' }).click();
});

test('Cruiser displays its full capacity and prevents adding components', async ({ page }) => {
  const modal = page.getByRole('dialog', { name: 'Ship Design' });
  await modal.locator('#design-template').selectOption({ label: 'Cruiser (large)' });
  await expect(modal.locator('.slot-indicator')).toContainText('16/16 slots 100%');
  await expect(modal.locator('.stat-row').filter({ hasText: 'Cost' })).toContainText('1540 PP');
  await expect(modal.locator('.equipped-chip').filter({ hasText: 'Ftl Drive' })).toContainText(
    '4 slots'
  );
  const laser = modal.locator('.components-grid button').filter({ hasText: 'Weapon Laser' });
  await expect(laser).toHaveClass(/disabled-comp/);
  await laser.click();
  await expect(modal.locator('.equipped-chip')).toHaveCount(7);
  await expect(modal.locator('.validation-error')).toHaveCount(0);
});

test('FTL costs and add checks follow the selected hull', async ({ page }) => {
  const modal = page.getByRole('dialog', { name: 'Ship Design' });
  const ftl = modal.locator('.components-grid button').filter({ hasText: 'Ftl Drive' });
  const laser = modal.locator('.components-grid button').filter({ hasText: 'Weapon Laser' });

  for (const [hull, slots, capacity, pp] of [
    ['Small', 1, 4, 100],
    ['Medium', 2, 8, 400],
    ['Large', 4, 16, 900],
    ['Huge', 8, 32, 1600],
    ['Gigantic', 16, 64, 2500],
  ] as const) {
    await modal.getByRole('button', { name: new RegExp(`^${hull} `) }).click();
    await expect(ftl).toContainText(`${slots} slot${slots > 1 ? 's' : ''} · ${pp} PP`);
    await ftl.click();
    await expect(modal.locator('.slot-indicator')).toContainText(`${slots}/${capacity} slots`);
    await expect(modal.locator('.equipped-chip').filter({ hasText: 'Ftl Drive' })).toContainText(
      `${slots} slot${slots > 1 ? 's' : ''}`
    );
    await modal.getByRole('button', { name: 'Reset' }).click();
  }

  await modal.getByRole('button', { name: /^Small / }).click();
  await laser.click();
  await ftl.click();
  await expect(modal.locator('.slot-indicator')).toContainText('3/4 slots');
  await expect(ftl).not.toHaveClass(/disabled-comp/);
  await ftl.click();
  await expect(modal.locator('.slot-indicator')).toContainText('4/4 slots');

  await modal.getByRole('button', { name: 'Reset' }).click();
  await modal.getByRole('button', { name: /^Large / }).click();
  for (let i = 0; i < 7; i++) await laser.click();
  await expect(modal.locator('.slot-indicator')).toContainText('14/16 slots');
  await expect(ftl).toHaveClass(/disabled-comp/);
  await ftl.click();
  await expect(modal.locator('.equipped-chip')).toHaveCount(7);

  await modal.getByRole('button', { name: 'Reset' }).click();
  await ftl.click();
  await modal.getByRole('button', { name: /^Large / }).click();
  await expect(modal.locator('.slot-indicator')).toContainText('4/16 slots');
  await expect(modal.locator('.equipped-chip')).toContainText('4 slots');
  await expect(ftl).toContainText('4 slots · 900 PP');
  await modal.getByRole('button', { name: /^Tiny / }).click();
  await expect(modal.locator('.slot-indicator')).toContainText('1/2 slots');
  await expect(ftl).toHaveClass(/disabled-comp/);
  await expect(modal.locator('.validation-error')).toContainText('requires at least small hull');
});
