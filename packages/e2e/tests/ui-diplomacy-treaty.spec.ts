import {
  test,
  expect,
  seedTestGalaxy,
  seedWithOpts,
  apiBaseUrl,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import { counterOfferAcceptanceProbability } from '@mooo/shared';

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
  await modal.locator('.offer-card select').selectOption('mutual_defense');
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
  const tradeSection = modal.locator('.treaty-active').filter({ hasText: 'Trade Agreement' });
  await expect(tradeSection).toContainText('+0.0 credits/turn');
  await expect(tradeSection).toContainText('+4.5 credits/turn');
  await expect(tradeSection).toContainText('Total: +4.5 credits/turn');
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
  let tradeBroken = false;
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].treaty = 'non_aggression';
    body.diplomaticStates[0].tradeActive = !tradeBroken;
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/break_treaty', async (route) => {
    expect(route.request().postDataJSON().treatyType).toBe('trade');
    tradeBroken = true;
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

test('main treaty break sends explicit treaty type', async ({ request, page }) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].treaty = 'non_aggression';
    body.diplomaticStates[0].tradeActive = false;
    await route.fulfill({ response, json: body });
  });
  let breakPayload: any;
  await page.route('**/api/break_treaty', async (route) => {
    breakPayload = route.request().postDataJSON();
    await route.fulfill({ json: { message: 'Treaty broken.', penalty: -15 } });
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();
  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  await modal.getByRole('button', { name: 'Break Treaty (-15 standing)' }).click();
  expect(breakPayload).toEqual({
    currentPlayer: 1,
    opponentId: 2,
    treatyType: 'non_aggression',
  });
});

test('offer card defaults to gift and offers tribute', async ({ request, page }) => {
  await seedTestGalaxy(request);
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();
  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  const actionSelect = modal.locator('.offer-card.player .offer-treaty-row select');
  await expect(actionSelect).toHaveValue('gift');
  await expect(actionSelect.locator('option').filter({ hasText: 'Gift (no treaty)' })).toHaveCount(
    1
  );
  await expect(actionSelect.locator('option').filter({ hasText: 'Tribute' })).toHaveCount(1);
  await actionSelect.selectOption('tribute');
  await expect(modal.getByRole('button', { name: 'Offer Tribute' })).toBeVisible();
});

test('cooldown banner disables blocked treaty options but keeps sweetener editing', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  let breakCounter = 0;
  let declinedOffer = false;
  await page.route('**/api/offer_treaty', async (route) => {
    const payload = route.request().postDataJSON();
    if (payload.treatyType === 'non_aggression' && breakCounter === 0) {
      breakCounter++;
      declinedOffer = true;
      await route.fulfill({
        json: {
          message: 'Non-aggression Pact treaty offer declined.',
          accepted: false,
          treatyType: 'non_aggression',
          standingDelta: 0,
        },
      });
      return;
    }
    await route.continue();
  });
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (declinedOffer && body.diplomaticStates?.length) {
      const player = Object.values(body.players.player as Record<string, { turn?: number }>)[0];
      body.diplomaticStates[0].lastProposalTurn = (player?.turn ?? body.turn ?? 0) + 1;
    }
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/send_gift', async (route) => {
    await route.fulfill({ json: { message: 'Gift sent.', standingDelta: 5 } });
  });
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();
  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  const card = modal.locator('.offer-card.player');
  const actionSelect = card.locator('.offer-treaty-row select');
  await actionSelect.selectOption('non_aggression');
  await expect(modal.locator('.cooldown-banner')).toHaveCount(0);
  await card.getByRole('button', { name: 'Propose Treaty' }).click();

  await expect(modal.locator('.cooldown-banner')).toBeVisible();
  await expect(modal.locator('.cooldown-banner')).toContainText('Treaty cooldown active');
  await expect(modal.locator('.cooldown-banner')).not.toContainText('lift the cooldown');
  await expect(card.getByLabel(/Your credits/)).toBeEnabled();
  await expect(actionSelect.locator('option[value="non_aggression"]')).toBeDisabled();
  await expect(actionSelect.locator('option[value="war"]')).toBeEnabled();

  await actionSelect.selectOption('gift');
  await expect(card.locator('.offer-treaty-row select')).toHaveValue('gift');
  await expect(actionSelect.locator('option[value="alliance"]')).toBeDisabled();

  await card.getByLabel(/Your credits/).fill('50');
  await card.getByRole('button', { name: 'Send Gift' }).click();
  await expect(modal.getByText('Gift sent!', { exact: false })).toBeVisible();
  await expect(modal.locator('.cooldown-banner')).toBeVisible();
  await expect(actionSelect.locator('option[value="alliance"]')).toBeDisabled();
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
        informational: false,
        cancelsAttacks: true,
        attackOrdersToCancel: 1,
        sweeteners: { credits: 50, techIds: [], planetIds: [] },
        sweetenerValue: 4,
        recipientStanding: 6,
        proposerStanding: 6,
        standingGap: 4,
        proposerAssets: { credits: 500, techs: [], planets: [], recipientIncome: 100 },
        playerAssets: { credits: 200, techs: [], planets: [], recipientIncome: 50 },
        counterAttempted: false,
        canCounter: true,
        counterTreatyOptions: ['non_aggression', 'mutual_defense', 'alliance'],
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
  await expect(dialog).toContainText('cancel all 1 of your attack orders against');
  await dialog.getByRole('button', { name: 'Cancel Attacks & Accept' }).click();
  await expect(dialog).toBeHidden();
  expect(resolvePayload).toEqual({ currentPlayer: 1, offerId: 42, action: 'accept' });
});

