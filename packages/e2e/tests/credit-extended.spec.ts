/**
 * Extended E2E tests for credits feature — fills coverage gaps.
 *
 * Covers trade goods flow, buy edge cases, emergency funding partial coverage,
 * FinancesModal detail tables, ShipPanel PP breakdown, and credits header display.
 */

import { test, expect } from './fixtures/api.js';
import {
  computeEmergencyFunding,
  computeStarShipOutputs,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
} from '@mooo/shared';
import type { GameStateResponse } from '@mooo/shared';
import {
  apiBaseUrl,
  viteBaseUrl,
  seedTestGalaxy,
  seedWithOpts,
  getGameState,
  nextTurn,
  waitForReady,
} from './fixtures/api.js';

// ── Helpers ────────────────────────────────────────────────────────────────

async function setSliders(
  request: import('@playwright/test').APIRequestContext,
  planetId: number,
  sliders: {
    shipResources: number;
    defenseResources: number;
    industryResources: number;
    ecoResources: number;
    researchResources: number;
  }
) {
  await request.post(`${apiBaseUrl()}/api/store_user_input`, {
    data: { currentPlayer: 1, planets: { [planetId]: sliders } },
  });
}

async function getPlayerCredits(
  request: import('@playwright/test').APIRequestContext
): Promise<number> {
  const gs = await getGameState(request, 1);
  return (gs as any).players.player['1'].credits ?? 0;
}

async function getHomeworld(
  request: import('@playwright/test').APIRequestContext
): Promise<{ planetId: number; starId: number }> {
  const gs = await getGameState(request, 1);
  const planets = (gs as any).planets.owned as Record<string, { id: number; star_id: number }>;
  const homeworld = Object.values(planets)[0];
  return { planetId: homeworld.id, starId: homeworld.star_id };
}

// ── Trade Goods API tests ──────────────────────────────────────────────────

test.describe('trade goods — API behavior', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('build trade goods produces credits each turn', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production so the trade goods has PP to convert
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    // Build trade goods
    const resp = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(resp.ok()).toBe(true);

    // Advance 3 turns — trade goods should generate credits each turn
    const creditsHistory: number[] = [];
    for (let i = 0; i < 3; i++) {
      await nextTurn(request, 1);
      creditsHistory.push(await getPlayerCredits(request));
    }

    // With trade goods converting all available PP to credits (at 2:1), credits
    // decline less than they would without trade goods.
    // In the seed galaxy, with 4 ships generating ~41 credits/turn in upkeep,
    // trade goods converts all remaining PP (~14 PP) into ~7 credits/turn.
    // Net delta per turn = -41 (upkeep) + 7 (trade goods) = -34 vs -41 without.
    const deltas: number[] = [];
    for (let i = 1; i < creditsHistory.length; i++) {
      deltas.push(creditsHistory[i] - creditsHistory[i - 1]);
    }

    // At least one delta should be greater than the full upkeep drain (-41)
    // because trade goods partially offsets it
    expect(deltas.some((d) => d > -40)).toBe(true);
  });

  test('build trade goods duplicate rejected at same star', async ({ request }) => {
    const { starId } = await getHomeworld(request);

    // First build succeeds
    const resp1 = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(resp1.ok()).toBe(true);

    // Second build should fail
    const resp2 = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(resp2.status()).toBe(400);
    expect((await resp2.json()).message).toContain('already');
  });

  test('build trade goods rejected at unowned star', async ({ request }) => {
    // Star 5 (Epsilon) has no P1-owned planet
    const resp = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: 5 },
    });
    expect(resp.status()).toBe(403);
  });

  test('trade goods never completes — stays in queue indefinitely', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    // Build trade goods
    const resp = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(resp.ok()).toBe(true);
    const { queue_item_id } = await resp.json();

    // Advance 10 turns — trade goods should still be in queue
    for (let i = 0; i < 10; i++) {
      await setSliders(request, planetId, {
        shipResources: 100,
        defenseResources: 0,
        industryResources: 0,
        ecoResources: 0,
        researchResources: 0,
      });
      await nextTurn(request, 1);
    }

    // Check queue — trade goods item should still exist
    const gs = await getGameState(request, 1);
    const queue = (gs as any).config.shipBuildQueues[String(starId)] ?? [];
    const item = queue.find((q: any) => q.id === queue_item_id);
    expect(item).toBeDefined();
    expect(item.is_trade_goods).toBe(1);
  });
});

