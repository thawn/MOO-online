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
  const card = modal.locator('.offer-card.player');
  await card.locator('.offer-treaty-row select').selectOption('trade_tech');
  const wanted = card.locator('.trade-row select').nth(0);
  const offered = card.locator('.trade-row select').nth(1);
  const trade = card.getByRole('button', { name: 'Trade', exact: true });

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
  await expect(card.locator('.trade-row')).toHaveCount(0);
  await expect(
    card.locator('.offer-treaty-row select option').filter({ hasText: 'Trade Technology' })
  ).toHaveCount(0);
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

  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  const actionSelect = modal.locator('.offer-card.player .offer-treaty-row select');
  await expect(actionSelect.locator('option').filter({ hasText: 'Gift (no treaty)' })).toHaveCount(
    1
  );
  await expect(actionSelect.locator('option').filter({ hasText: 'Trade Technology' })).toHaveCount(
    0
  );
});

test('sending a gift does not reopen research modal when tech completed this turn', async ({
  request,
  page,
}) => {
  await seedWithOpts(request, {
    grant_techs: { '1': ['Computing'], '2': ['Computing'] },
  });
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.research = {
      ...json.research,
      completedTechs: [
        { names: ['Mass Production', 'Atomation'], level: 1, category: 'industry', lucky: false },
      ],
    };
    await route.fulfill({ response, json });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);

  const research = page.getByRole('dialog', { name: 'Research' });
  await expect(research).toBeVisible({ timeout: 10_000 });
  await research.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(research).toBeHidden();

  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const diplomacy = page.getByRole('dialog', { name: 'Diplomacy' });
  await expect(diplomacy).toBeVisible();
  const card = diplomacy.locator('.offer-card.player');
  await expect(card.locator('.offer-treaty-row select')).toHaveValue('gift');
  await card.getByLabel(/Your credits/).fill('50');
  await card.getByRole('button', { name: 'Send Gift' }).click();
  await expect(diplomacy.getByText('Gift sent!', { exact: false })).toBeVisible();

  await page.waitForTimeout(300);
  await expect(diplomacy).toBeVisible();
  await expect(research).toBeHidden();
});