test('AI war declaration dialog is informational and acknowledges', async ({ request, page }) => {
  await seedTestGalaxy(request);
  const stateResponse = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer: 1 },
  });
  const baseState = await stateResponse.json();
  const pausedState = {
    ...baseState,
    pendingTreatyOffers: [
      {
        id: 43,
        proposerId: 2,
        proposerName: 'Player 2',
        treatyType: 'war',
        informational: true,
        cancelsAttacks: false,
        attackOrdersToCancel: 0,
        sweeteners: { credits: 0, techIds: [], planetIds: [] },
        sweetenerValue: 0,
        recipientStanding: 0,
        proposerStanding: 0,
        standingGap: 0,
        proposerAssets: { credits: 0, techs: [], planets: [], recipientIncome: 0 },
        playerAssets: { credits: 0, techs: [], planets: [], recipientIncome: 0 },
        counterAttempted: false,
        canCounter: false,
        counterTreatyOptions: [],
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

  const dialog = page.getByRole('alertdialog', { name: 'War declaration' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('has declared war on you');
  await expect(dialog.getByRole('button', { name: 'Decline' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Counter Offer' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(dialog).toBeHidden();
  expect(resolvePayload).toEqual({ currentPlayer: 1, offerId: 43, action: 'acknowledge' });
});

test('player can counter an AI offer with a different treaty and sweeteners', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  const stateResponse = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer: 1 },
  });
  const baseState = await stateResponse.json();
  const pausedState = {
    ...baseState,
    pendingTreatyOffers: [
      {
        id: 44,
        proposerId: 2,
        proposerName: 'Player 2',
        treatyType: 'non_aggression',
        informational: false,
        cancelsAttacks: true,
        attackOrdersToCancel: 1,
        sweeteners: { credits: 50, techIds: [], planetIds: [] },
        sweetenerValue: 1,
        recipientStanding: 8,
        proposerStanding: 8,
        proposerThresholdFactor: 0.5,
        standingGap: 2,
        proposerAssets: {
          credits: 500,
          techs: [{ id: 7, name: 'Fusion', cost: 100, standingValue: 5 }],
          planets: [{ id: 9, name: 'Mars', population: 2, standingValue: 10 }],
          recipientIncome: 100,
        },
        playerAssets: {
          credits: 300,
          techs: [{ id: 8, name: 'Laser', cost: 80, standingValue: 4 }],
          planets: [{ id: 10, name: 'Venus', population: 1, standingValue: 5 }],
          recipientIncome: 50,
        },
        counterAttempted: false,
        canCounter: true,
        counterTreatyOptions: ['non_aggression', 'mutual_defense', 'alliance'],
      },
    ],
  };

  await page.route('**/api/get_player_game_data', async (route) => {
    await route.fulfill({ json: pausedState });
  });
  let resolvePayload: any;
  await page.route('**/api/resolve_treaty_offer', async (route) => {
    resolvePayload = route.request().postDataJSON();
    await route.fulfill({ json: { ...baseState, pendingTreatyOffers: [] } });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  const dialog = page.getByRole('alertdialog', { name: 'Diplomatic proposal' });
  await dialog.getByRole('button', { name: 'Counter Offer' }).click();
  await expect(dialog.locator('.counter-summary')).toContainText('AI acceptance chance: 50%');
  await dialog.locator('select').selectOption('mutual_defense');
  await dialog.getByLabel(/Offered credits/).fill('250');
  await dialog.locator('.player-section').getByRole('checkbox', { name: /Laser/ }).check();
  await expect(dialog.locator('.counter-summary')).toContainText('AI acceptance chance: 80%');
  await dialog.getByLabel(/Requested credits/).fill('100');
  await dialog.getByLabel(/Offered credits/).fill('50');
  await dialog
    .locator('.requested-section')
    .getByRole('checkbox', { name: /Fusion/ })
    .check();
  await dialog.locator('.requested-section').getByRole('checkbox', { name: /Mars/ }).check();
  await dialog.locator('.player-section').getByRole('checkbox', { name: /Venus/ }).check();
  await expect(dialog).toContainText('Requested compensation:');
  await expect(dialog).toContainText('Offered compensation:');
  const chance = counterOfferAcceptanceProbability(
    'non_aggression',
    'mutual_defense',
    1,
    17,
    11,
    0.5
  );
  await expect(dialog.locator('.counter-summary')).toContainText(
    `AI acceptance chance: ${Math.round(chance * 100)}%`
  );
  await dialog.getByRole('button', { name: 'Send Counter-Offer' }).click();
  await expect(dialog).toBeHidden();
  expect(resolvePayload).toEqual({
    currentPlayer: 1,
    offerId: 44,
    action: 'counter',
    counter: {
      treatyType: 'mutual_defense',
      sweeteners: { credits: 100, techIds: [7], planetIds: [9] },
      playerSweeteners: { credits: 50, techIds: [8], planetIds: [10] },
    },
  });
});

test('player-initiated offer shows AI counter-offer and accepts it at 100%', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  await page.route('**/api/get_player_game_data', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.diplomaticStates[0].standing = -2;
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/treaty_negotiation_context', async (route) => {
    await route.fulfill({
      json: {
        playerAssets: {
          credits: 500,
          techs: [{ id: 7, name: 'Fusion', cost: 100, standingValue: 5 }],
          planets: [{ id: 9, name: 'Mars', population: 2, standingValue: 30 }],
          recipientIncome: 100,
        },
        thresholdFactor: 0.5,
      },
    });
  });
  let offerPayload: any;
  await page.route('**/api/offer_treaty', async (route) => {
    offerPayload = route.request().postDataJSON();
    await route.fulfill({
      json: {
        message: 'Non-aggression Pact treaty offer declined.',
        accepted: false,
        treatyType: 'non_aggression',
        standingDelta: 0,
        counterOffer: {
          treatyType: 'non_aggression',
          requestedTreatyType: 'non_aggression',
          sweeteners: { credits: 350, techIds: [], planetIds: [] },
          additionalSweeteners: { credits: 250, techIds: [], planetIds: [] },
          value: 7,
          additionalValue: 5,
          targetAcceptanceChance: 0.95,
          guaranteed: true,
        },
      },
    });
  });
  let acceptPayload: any;
  await page.route('**/api/accept_treaty_counter_offer', async (route) => {
    acceptPayload = route.request().postDataJSON();
    await route.fulfill({
      json: {
        message: 'Non-aggression Pact treaty established! Standing +7.',
        accepted: true,
        treatyType: 'non_aggression',
        standingDelta: 7,
      },
    });
  });

  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.locator('header').getByRole('button', { name: 'Players' }).click();
  await page.getByRole('dialog', { name: 'Players' }).locator('.opponent').first().click();

  const modal = page.getByRole('dialog', { name: 'Diplomacy' });
  await expect(modal.getByText('Your offer')).toBeVisible();
  const offerCard = modal.locator('.offer-card.player');
  await offerCard.locator('select').selectOption('non_aggression');
  await expect(offerCard).toContainText('Acceptance chance: 1%');
  await offerCard.getByLabel(/Your credits/).fill('100');
  await offerCard.locator('.editor-check').filter({ hasText: 'Fusion' }).locator('input').check();
  await expect(offerCard).toContainText('Offer value: 7 standing');
  await expect(offerCard).toContainText('Acceptance chance: 50%');
  await offerCard.getByRole('button', { name: 'Propose Treaty' }).click();

  expect(offerPayload).toEqual({
    currentPlayer: 1,
    opponentId: 2,
    treatyType: 'non_aggression',
    sweeteners: { credits: 100, techIds: [7], planetIds: [] },
  });

  const counterCard = modal.locator('.offer-card.opponent');
  await expect(counterCard).toContainText('AI counter-offer');
  await expect(counterCard).toContainText('What else to add to your offer:');
  await expect(counterCard).toContainText('guaranteed (100%)');
  await counterCard.getByRole('button', { name: 'Accept Counter-Offer' }).click();
  await expect(modal).toContainText('Non-Aggression Pact established!', { exact: false });

  expect(acceptPayload).toEqual({
    currentPlayer: 1,
    opponentId: 2,
    treatyType: 'non_aggression',
    sweeteners: { credits: 350, techIds: [], planetIds: [] },
  });
});