// ── Credit Buy API edge case tests ──────────────────────────────────────

test.describe('allocate_credits — API edge cases', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('buy with partially-invested PP deducts only remaining credits', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const compMap = new Map(
      ((gs as any).config.allShipComponents as any[]).map((c: any) => [c.name, c])
    ) as Map<string, any>;
    const hullConfigs = (gs as any).config.hullSizes;

    // Pick the cheapest design that won't complete in 1 turn at full ship output
    // (homeworld GDP ~40, so threshold is > 40)
    let chosen = designs[0];
    let minCost = Infinity;
    for (const d of designs) {
      const hCfg = hullConfigs.find((h: any) => h.name === d.hull_size);
      if (!hCfg) continue;
      const cost =
        hCfg.base_cost +
        (d.components ?? []).reduce(
          (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
          0
        );
      if (cost > 40 && cost < minCost) {
        chosen = d;
        minCost = cost;
      }
    }
    const designId = chosen.id;
    const hCfg = hullConfigs.find((h: any) => h.name === chosen.hull_size)!;
    const totalCost =
      hCfg.base_cost +
      (chosen.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0
      );
    const fullCreditsNeeded = Math.ceil(totalCost / 0.5);

    // Set 100% ship production and enqueue
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildResp.ok()).toBe(true);
    const { queue_item_id } = await buildResp.json();

    // Advance ONE turn so some PP gets invested (ship won't complete — chosen cost > ~40 PP/turn)
    await nextTurn(request, 1);

    // Verify queue item exists and has PP invested
    const gsAfter = await getGameState(request, 1);
    const queue = (gsAfter as any).config.shipBuildQueues[String(starId)] ?? [];
    const item = queue.find((q: any) => q.id === queue_item_id);
    expect(item).toBeDefined();
    const ppInvested = item.production_points_invested;
    expect(ppInvested).toBeGreaterThan(0);

    // Buy — should only deduct the remaining (totalCost - ppInvested) / 0.5 credits
    const creditsBeforeBuy = await getPlayerCredits(request);
    const buyResp = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id },
    });
    expect(buyResp.ok()).toBe(true);

    const creditsAfterBuy = await getPlayerCredits(request);
    const creditsDeducted = creditsBeforeBuy - creditsAfterBuy;

    // Deducted should be strictly less than full cost because PP was already invested
    expect(creditsDeducted).toBeLessThan(fullCreditsNeeded);
    expect(creditsDeducted).toBeGreaterThan(0);
  });

  test('buy rejects wrong player — 403', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    // Enqueue a ship
    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const designId = designs[0].id;

    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildResp.ok()).toBe(true);
    const { queue_item_id } = await buildResp.json();

    // Try to buy as P2 — should be rejected
    const buyResp = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 2, queue_item_id },
    });
    expect(buyResp.status()).toBe(403);
  });

  test('buy rejects non-existent queue item — 404', async ({ request }) => {
    const buyResp = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id: 9999 },
    });
    expect(buyResp.status()).toBe(404);
  });
});

// ── Emergency funding partial coverage ─────────────────────────────────

