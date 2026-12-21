/**
 * E2E tests for the buy button visibility in the ship production queue.
 *
 * The buy button appears when:
 * - playerCredits >= needed (credits needed to buy out remaining PP)
 * - needed > 0 (there's remaining PP to buy)
 * - The item is NOT a trade goods
 *
 * Tests verify the credit amounts via API to confirm the conditions.
 * UI tests verify the button appears/disappears in the browser.
 */

import { test, expect } from './fixtures/api.js';
import {
  apiBaseUrl,
  newGalaxy,
  nextTurn,
  getGameState,
  viteBaseUrl,
  seedTestGalaxy,
  waitForReady,
} from './fixtures/api.js';

test.describe('buy button visibility conditions', () => {
  test('buy button NOT visible when credits insufficient', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

    // Find a large design (expensive enough that 1000 starting credits won't cover it)
    const largeDesign = state.config.shipDesigns.find(
      (d: any) => d.hull_size === 'crucible' || d.hull_size === 'large'
    )!;
    const designId = largeDesign.id;

    const hullConfig = state.config.hullSizes.find((h: any) => h.name === largeDesign.hull_size)!;
    const compMap = new Map(state.config.allShipComponents.map((c: any) => [c.name, c])) as Map<
      string,
      any
    >;
    const totalCost =
      hullConfig.base_cost +
      (largeDesign.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0
      );
    const creditsNeeded = Math.ceil(totalCost / 0.5);

    // Enqueue ship
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildResp.ok()).toBe(true);
    const buildBody = await buildResp.json();
    const queueItemId = buildBody.queue_item_id;

    // Get current credits (should be 500, not enough for a large ship)
    const gs = await getGameState(request, 1);
    const credits = (gs as any).players.player['1'].credits ?? 0;

    // Credits insufficient for this expensive ship
    expect(credits).toBeLessThan(creditsNeeded);

    // Try to buy — should fail with insufficient credits
    const buyRes = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id: queueItemId },
    });
    expect(buyRes.status()).toBe(400);
    expect((await buyRes.json()).message).toContain('Insufficient credits');

    // Verify the queue item still exists with 0 credits_allocated
    const gsAfter = await getGameState(request, 1);
    const queue = (gsAfter as any).config.shipBuildQueues[String(starId)];
    const item = queue.find((q: any) => q.id === queueItemId);
    expect(item).toBeDefined();
    expect(item.credits_allocated ?? 0).toBe(0);
  });

  test('buy button VISIBLE and succeeds when credits are sufficient', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

    // Find cheapest design
    const tinyDesign = state.config.shipDesigns.find((d: any) => d.hull_size === 'tiny')!;
    const designId = tinyDesign.id;

    const hullConfig = state.config.hullSizes.find((h: any) => h.name === tinyDesign.hull_size)!;
    const compMap = new Map(state.config.allShipComponents.map((c: any) => [c.name, c])) as Map<
      string,
      any
    >;
    const totalCost =
      hullConfig.base_cost +
      (tinyDesign.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0
      );
    const creditsNeeded = Math.ceil(totalCost / 0.5);

    // Advance turns to accumulate credits
    let accumulated = 0;
    for (let i = 0; i < 30 && accumulated < creditsNeeded + 10; i++) {
      await nextTurn(request, 1);
      const gd = await getGameState(request, 1);
      accumulated = (gd as any).players.player['1'].credits ?? 0;
    }

    const gs = await getGameState(request, 1);
    const credits = (gs as any).players.player['1'].credits ?? 0;

    if (credits < creditsNeeded) {
      // Low-GDP planet, not enough credits — skip
      test.skip();
      return;
    }

    // Set ship production so queue can process
    const planets = Object.values(state.planets.owned as Record<string, any>).filter(
      (p: any) => p.star_id === starId
    );
    for (const p of planets) {
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planetId: p.id,
          sliders: {
            shipResources: 100,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 0,
            researchResources: 0,
          },
        },
      });
    }
    await nextTurn(request, 1);

    // Build a ship
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildResp.ok()).toBe(true);
    const buildBody = await buildResp.json();
    const queueItemId = buildBody.queue_item_id;

    // Verify: player has enough credits -> buy button condition is met
    const gsAfterBuild = await getGameState(request, 1);
    const creditsAfterBuild = (gsAfterBuild as any).players.player['1'].credits;
    const shipQueue = (gsAfterBuild as any).config.shipBuildQueues[String(starId)];
    const item = shipQueue.find((q: any) => q.id === queueItemId);
    expect(item).toBeDefined();
    const remainingPp = Math.max(
      0,
      (item.total_cost ?? totalCost) - item.production_points_invested
    );
    const needed = Math.ceil(remainingPp / 0.5);

    // The buy button should be visible: credits >= needed && needed > 0
    expect(needed).toBeGreaterThan(0);
    expect(creditsAfterBuild).toBeGreaterThanOrEqual(needed);

    // Buy succeeds
    const buyResult = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id: queueItemId },
    });
    expect(buyResult.ok()).toBe(true);

    // Credits deducted
    const afterBuyGs = await getGameState(request, 1);
    const afterBuy = (afterBuyGs as any).players.player['1'].credits;
    expect(afterBuy).toBe(creditsAfterBuild - needed);

    // Advance turn — ship completes
    await nextTurn(request, 1);
    const afterTurn = await getGameState(request, 1);
    const finalQueue = (afterTurn as any).config.shipBuildQueues[String(starId)];
    const stillInQueue = finalQueue?.find((q: any) => q.id === queueItemId);
    // Should be gone (completed via credits_allocated from the buy)
    expect(stillInQueue).toBeUndefined();

    // New ship exists
    const ships = (afterTurn as any).ships.own;
    expect(ships.filter((s: any) => s.design_id === designId).length).toBeGreaterThan(0);
  });

  test('buy NOT available for trade goods queue item', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

    // Build a trade goods
    const genResp = await request.post(`${apiBaseUrl()}/api/build_trade_goods`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(genResp.ok()).toBe(true);
    const genBody = await genResp.json();
    const genItemId = genBody.queue_item_id;

    // Try to buy — should be rejected regardless of credit balance
    const buyRes = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id: genItemId },
    });
    expect(buyRes.status()).toBe(400);
    expect((await buyRes.json()).message).toContain('trade goods');
  });

  test('double-buy of same queue item is rejected — credits only deducted once', async ({
    request,
  }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, { star_id: number }>);
    const starId = ownedPlanets[0].star_id;

    const tinyDesign = state.config.shipDesigns.find((d: any) => d.hull_size === 'tiny')!;
    const hullConfig = state.config.hullSizes.find((h: any) => h.name === tinyDesign.hull_size)!;
    const compMap = new Map(state.config.allShipComponents.map((c: any) => [c.name, c])) as Map<
      string,
      any
    >;
    const totalCost =
      hullConfig.base_cost +
      (tinyDesign.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0
      );
    const creditsNeeded = Math.ceil(totalCost / 0.5);

    // Set ship production
    const planets = Object.values(state.planets.owned as Record<string, any>).filter(
      (p: any) => p.star_id === starId
    );
    for (const p of planets) {
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planetId: p.id,
          sliders: {
            shipResources: 100,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 0,
            researchResources: 0,
          },
        },
      });
    }
    await nextTurn(request, 1);

    // Accumulate credits
    let accumulated = 0;
    for (let i = 0; i < 30 && accumulated < creditsNeeded * 3; i++) {
      await nextTurn(request, 1);
      const gd = await getGameState(request, 1);
      accumulated = (gd as any).players.player['1'].credits ?? 0;
    }
    if (accumulated < creditsNeeded) {
      test.skip();
      return;
    }

    // Enqueue a ship
    const buildBody = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildBody.ok()).toBe(true);
    const { queue_item_id } = await buildBody.json();

    const creditsStart = ((await getGameState(request, 1)) as any).players.player['1'].credits;

    // First buy succeeds
    const firstBuy = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id },
    });
    expect(firstBuy.ok()).toBe(true);

    // Second buy should fail — already bought
    const secondBuy = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id },
    });
    expect(secondBuy.status()).toBe(400);
    expect((await secondBuy.json()).message).toContain('already');

    // Credits should only have been deducted once
    const creditsEnd = ((await getGameState(request, 1)) as any).players.player['1'].credits;
    expect(creditsEnd).toBeCloseTo(creditsStart - creditsNeeded, 0);

    // After next_turn, only one ship should appear
    await nextTurn(request, 1);
    const finalGs = await getGameState(request, 1);
    const ships = (finalGs as any).ships.own;
    expect(ships.filter((s: any) => s.design_id === tinyDesign.id).length).toBe(1);
  });
});

