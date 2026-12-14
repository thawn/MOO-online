import { test, expect, apiBaseUrl, newGalaxy, viteBaseUrl, waitForReady } from './fixtures/api.js';

test('ship design capacity and validation stay in sync', async ({ page, request }) => {
  await newGalaxy(request);
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.getByRole('button', { name: '🚀 Ships' }).click();
  await page.getByRole('button', { name: 'Ship Designs' }).click();

  const modal = page.getByRole('dialog', { name: 'Ship Design' });
  await modal.getByRole('button', { name: /Huge 32 slots/ }).click();
  for (let i = 0; i < 9; i++) {
    await modal.getByRole('button', { name: /Weapon Laser 2 slots/ }).click();
  }
  await modal.getByRole('button', { name: /Large 16 slots/ }).click();
  await expect(modal.locator('.slot-indicator')).toContainText('18/16');
  await expect(modal.locator('.validation-errors')).toContainText('Components use 18 slots');

  await modal.getByRole('button', { name: 'Remove component' }).first().click();
  await expect(modal.locator('.slot-indicator')).toContainText('16/16');
  await expect(modal.locator('.validation-errors')).toHaveCount(0);
  await modal.getByRole('button', { name: /Weapon Laser 2 slots/ }).click();
  await expect(modal.locator('.slot-indicator')).toContainText('16/16');
  await expect(modal.locator('.equipped-chip')).toHaveCount(8);
  await modal.getByLabel('Design Name').fill('Full capacity');
  await modal.getByRole('button', { name: 'Save Design' }).click();
  await expect(modal.locator('.error-banner')).toHaveCount(0);
  await expect(modal.locator('.slot-indicator')).toContainText('0/4');
  await expect(modal.getByLabel('Template').getByText('Full capacity (large)')).toHaveCount(1);
  await modal.getByLabel('Template').selectOption({ label: 'Full capacity (large)' });
  await expect(modal.locator('.slot-indicator')).toContainText('16/16');
  await expect(modal.locator('.validation-errors')).toHaveCount(0);
});

test('adding a laser to a 14-slot cruiser template fills it without a warning', async ({
  page,
  request,
}) => {
  await newGalaxy(request);
  const response = await request.post(`${apiBaseUrl()}/api/create_ship_design`, {
    data: {
      currentPlayer: 1,
      name: '14-slot Cruiser',
      hull_size: 'large',
      components: [
        'ftl_drive',
        'weapon_laser',
        'weapon_laser',
        'weapon_laser',
        'weapon_laser',
        'armor_plating',
        'armor_plating',
      ],
    },
  });
  expect(response.ok()).toBe(true);

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.getByRole('button', { name: '🚀 Ships' }).click();
  await page.getByRole('button', { name: 'Ship Designs' }).click();
  const modal = page.getByRole('dialog', { name: 'Ship Design' });
  await modal.getByLabel('Template').selectOption({ label: '14-slot Cruiser (large)' });
  await expect(modal.locator('.slot-indicator')).toContainText('14/16');
  await modal.getByRole('button', { name: /Weapon Laser 2 slots/ }).click();
  await expect(modal.locator('.slot-indicator')).toContainText('16/16');
  await expect(modal.locator('.validation-errors')).toHaveCount(0);
  await modal.getByRole('button', { name: 'Save Design' }).click();
  await expect(modal.locator('.error-banner')).toHaveCount(0);
  await expect(modal.locator('.slot-indicator')).toContainText('0/4');
});