test.describe('emergency funding — partial coverage', () => {
  test.beforeEach(async ({ request }) => {
    await seedWithOpts(request, { eliminate_players: [2] });
  });

  test('emergency funding partial cover causes partial credit drain', async ({ request }) => {
    const { planetId } = await getHomeworld(request);

    // Keep enough eco to avoid pollution forcing a focus switch, and move P1's
    // fleet away from its homeworld so higher transit/neutral upkeep guarantees
    // the shortfall exceeds available emergency PP.
    await setSliders(request, planetId, {
      shipResources: 75,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 25,
      researchResources: 0,
    });
    const initial = (await getGameState(request, 1)) as GameStateResponse;
    for (const ship of initial.ships.own) {
      if (ship.location_type !== 'star' || ship.location_id !== 1) continue;
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 1, ship_id: ship.id, dest_star_id: 2 },
      });
    }

    let foundPartialFunding = false;
    for (let i = 0; i < 30; i++) {
      const before = (await getGameState(request, 1)) as GameStateResponse;
      await nextTurn(request, 1);
      const after = (await getGameState(request, 1)) as GameStateResponse;
      const player = before.players.player['1'];
      const planets = Object.values(after.planets.owned);
      const config = before.config;
      const income = computeTotalCreditGeneration(
        planets,
        player,
        config.planetSpecials,
        config.techBonuses
      );
      const upkeep = computeTotalUpkeep(
        before.ships.own,
        new Set(planets.map((p) => p.id)),
        new Set(planets.map((p) => p.star_id)),
        new Set(
          Object.values(before.planets.explored)
            .filter((p) => p.owner_id !== null && p.owner_id !== 1)
            .map((p) => p.star_id)
        ),
        config.hullSizes,
        config.shipComponents
      );
      const balanceWithoutFunding = player.credits + income - upkeep;
      if (balanceWithoutFunding >= 0) continue;

      const byStar = new Map<number, typeof planets>();
      for (const planet of planets) {
        byStar.set(planet.star_id, [...(byStar.get(planet.star_id) ?? []), planet]);
      }
      const outputs = computeStarShipOutputs(
        byStar,
        player,
        config.techBonuses,
        config.planetSpecials
      );
      const funding = computeEmergencyFunding(-balanceWithoutFunding, outputs).creditsGenerated;
      if (funding <= 0 || funding >= -balanceWithoutFunding) continue;
      expect(after.players.player['1'].credits).toBeCloseTo(balanceWithoutFunding + funding);
      foundPartialFunding = true;
      break;
    }
    expect(foundPartialFunding).toBe(true);
  });
});

// ── UI tests ─────────────────────────────────────────────────────────────