// ── UI-level buy button tests ─────────────────────────────────────────────────

test.describe('buy button UI visibility', () => {
  /**
   * Spin up credits to a given level by advancing turns.
   * Returns true if the target was reached, false otherwise.
   */
  async function accumulateCredits(
    request: import('@playwright/test').APIRequestContext,
    target: number,
    maxTurns = 40
  ): Promise<number> {
    let credits = 0;
    for (let i = 0; i < maxTurns && credits < target; i++) {
      await nextTurn(request, 1);
      const gs = await getGameState(request, 1);
      credits = (gs as any).players.player['1'].credits ?? 0;
    }
    return credits;
  }

  test('buy button NOT visible in UI when credits are insufficient', async ({ request, page }) => {
    await seedTestGalaxy(request);
    const gs = await getGameState(request, 1);
    const planet = (gs as any).planets.owned['1'];
    const starId = planet.star_id;

    // Set ship production on the homeworld
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planetId: planet.id,
        sliders: {
          shipResources: 100,
          defenseResources: 0,
          industryResources: 0,
          ecoResources: 0,
          researchResources: 0,
        },
      },
    });

    test.describe('buy all queued ships', () => {
      async function setupQueue(request: import('@playwright/test').APIRequestContext) {
        const state = (await newGalaxy(request)) as Record<string, any>;
        const planet = Object.values(state.planets.owned as Record<string, any>)[0];
        const starId = planet.star_id;
        const tiny = state.config.shipDesigns.find((d: any) => d.hull_size === 'tiny');
        const itemIds: number[] = [];
        for (let i = 0; i < 3; i++) {
          const response = await request.post(`${apiBaseUrl()}/api/build_ship`, {
            data: { currentPlayer: 1, star_id: starId, design_id: tiny.id },
          });
          expect(response.ok()).toBe(true);
          itemIds.push((await response.json()).queue_item_id);
        }
        return { state, starId, itemIds };
      }

      async function openStar(page: import('@playwright/test').Page, starId: number) {
        await page.goto(viteBaseUrl());
        await waitForReady(page);
        await page.waitForFunction(() => typeof (window as any).__selectStar === 'function');
        await page.evaluate((id) => (window as any).__selectStar(id), starId);
      }

      test('buys unfinished ships only and displays the total cost', async ({ request, page }) => {
        const { starId, itemIds } = await setupQueue(request);
        expect(
          (
            await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
              data: { currentPlayer: 1, queue_item_id: itemIds[0] },
            })
          ).ok()
        ).toBe(true);
        for (const endpoint of ['repeat_queue_item', 'build_trade_goods']) {
          expect(
            (
              await request.post(`${apiBaseUrl()}/api/${endpoint}`, {
                data: { currentPlayer: 1, star_id: starId },
              })
            ).ok()
          ).toBe(true);
        }
        const before = (await getGameState(request, 1)) as any;
        const queue = before.config.shipBuildQueues[String(starId)];
        const remaining = queue.filter((item: any) => itemIds.slice(1).includes(item.id));
        const total = remaining.reduce(
          (sum: number, item: any) => sum + Math.ceil(item.total_cost / 0.5),
          0
        );
        expect(before.players.player['1'].credits).toBeGreaterThanOrEqual(total);

        await openStar(page, starId);
        const buyAll = page.getByRole('button', { name: `Buy All (${total})` });
        await expect(buyAll).toBeEnabled();
        await buyAll.click();
        await expect(buyAll).toBeHidden();

        const after = (await getGameState(request, 1)) as any;
        expect(after.players.player['1'].credits).toBe(before.players.player['1'].credits - total);
        const afterQueue = after.config.shipBuildQueues[String(starId)];
        for (const item of remaining) {
          expect(afterQueue.find((q: any) => q.id === item.id).credits_allocated).toBe(
            Math.ceil(item.total_cost / 0.5)
          );
        }
        expect(afterQueue.find((q: any) => q.is_repeat)).toBeDefined();
        expect(afterQueue.find((q: any) => q.is_trade_goods)).toBeDefined();
      });

      test('does not buy a queue when its total exceeds available credits', async ({
        request,
        page,
      }) => {
        const { state, starId } = await setupQueue(request);
        const large = state.config.shipDesigns.find((d: any) => d.hull_size === 'large');
        expect(
          (
            await request.post(`${apiBaseUrl()}/api/build_ship`, {
              data: { currentPlayer: 1, star_id: starId, design_id: large.id },
            })
          ).ok()
        ).toBe(true);
        await openStar(page, starId);
        await expect(page.getByRole('button', { name: /^Buy All \(/ })).toBeDisabled();
      });

      test('refreshes completed purchases if a later purchase fails', async ({ request, page }) => {
        const { starId, itemIds } = await setupQueue(request);
        await page.route('**/api/allocate_credits', async (route) => {
          const body = route.request().postDataJSON();
          if (body.queue_item_id === itemIds[1]) {
            await route.fulfill({ status: 400, json: { message: 'Purchase failed' } });
          } else {
            await route.continue();
          }
        });
        await openStar(page, starId);
        await page.getByRole('button', { name: /^Buy All \(/ }).click();
        await expect(page.getByText('Purchase failed')).toBeVisible();
        const queue = ((await getGameState(request, 1)) as any).config.shipBuildQueues[
          String(starId)
        ];
        expect(queue.find((q: any) => q.id === itemIds[0]).credits_allocated).toBeGreaterThan(0);
        expect(queue.find((q: any) => q.id === itemIds[1]).credits_allocated).toBe(0);
        expect(queue.find((q: any) => q.id === itemIds[2]).credits_allocated).toBe(0);
        await expect(
          page.locator(`[data-drag-id="${itemIds[0]}"]`).getByRole('button', { name: /^Buy \(/ })
        ).toHaveCount(0);
      });
    });
    await nextTurn(request, 1);

    // Enqueue cheapest ship
    const designs = ((await getGameState(request, 1)) as any).config.shipDesigns;
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny');
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);

    // Navigate to the star in the UI
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Credits should be 0 (or very low) — buy button should NOT appear
    const credits = ((await getGameState(request, 1)) as any).players.player['1'].credits ?? 0;
    const buyBtn = page.getByRole('button', { name: /^Buy \(.*\)$/ });
    if (credits <= 2) {
      // Definitely not enough — verify not visible
      await expect(buyBtn).not.toBeVisible();
    }
  });

  test('buy button VISIBLE in UI when credits are sufficient', async ({ request, page }) => {
    await seedTestGalaxy(request);
    const gs = await getGameState(request, 1);
    const planet = (gs as any).planets.owned['1'];
    const starId = planet.star_id;

    // Compute credits needed for a tiny ship
    const config = (gs as any).config;
    const tinyDesign = config.shipDesigns.find((d: any) => d.hull_size === 'tiny');
    const hullConfig = config.hullSizes.find((h: any) => h.name === tinyDesign.hull_size);
    const compMap = new Map(config.allShipComponents.map((c: any) => [c.name, c])) as Map<
      string,
      any
    >;
    const totalCost =
      hullConfig.base_cost +
      (tinyDesign.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0
      );
    const creditsNeeded = Math.ceil(totalCost / 0.5);

    // Accumulate enough credits
    const credits = await accumulateCredits(request, creditsNeeded + 5);
    if (credits < creditsNeeded) {
      test.skip();
      return;
    }

    // Set ship production and advance a turn
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planetId: planet.id,
        sliders: {
          shipResources: 100,
          defenseResources: 0,
          industryResources: 0,
          ecoResources: 0,
          researchResources: 0,
        },
      },
    });
    await nextTurn(request, 1);

    // Enqueue a tiny ship
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: tinyDesign.id },
    });
    expect(buildResp.ok()).toBe(true);

    // Navigate to the star in the UI
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await page.waitForTimeout(500);

    // Buy button should be visible in the build queue
    const buyBtn = page.getByRole('button', { name: /^Buy \(.*\)$/ });
    await expect(buyBtn).toBeVisible({ timeout: 10_000 });
  });
});
