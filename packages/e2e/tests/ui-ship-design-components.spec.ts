import { test, expect, seedWithTechs, viteBaseUrl, waitForReady } from './fixtures/api.js';

test('ship design shows only researched and ungated components', async ({ request, page }) => {
  await seedWithTechs(request, ['Improved Armor']);
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Ships' }).click();
  await page.getByRole('button', { name: 'Ship Designs' }).click();

  const modal = page.getByRole('dialog', { name: 'Ship Design' });
  const available = modal.getByRole('group', { name: 'Available Components' });
  await expect(available.getByRole('button', { name: /Weapon Laser/ })).toBeVisible();
  const armor = available.getByRole('button', { name: /Armor Improved/ });
  await expect(armor).toBeVisible();
  await expect(modal.getByText('Weapon Plasma')).toHaveCount(0);
  await expect(modal.getByText('Locked Components')).toHaveCount(0);

  await armor.click();
  await expect(modal.locator('.equipped-chip')).toContainText('Armor Improved');
  await expect(available.getByRole('button', { name: /Colony Base/ })).toHaveClass(/disabled-comp/);
});