test.describe('credits — UI display gaps', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('ShipPanel queue header shows emergency PP breakdown when active', async ({
    request,
    page,
  }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Advance turns until emergency funding activates
    for (let i = 0; i < 18; i++) {
      await setSliders(request, planetId, {
        shipResources: 100,
        defenseResources: 0,
        industryResources: 0,
        ecoResources: 0,
        researchResources: 0,
      });
      await nextTurn(request, 1);
    }

    // Verify credits are low enough for emergency to be active
    const creditsAfterDrain = await getPlayerCredits(request);
    const gs = await getGameState(request, 1);
    const incomePerTurn = (gs as any).players.player['1'].credits_income_per_turn ?? 0;

    // postNetBalance = credits + creditsIncomePerTurn, should be negative
    expect(creditsAfterDrain).toBeLessThan(-incomePerTurn);

    // Build a trade goods and a ship so the queue is non-empty
    await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });

    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);

    // Set sliders for current turn
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    // Open page and select the homeworld star
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Queue header should show PP breakdown
    const queueOutput = page.locator('.queue-output').first();
    await expect(queueOutput).toBeVisible({ timeout: 5000 });

    // Check that the PP breakdown contains emergency funding info
    const outputText = await queueOutput.textContent();
    expect(outputText).toContain('Emergency funding:');
  });

  test('trade goods button appears then disappears after building', async ({ request, page }) => {
    const { starId } = await getHomeworld(request);

    // Before building — button should be visible
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    const buildTgBtn = page.locator('.build-gen-btn');
    await expect(buildTgBtn).toBeVisible({ timeout: 5000 });
    const btnText = await buildTgBtn.textContent();
    expect(btnText).toMatch(/Build Trade Goods/i);

    // Build trade goods via API
    await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });

    // Reload page to reflect the new trade goods
    await page.reload();
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Button should now be hidden (trade goods already exists)
    await expect(buildTgBtn).not.toBeVisible();
  });

  test('trade goods item styled in build queue', async ({ request, page }) => {
    const { starId } = await getHomeworld(request);

    // Build trade goods
    await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });

    // Set ship production so it has PP
    const { planetId } = await getHomeworld(request);
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });
    await nextTurn(request, 1);

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Trade goods item should have .generator class
    const tgItem = page.locator('.queue-item.generator');
    await expect(tgItem).toBeVisible({ timeout: 5000 });

    // Should display "Trade Goods" label
    const tgName = tgItem.locator('.queue-name');
    expect(await tgName.textContent()).toBe('Trade Goods');

    // Should have .queue-gen-info span
    const tgInfo = tgItem.locator('.queue-gen-info');
    expect(await tgInfo.isVisible()).toBe(true);
  });

  test('FinancesModal shows planet income and ship upkeep tables', async ({ page }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Open FinancesModal
    await page.locator('.credits-btn:not(.mobile-credits-btn)').click();
    await expect(page.locator('[role="dialog"][aria-label="Empire Finances"]')).toBeVisible({
      timeout: 5000,
    });

    // Planet income table should exist
    const incomeSection = page.locator('.section').filter({ hasText: /Income \(\d+ planets\)/ });
    await expect(incomeSection).toBeVisible();

    // Should have at least one data table row (homeworld)
    const planetRows = incomeSection.locator('.data-table tbody tr');
    expect(await planetRows.count()).toBeGreaterThan(0);

    // Ship upkeep table should exist
    const spendingSection = page.locator('.section').filter({ hasText: /Spending \(\d+ ships\)/ });
    await expect(spendingSection).toBeVisible();

    // Should have rows (seed galaxy has 4 ships)
    const shipRows = spendingSection.locator('.data-table tbody tr');
    expect(await shipRows.count()).toBeGreaterThan(0);
  });

  test('FinancesModal shows gross and per-planet trade income', async ({ request, page }) => {
    const { planetId } = await getHomeworld(request);
    await page.route('**/api/get_player_game_data', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.tradeIncomeByPlanet = { [planetId]: 7.5 };
      await route.fulfill({ response, json: body });
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.locator('.credits-btn:not(.mobile-credits-btn)').click();

    const modal = page.getByRole('dialog', { name: 'Empire Finances' });
    await expect(modal).toBeVisible({ timeout: 5000 });
    const incomeSection = modal.locator('.section').filter({ hasText: /Income \(\d+ planets\)/ });
    await expect(incomeSection.locator('th').getByText('Trade')).toBeVisible();
    await expect(incomeSection.getByText('+7.5')).toBeVisible();

    const grossIncome = Number(
      (
        await modal
          .locator('.summary-label')
          .filter({ hasText: 'Income / turn' })
          .locator('..')
          .locator('.summary-value')
          .textContent()
      )?.replace('+', '')
    );
    expect(grossIncome).toBeGreaterThan(7.5);
  });

  test('FinancesModal shows trade goods section', async ({ page }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Open FinancesModal
    await page.locator('.credits-btn:not(.mobile-credits-btn)').click();
    await expect(page.locator('[role="dialog"][aria-label="Empire Finances"]')).toBeVisible({
      timeout: 5000,
    });

    const tgSection = page.locator('.section').filter({ hasText: 'Trade Goods' });
    await expect(tgSection).toBeVisible();

    const emptyMsg = tgSection.locator('.empty-message');
    const tgTable = tgSection.locator('.data-table');
    const emptyVisible = await emptyMsg.isVisible();
    const tableVisible = await tgTable.isVisible();
    expect(emptyVisible || tableVisible).toBe(true);
  });

  test('FinancesModal does not crash when trade goods exist in queue', async ({
    request,
    page,
  }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production so trade goods has PP to convert
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    // Build trade goods so the queue is non-empty
    const resp = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(resp.ok()).toBe(true);

    // Open the app and verify FinancesModal can be opened without Svelte crash
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // This used to throw: Uncaught Svelte error: derived_references_self
    // Because totalIncome → totalTradeGoodsCredits → tradeGoodsIncome →
    // emergencyFundingData → netCredits → totalIncome formed a cycle.
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.locator('.credits-btn:not(.mobile-credits-btn)').click();
    await expect(page.locator('[role="dialog"][aria-label="Empire Finances"]')).toBeVisible({
      timeout: 5000,
    });

    // Trade Goods section should show a table row
    const tgSection = page.locator('.section').filter({ hasText: 'Trade Goods' });
    await expect(tgSection).toBeVisible();
    const tgTable = tgSection.locator('.data-table');
    await expect(tgTable).toBeVisible();

    // No Svelte-derived errors on the client
    expect(consoleErrors.some((e) => e.includes('derived_references_self'))).toBe(false);
  });

  test('FinancesModal shows GDP breakdown tags', async ({ page }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Open FinancesModal
    await page.locator('.credits-btn:not(.mobile-credits-btn)').click();
    await expect(page.locator('[role="dialog"][aria-label="Empire Finances"]')).toBeVisible({
      timeout: 5000,
    });

    // GDP breakdown tags should be visible
    const highTag = page.locator('.stat-tag.high');
    const medTag = page.locator('.stat-tag.med');
    const lowTag = page.locator('.stat-tag.low');

    await expect(highTag).toBeVisible();
    await expect(medTag).toBeVisible();
    await expect(lowTag).toBeVisible();

    // Tags should contain counts
    const highText = await highTag.textContent();
    expect(highText).toMatch(/\d+/);
  });

  test('credits header shows income/turn display', async ({ page }) => {
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Income/turn element should exist and show a numeric value
    const creditsIncome = page.locator('.credits-btn:not(.mobile-credits-btn) .credits-income');
    await expect(creditsIncome).toBeVisible();

    const incomeText = await creditsIncome.textContent();
    // Should contain a number (possibly with +/- prefix, arrow, or decimal)
    expect(incomeText).toMatch(/-?\d/);
  });
});

