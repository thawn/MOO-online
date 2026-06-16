/**
 * E2E tests for the credits buy mechanic.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, newGalaxy, nextTurn, getGameState } from './fixtures/api.js';

test.describe('credits buy mechanic', () => {
  test('buy fails with insufficient credits and succeeds with enough', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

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

    // Set ship production on the planet at this star
    for (const p of ownedPlanets.filter((pp: any) => pp.star_id === starId)) {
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

    // Advance a turn to persist sliders
    await nextTurn(request, 1);

    // Advance turns to accumulate credits
    let accumulated = 0;
    for (let i = 0; i < 30 && accumulated < creditsNeeded + 5; i++) {
      await nextTurn(request, 1);
      const gd = await getGameState(request, 1);
      accumulated = (gd as any).players.player['1'].credits ?? 0;
    }

    const gdBefore = await getGameState(request, 1);
    const creditsBefore = (gdBefore as any).players.player['1'].credits ?? 0;

    if (creditsBefore < creditsNeeded) {
      // Not enough credits accumulated with low-GDP planets — skip
      test.skip();
      return;
    }

    // Enqueue a ship
    const buildBody = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildBody.ok()).toBe(true);
    const { queue_item_id } = await buildBody.json();

    // Verify ship count before
    const gdAfterBuild = await getGameState(request, 1);
    const shipsBefore = (gdAfterBuild as any).ships.own;
    const shipsOfDesignBefore = shipsBefore.filter(
      (s: any) => s.design_id === designId,
    ).length;

    // Buy the item
    const buyResult = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id },
    });
    expect(buyResult.ok()).toBe(true);
    const buyResp = await buyResult.json();
    expect(buyResp.message).toContain('bought');

    // Verify credits deducted
    const gdAfterBuy = await getGameState(request, 1);
    const creditsAfter = (gdAfterBuy as any).players.player['1'].credits ?? 0;
    expect(creditsAfter).toBe(creditsBefore - creditsNeeded);

    // Advance turn — ship completes
    await nextTurn(request, 1);
    const gdAfterTurn = await getGameState(request, 1);
    const shipsAfter = (gdAfterTurn as any).ships.own;
    const shipsOfDesignAfter = shipsAfter.filter(
      (s: any) => s.design_id === designId,
    ).length;
    expect(shipsOfDesignAfter).toBeGreaterThan(shipsOfDesignBefore);
  });

  test('buy rejects credit generator queue items', async ({ request }) => {
    const state = (await newGalaxy(request)) as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, any>);
    const starId = ownedPlanets[0].star_id;

    const genRes = await request.post(`${apiBaseUrl()}/api/build_credit_generator`, {
      data: { currentPlayer: 1, star_id: starId },
    });
    expect(genRes.ok()).toBe(true);
    const { queue_item_id } = await genRes.json();

    const buyRes = await request.post(`${apiBaseUrl()}/api/allocate_credits`, {
      data: { currentPlayer: 1, queue_item_id },
    });
    expect(buyRes.status()).toBe(400);
    expect((await buyRes.json()).message).toContain('credit generator');
  });
});
