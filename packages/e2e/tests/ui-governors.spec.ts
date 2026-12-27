import {
  test,
  expect,
  seedWithOpts,
  viteBaseUrl,
  waitForReady,
  getGameState,
} from './fixtures/api.js';

const TUTORIAL_KEY = 'mooo_governor_tutorial_v1';
const BLUE = 'rgb(88, 166, 255)';

test('first governor unlock shows intro modal and chooser tooltips once', async ({
  request,
  page,
}) => {
  await seedWithOpts(request, {
    grant_techs: { '1': ['Administrative Governors'] },
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);

  const intro = page.getByRole('dialog', { name: 'AI Governors tutorial' });
  await expect(intro).toBeVisible();
  await expect(intro).toContainText('No governor');
  await intro.getByRole('button', { name: 'Next' }).click();

  const planetTip = page.getByRole('dialog', { name: 'Planet governor' });
  await expect(planetTip).toBeVisible();

  const badge = page.locator('.sidebar .governor-badge').first();
  await expect(badge).toHaveText('No governor');
  expect(await badge.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);

  const systemSelect = page.locator('.sidebar .star-focus-select');
  await expect(systemSelect).toBeVisible();
  expect(await systemSelect.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);
  expect(await systemSelect.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(BLUE);

  await planetTip.getByRole('button', { name: 'Next' }).click();
  const systemTip = page.getByRole('dialog', { name: 'System governor' });
  await expect(systemTip).toBeVisible();
  await systemTip.getByRole('button', { name: 'Next' }).click();

  const empireTip = page.getByRole('dialog', { name: 'Empire governor' });
  await expect(empireTip).toBeVisible();
  const playersDialog = page.getByRole('dialog', { name: 'Players' });
  await expect(playersDialog).toBeVisible();
  const empireSelect = playersDialog.locator('[data-governor-chooser="empire"]');
  await expect(empireSelect).toBeVisible();
  expect(await empireSelect.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);

  const headerControl = page.locator('.empire-focus-header-btn');
  expect(await headerControl.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);
  expect(await headerControl.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(BLUE);

  await empireTip.getByRole('button', { name: 'Done' }).click();
  await expect(empireTip).toBeHidden();
  await expect(playersDialog).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), TUTORIAL_KEY)).toBe('true');

  await page.reload();
  await waitForReady(page);
  await expect(intro).toBeHidden();
});

test('system and empire governors live in the existing focus dropdowns', async ({
  request,
  page,
}) => {
  await seedWithOpts(request, {
    grant_techs: { '1': ['Administrative Governors'] },
  });
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), TUTORIAL_KEY);
  await page.goto(viteBaseUrl());
  await waitForReady(page);

  await expect(page.locator('.empire-focus-header-btn select')).toHaveCount(1);
  await expect(page.locator('.sidebar .star-focus-wrapper select')).toHaveCount(1);

  const systemSelect = page.locator('.sidebar .star-focus-select');
  const optionTexts = await systemSelect.locator('option').allTextContents();
  expect(optionTexts).toContain('Use empire default');
  expect(optionTexts).toContain('No governor — use empire focus');
  expect(optionTexts).toContain('Governor: Ship');

  const systemSaved = page.waitForResponse(
    (response) => response.url().endsWith('/api/store_user_input') && response.ok()
  );
  await systemSelect.selectOption('governor:ship');
  await systemSaved;
  await expect(systemSelect).toHaveValue('governor:ship');
  let state = (await getGameState(request, 1)) as {
    stars: Array<{ id: number; governor: string }>;
  };
  expect(state.stars.find((s) => s.id === 1)?.governor).toBe('ship');

  const manualSaved = page.waitForResponse(
    (response) => response.url().endsWith('/api/store_user_input') && response.ok()
  );
  await systemSelect.selectOption('researchResources');
  await manualSaved;
  await expect(systemSelect).toHaveValue('researchResources');
  state = (await getGameState(request, 1)) as {
    stars: Array<{ id: number; system_focus: string | null; governor: string }>;
  };
  const star = state.stars.find((s) => s.id === 1);
  expect(star?.system_focus).toBe('researchResources');
  expect(star?.governor).toBe('none');

  await page.locator('header').getByRole('button', { name: 'Players', exact: true }).click();
  const playersDialog = page.getByRole('dialog', { name: 'Players' });
  await playersDialog.locator('.own-player').click();
  await expect(playersDialog.locator('.focus-selector')).toHaveCount(1);
  const empireSelect = playersDialog.locator('[data-governor-chooser="empire"]');
  const empireOptions = await empireSelect.locator('option').allTextContents();
  expect(empireOptions).toContain('Governor: Research');
  expect(empireOptions).toContain('Industry');

  const empireSaved = page.waitForResponse(
    (response) => response.url().endsWith('/api/store_user_input') && response.ok()
  );
  await empireSelect.selectOption('governor:research');
  await empireSaved;
  await expect(empireSelect).toHaveValue('governor:research');
  let playerState = (await getGameState(request, 1)) as {
    players: { player: Record<string, { empire_governor: string; empire_focus: string }> };
  };
  expect(playerState.players.player['1'].empire_governor).toBe('research');

  const manualEmpireSaved = page.waitForResponse(
    (response) => response.url().endsWith('/api/store_user_input') && response.ok()
  );
  await empireSelect.selectOption('industryResources');
  await manualEmpireSaved;
  await expect(empireSelect).toHaveValue('industryResources');
  playerState = (await getGameState(request, 1)) as typeof playerState;
  expect(playerState.players.player['1'].empire_governor).toBe('none');
  expect(playerState.players.player['1'].empire_focus).toBe('industryResources');

  // Still blue after changing selections.
  expect(await empireSelect.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);
  expect(await systemSelect.evaluate((el) => getComputedStyle(el).color)).toBe(BLUE);
});

test('starting a new game resets tutorial seen to false', async ({ request, page }) => {
  await seedWithOpts(request, {
    grant_techs: { '1': ['Administrative Governors'] },
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.evaluate((key) => localStorage.setItem(key, 'true'), TUTORIAL_KEY);
  await page.reload();
  await waitForReady(page);
  const intro = page.getByRole('dialog', { name: 'AI Governors tutorial' });
  await expect(intro).toBeHidden();

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Galaxy settings' })).toBeVisible();
  const newGalaxyResponse = page.waitForResponse(
    (response) => response.url().endsWith('/api/new_galaxy') && response.ok()
  );
  await page.getByRole('button', { name: 'Create Galaxy' }).click();
  await newGalaxyResponse;
  await waitForReady(page);
  expect(await page.evaluate((key) => localStorage.getItem(key), TUTORIAL_KEY)).toBe('false');

  await seedWithOpts(request, {
    grant_techs: { '1': ['Administrative Governors'] },
  });
  await page.reload();
  await waitForReady(page);
  await expect(intro).toBeVisible();
});