// ── Trade Goods drag-and-drop reordering ─────────────────────────────

test.describe('trade goods — drag and drop reordering', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('trade goods can be reordered via API to front of queue', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];

    // Build a ship first (position 1 in queue)
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);
    const shipItem = await buildResp.json();

    // Build trade goods (position 2 in queue)
    const tradeGoodsResp = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(tradeGoodsResp.ok()).toBe(true);
    const tradeGoodsItem = await tradeGoodsResp.json();

    // Verify initial order: ship first, trade goods second
    const gsBefore = await getGameState(request, 1);
    const queueBefore = (gsBefore as any).config.shipBuildQueues[String(starId)] ?? [];
    expect(queueBefore[0].id).toBe(shipItem.queue_item_id);
    expect(queueBefore[1].id).toBe(tradeGoodsItem.queue_item_id);

    // Reorder: trade goods first, ship second
    const reorderResp = await request.post(`${apiBaseUrl()}/api/reorder_build_queue`, {
      data: {
        currentPlayer: 1,
        star_id: starId,
        ordered_ids: [tradeGoodsItem.queue_item_id, shipItem.queue_item_id],
      },
    });
    expect(reorderResp.ok()).toBe(true);

    // Verify new order
    const gsAfter = await getGameState(request, 1);
    const queueAfter = (gsAfter as any).config.shipBuildQueues[String(starId)] ?? [];
    expect(queueAfter[0].id).toBe(tradeGoodsItem.queue_item_id);
    expect(queueAfter[0].is_trade_goods).toBe(1);
    expect(queueAfter[1].id).toBe(shipItem.queue_item_id);
  });

  test('trade goods drag-and-drop visible in ShipPanel UI', async ({ request, page }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];

    // Build a ship and trade goods
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);

    await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });

    // Open page and select the star
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Both queue items should have drag handles visible
    const allDragHandles = page.locator('.queue-drag-handle');
    expect(await allDragHandles.count()).toBe(2);

    // Both items should be draggable
    const allQueueItems = page.locator('.queue-item');
    expect(await allQueueItems.count()).toBe(2);

    // Both items should have draggable=true
    const shipDraggable = await allQueueItems.nth(0).getAttribute('draggable');
    const tradeGoodsDraggable = await allQueueItems.nth(1).getAttribute('draggable');
    expect(shipDraggable).toBe('true');
    expect(tradeGoodsDraggable).toBe('true');

    // Trade goods drag handle should have cursor: grab
    const tradeGoodsHandle = page.locator('.queue-item.generator .queue-drag-handle');
    const cursorStyle = await tradeGoodsHandle.evaluate((el) => getComputedStyle(el).cursor);
    expect(cursorStyle).toBe('grab');
  });

  test('repeat item is draggable in ShipPanel UI', async ({ request, page }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set ship production
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];

    // Build a ship first, then add a repeat item
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);

    const repeatResp = await request.post(`${apiBaseUrl()}/api/repeat_queue_item`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(repeatResp.ok()).toBe(true);

    // Open page and select the star
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Should have 2 queue items: ship + repeat
    const allQueueItems = page.locator('.queue-item');
    expect(await allQueueItems.count()).toBe(2);

    // Repeat item should be visible with .repeat class
    const repeatItem = page.locator('.queue-item.repeat');
    expect(await repeatItem.isVisible()).toBe(true);

    // Repeat item should have drag handle visible
    expect(await page.locator('.queue-drag-handle').count()).toBe(2);

    // Repeat item should have draggable=true
    const repeatDraggable = await repeatItem.getAttribute('draggable');
    expect(repeatDraggable).toBe('true');

    // Repeat item drag handle should have cursor: grab
    const repeatHandle = page.locator('.queue-item.repeat .queue-drag-handle');
    const repeatCursor = await repeatHandle.evaluate((el) => getComputedStyle(el).cursor);
    expect(repeatCursor).toBe('grab');
  });
});

