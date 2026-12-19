import { test, expect, seedWithOpts, viteBaseUrl, waitForReady } from './fixtures/api.js';

test('only offers unresearched opponent technology to receive', async ({ request, page }) => {
  await seedWithOpts(request, {
    grant_techs: {
      '1': ['Atomation', 'GDP Efficiency'],
      '2': ['Atomation', 'Computing', 'Improved Laboratories'],
    },
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  const section = modal
    .locator('.action-section')
    .filter({ has: page.getByText('Trade Technology') });
  const wanted = section.locator('select').nth(0);
  const offered = section.locator('select').nth(1);
  const trade = section.getByRole('button', { name: 'Trade', exact: true });

  await expect(wanted.locator('option').filter({ hasText: 'Atomation' })).toHaveCount(0);
  await expect(wanted.locator('option')).toHaveCount(3);
  await expect(wanted.locator('option').filter({ hasText: 'Computing' })).toHaveCount(1);
  await expect(wanted.locator('option').filter({ hasText: 'Improved Laboratories' })).toHaveCount(
    1
  );
  await expect(wanted.locator('option').filter({ hasText: 'GDP Efficiency' })).toHaveCount(0);
  await expect(offered.locator('option').filter({ hasText: 'GDP Efficiency' })).toHaveCount(1);
  await expect(offered.locator('option').filter({ hasText: 'Atomation' })).toHaveCount(0);

  await wanted.selectOption(
    (await wanted.locator('option').filter({ hasText: 'Computing' }).getAttribute('value')) ?? ''
  );
  await offered.selectOption(
    (await offered.locator('option').filter({ hasText: 'GDP Efficiency' }).getAttribute('value')) ??
      ''
  );
  await expect(trade).toBeEnabled();
  await trade.click();
  await expect(modal.getByText('Trade accepted!', { exact: false })).toBeVisible();
  await expect(wanted.locator('option').filter({ hasText: 'Computing' })).toHaveCount(0);
  await expect(wanted.locator('option').filter({ hasText: 'Improved Laboratories' })).toHaveCount(
    1
  );
  await expect(trade).toBeDisabled();
});

test('disables trading when all visible opponent technologies are already known', async ({
  request,
  page,
}) => {
  await seedWithOpts(request, {
    grant_techs: { '1': ['Computing'], '2': ['Computing'] },
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const section = page
    .getByRole('dialog', { name: 'Diplomacy' })
    .locator('.action-section')
    .filter({ has: page.getByText('Trade Technology') });
  await expect(section.locator('select').first().locator('option')).toHaveCount(1);
  await expect(section.getByRole('button', { name: 'Trade', exact: true })).toBeDisabled();
});
