/**
 * E2E tests for the buy button visibility in the ship production queue.
 *
 * The buy button appears when:
 * - playerCredits >= needed (credits needed to buy out remaining PP)
 * - needed > 0 (there's remaining PP to buy)
 * - The item is NOT a credit generator
 *
 * Tests verify the credit amounts via API to confirm the conditions.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, newGalaxy, nextTurn, getGameState } from './fixtures/api.js';

test.describe('buy button visibility conditions', () => {
  test('buy button NOT visible when credits insufficient', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

    // Find cheapest design
    const tinyDesign = state.config.shipDesigns.find((d: any) => d.hull_size === 'tiny')!;
    const designId = tinyDesign.id;

    const hullConfig = state.config.hullSizes.find((h: any) => h.name === tinyDesign.hull_size)!;
    const compMap = new Map(
      state.config.allShipComponents.map((c: any) => [c.name, c]),
    ) as Map<string, any>;
    const totalCost =
      hullConfig.base_cost +
      (tinyDesign.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0,
      );
    const creditsNeeded = Math.ceil(totalCost / 0.5);

    // Enqueue ship
    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildResp.ok()).toBe(true);
    const buildBody = await buildResp.json();
    const queueItemId = buildBody.queue_item_id;

    // Get current credits (should be 0 on turn 1)
    const gs = await getGameState(request, 1);
    const credits = (gs as any).players.player['1'].credits ?? 0;

    // With 0 credits, the buy button should not appear (insufficient)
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
    const compMap = new Map(
      state.config.allShipComponents.map((c: any) => [c.name, c]),
    ) as Map<string, any>;
    const totalCost =
      hullConfig.base_cost +
      (tinyDesign.components ?? []).reduce(
        (s: number, comp: string) => s + (compMap.get(comp)?.production_cost ?? 0),
        0,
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
      (p: any) => p.star_id === starId,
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
    const remainingPp = Math.max(0, (item.total_cost ?? totalCost) - item.production_points_invested);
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
    const afterBuy = (await getGameState(request, 1) as any).players.player['1'].credits;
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

  test('buy NOT available for credit generator queue item', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

    // Build a credit generator
    const genResp = await request.post(`${apiBaseUrl()}/api/build_credit_generator`, {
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
    expect((await buyRes.json()).message).toContain('credit generator');
  });
});