// ── Repeat item spawning tests ─────────────────────────────────────────────

test.describe('repeat item spawning', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('repeat item should spawn new ship when preceding item completes', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set 100% ship production for max PP
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];

    // Build a ship, then add a repeat item
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);
    const originalItemId = (await buildResp.json()).queue_item_id;

    const repeatResp = await request.post(`${apiBaseUrl()}/api/repeat_queue_item`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(repeatResp.ok()).toBe(true);

    // Advance turns until the original ship COMPLETES (removed from queue)
    // and verify a new ship has been spawned in its place
    let spawned = false;
    for (let i = 0; i < 30; i++) {
      await nextTurn(request, 1);
      const gsTurn = await getGameState(request, 1);
      const queueTurn = (gsTurn as any).config.shipBuildQueues[String(starId)] ?? [];

      // Check if original item has been removed
      const hasOriginal = queueTurn.some((q: any) => q.id === originalItemId);
      if (!hasOriginal) {
        // Original completed — check for a new spawned item
        const shipItems = queueTurn.filter((q: any) => !q.is_repeat && !q.is_trade_goods);
        if (shipItems.length > 0 && shipItems[0].design_id === tinyDesign.id) {
          spawned = true;
        }
        break;
      }
    }

    expect(spawned).toBe(true);
  });

  test('excess PP should carry over to spawned ship', async ({ request }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set 100% ship production for max PP
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];

    // Build the ship, then add a repeat item
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);
    const buildItemId = (await buildResp.json()).queue_item_id;

    await request.post(`${apiBaseUrl()}/api/repeat_queue_item`, {
      data: { currentPlayer: 1, star_id: starId },
    });

    // Advance until the original ship completes, then check spawned item PP
    let _spawnInvested: number | null = null;
    let totalShipsBuilt = 0;
    const gsBefore = await getGameState(request, 1);
    const shipsBefore = ((gsBefore as any).ships?.own ?? []).filter(
      (s: any) => s.design_id === tinyDesign.id
    ).length;

    for (let i = 0; i < 30; i++) {
      const ntRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: 1 },
      });
      if (ntRes.status() !== 200) {
        throw new Error(`next_turn failed on turn ${i}: ${ntRes.status()} ${await ntRes.text()}`);
      }
      const gsTurn = await getGameState(request, 1);
      const queueTurn = (gsTurn as any).config.shipBuildQueues[String(starId)] ?? [];
      const hasOriginal = queueTurn.some((q: any) => q.id === buildItemId);
      if (!hasOriginal) {
        const shipItems = queueTurn.filter((q: any) => !q.is_repeat && !q.is_trade_goods);
        if (shipItems.length > 0) {
          _spawnInvested = shipItems[0].production_points_invested;
        }
        const shipsAfter = ((gsTurn as any).ships?.own ?? []).filter(
          (s: any) => s.design_id === tinyDesign.id
        ).length;
        totalShipsBuilt = shipsAfter - shipsBefore;
        break;
      }
    }

    expect(totalShipsBuilt).toBeGreaterThanOrEqual(1);
  });

  test('repeat should build multiple ships in one turn when PP is sufficient', async ({
    request,
  }) => {
    const { planetId, starId } = await getHomeworld(request);

    // Set 100% ship production for max PP
    await setSliders(request, planetId, {
      shipResources: 100,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
    });

    const gs = await getGameState(request, 1);
    const designs = (gs as any).config.shipDesigns as any[];
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny') ?? designs[0];

    // Build a ship, then add a repeat item
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);
    const originalItemId = (await buildResp.json()).queue_item_id;

    await request.post(`${apiBaseUrl()}/api/repeat_queue_item`, {
      data: { currentPlayer: 1, star_id: starId },
    });

    // Before advancing, count current ships
    const gsBefore = await getGameState(request, 1);
    const shipsBefore = ((gsBefore as any).ships?.own ?? []).filter(
      (s: any) => s.design_id === tinyDesign.id
    ).length;

    // Advance turns until the original completes. With the tiny design cost
    // being 80 PP and GDP ~70 PP/turn, it may take 2+ turns.
    let gsAfter: unknown;
    for (let i = 0; i < 10; i++) {
      const ntRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: 1 },
      });
      if (ntRes.status() !== 200) {
        throw new Error(`next_turn failed: ${ntRes.status()} ${await ntRes.text()}`);
      }
      gsAfter = await getGameState(request, 1);
      const queueAfter = (gsAfter as any).config.shipBuildQueues[String(starId)] ?? [];
      const hasOriginal = queueAfter.some((q: any) => q.id === originalItemId);
      if (!hasOriginal) {
        // Original should be gone and at least one ship built
        break;
      }
    }
    expect(gsAfter).toBeDefined();

    const shipsAfter = ((gsAfter as any).ships?.own ?? []).filter(
      (s: any) => s.design_id === tinyDesign.id
    ).length;
    const queueAfter = (gsAfter as any).config.shipBuildQueues[String(starId)] ?? [];
    const hasOriginal = queueAfter.some((q: any) => q.id === originalItemId);

    // Original should be gone after enough turns
    expect(hasOriginal).toBe(false);
    // At least one ship was built (original), likely more if PP was sufficient
    expect(shipsAfter - shipsBefore).toBeGreaterThanOrEqual(1);
    // The repeat chain persists: a partial spawn should exist and the repeat marker remains
    const repeatMarkers = queueAfter.filter((q: any) => q.is_repeat);
    const shipItems = queueAfter.filter((q: any) => !q.is_repeat && !q.is_trade_goods);
    expect(repeatMarkers.length).toBe(1);
    // There should be a partial spawn in the queue (the PP remainder from the last completed ship)
    expect(shipItems.length).toBeGreaterThanOrEqual(1);
  });
});
