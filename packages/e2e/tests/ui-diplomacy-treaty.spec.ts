import {
  test,
  expect,
  seedTestGalaxy,
  seedWithOpts,
  apiBaseUrl,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';

test('a declined treaty upgrade leaves the existing pact visible', async ({ request, page }) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].treaty = 'non_aggression';
    body.diplomaticStates[0].lastProposalTurn = 0;
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/offer_treaty', async (route) => {
    await route.fulfill({
      json: {
        message: 'Mutual Defense Pact treaty offer declined.',
        accepted: false,
        treatyType: 'mutual_defense',
        standingDelta: 0,
      },
    });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  await expect(modal.locator('.state-badge')).toHaveText('Non-Aggression Pact');
  await expect(modal.getByText('Active: Non-Aggression Pact')).toBeVisible();
  await modal.locator('.treaty-row select').selectOption('mutual_defense');
  await modal.getByRole('button', { name: 'Propose Treaty' }).click();
  await expect(modal.getByText('Mutual Defense Pact offer declined.')).toBeVisible();
  await expect(modal.getByText('Active: Non-Aggression Pact')).toBeVisible();
});

test('a trade treaty shows the partner trade income', async ({ request, page }) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].treaty = 'trade';
    body.diplomaticStates[0].tradeActive = true;
    body.diplomaticStates[0].partnerTradeIncome = 4.5;
    await route.fulfill({ response, json: body });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  await expect(modal.getByText('Trade income for', { exact: false })).toContainText('+4.5/turn');
});

test('status badge shows highest active treaty over standing-derived state', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].standing = -15;
    body.diplomaticStates[0].state = 'alert';
    body.diplomaticStates[0].treaty = 'alliance';
    body.diplomaticStates[0].tradeActive = true;
    await route.fulfill({ response, json: body });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  await expect(modal.locator('.state-badge')).toHaveText('Alliance');
  await expect(modal.locator('.state-badge')).toHaveClass(/peace/);
  await expect(modal.getByText('Active: Alliance')).toBeVisible();
  await expect(modal.getByText('Active: Trade Agreement')).toBeVisible();
});

test('Players modal shows highest active treaty instead of peace or war', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].standing = -15;
    body.diplomaticStates[0].state = 'alert';
    body.diplomaticStates[0].treaty = 'alliance';
    body.diplomaticStates[0].tradeActive = true;
    await route.fulfill({ response, json: body });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();

  const dialog = page.getByRole('dialog', { name: 'Players' });
  const badge = dialog.locator('.opponent .diplomatic-badge').first();
  await expect(badge).toHaveText('Alliance (-15)');
  await expect(badge).toHaveClass(/peace/);
});

test('Players modal shows defeated instead of a treaty for an eliminated opponent', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  const activeResponse = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer: 1 },
  });
  const activeGame = await activeResponse.json();
  const diplomaticState = activeGame.diplomaticStates[0];
  expect(diplomaticState).toBeDefined();

  await seedWithOpts(request, { eliminate_players: [2] });
  const response = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer: 1 },
  });
  const game = await response.json();
  expect(game.players.opponents['2'].status).toBe('eliminated');

  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates = [{ ...diplomaticState, treaty: 'alliance' }];
    await route.fulfill({ response, json: body });
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.getByRole('button', { name: 'Continue Playing' }).click();
  await page.locator('header').getByRole('button', { name: 'Players' }).click();

  const badge = page
    .getByRole('dialog', { name: 'Players' })
    .locator('.opponent .diplomatic-badge');
  await expect(badge).toHaveText('Defeated');
});

test('trade and a non-aggression pact can be displayed and broken independently', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].treaty = 'non_aggression';
    body.diplomaticStates[0].tradeActive = true;
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/break_treaty', async (route) => {
    expect(route.request().postDataJSON().treatyType).toBe('trade');
    await route.fulfill({ json: { message: 'Treaty broken.', penalty: -5 } });
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();
  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  await expect(modal.getByText('Active: Non-Aggression Pact')).toBeVisible();
  await expect(modal.getByText('Active: Trade Agreement')).toBeVisible();
  await modal.getByRole('button', { name: 'Break Trade Agreement (-5 standing)' }).click();
  await expect(modal.getByText('Treaty broken. Standing -5.')).toBeVisible();
  await expect(modal.getByText('Active: Trade Agreement')).toHaveCount(0);
  await expect(modal.getByText('Active: Non-Aggression Pact')).toBeVisible();
});

test('AI treaty offer opens a blocking dialog and resolves accept', async ({ request, page }) => {
  await seedTestGalaxy(request);
  const stateResponse = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer: 1 },
  });
  const baseState = await stateResponse.json();
  const pausedState = {
    ...baseState,
    pendingTreatyOffers: [
      {
        id: 42,
        proposerId: 2,
        proposerName: 'Player 2',
        treatyType: 'non_aggression',
        cancelsAttacks: true,
        attackOrdersToCancel: 1,
      },
    ],
  };

  await page.route('**/api/get_player_game_data', async (route) => {
    await route.fulfill({ json: pausedState });
  });
  let resolvePayload: unknown;
  await page.route('**/api/resolve_treaty_offer', async (route) => {
    resolvePayload = route.request().postDataJSON();
    await route.fulfill({ json: { ...baseState, pendingTreatyOffers: [] } });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);

  const dialog = page.getByRole('alertdialog', { name: 'Diplomatic proposal' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Non-Aggression Pact');
  await expect(dialog).toContainText('cancel all your attack orders against Player 2');
  await dialog.getByRole('button', { name: 'Cancel Attacks & Accept' }).click();
  await expect(dialog).toBeHidden();
  expect(resolvePayload).toEqual({ currentPlayer: 1, offerId: 42, accept: true });
});
