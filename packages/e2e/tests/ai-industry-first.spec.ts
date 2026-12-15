/**
 * E2E tests for AI industry-first behavior.
 *
 * The AI should max out industry on all owned planets before building
 * any non-essential ships (warships, troop transports, scouts). Colony
 * bases and colony ships are exempt because they enable new GDP growth.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, nextTurn, getGameState } from './fixtures/api.js';

test.describe('AI builds industry before ships', () => {
  test('AI allocates industry slider higher than ship slider when industry not maxed', async ({
    request,
  }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { num_stars: 10, num_players: 2, currentPlayer: 1 },
    });

    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
    }

    const p2State = await getGameState(request, 2);
    const p2Owned = Object.values((p2State as any).planets.owned);
    expect(p2Owned.length).toBeGreaterThan(0);

    const p2Planet = p2Owned[0] as any;
    const p2IndustryRatio =
      p2Planet.stats.max_industry > 0 ? p2Planet.industry / p2Planet.stats.max_industry : 1;

    if (p2IndustryRatio < 1.0) {
      expect(p2Planet.industryResources).toBeGreaterThan(p2Planet.shipResources);
      expect(p2Planet.industryResources).toBeGreaterThan(10);
    }
  });

  test('AI does not queue ship builds before industry is maxed', async ({ request }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { num_stars: 10, num_players: 2, currentPlayer: 1 },
    });

    for (let i = 0; i < 10; i++) {
      await nextTurn(request, 1);

      const p2State = await getGameState(request, 2);
      const p2BuildQueues = Object.values((p2State as any).config.shipBuildQueues);
      const p2Owned = Object.values((p2State as any).planets.owned);
      const p2Designs = (p2State as any).config.shipDesigns;

      const hasUnmaxedIndustry = (p2Owned as any[]).some(
        (p) => p.stats.max_industry > 0 && p.industry < p.stats.max_industry
      );

      if (hasUnmaxedIndustry) {
        for (const queue of p2BuildQueues as any[]) {
          for (const item of queue) {
            const design = p2Designs.find((d: any) => d.id === item.design_id);
            if (design) {
              const hasWeapon = design.components.some((c: string) => c.includes('weapon'));
              const isScout =
                design.components.includes('ftl_drive') &&
                !design.components.some((c: string) => c.includes('troop')) &&
                !design.components.some((c: string) => c.includes('colony'));
              expect(hasWeapon || isScout).toBe(false);
            }
          }
        }
      }
    }
  });

  test('AI industry reaches max before building warships', async ({ request }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { num_stars: 10, num_players: 2, currentPlayer: 1 },
    });

    let industryMaxedTurn = -1;
    let firstWarshipTurn = -1;

    for (let turn = 1; turn <= 60; turn++) {
      await nextTurn(request, 1);

      const p2State = await getGameState(request, 2);
      const p2Owned = Object.values((p2State as any).planets.owned);
      const p2BuildQueues = Object.values((p2State as any).config.shipBuildQueues);
      const p2Designs = (p2State as any).config.shipDesigns;

      if (industryMaxedTurn === -1) {
        for (const p of p2Owned as any[]) {
          if (p.stats.max_industry > 0 && p.industry >= p.stats.max_industry) {
            industryMaxedTurn = turn;
            break;
          }
        }
      }

      if (firstWarshipTurn === -1) {
        for (const queue of p2BuildQueues as any[]) {
          for (const qItem of queue) {
            const design = p2Designs.find((d: any) => d.id === qItem.design_id);
            if (design && design.components.some((c: string) => c.includes('weapon'))) {
              firstWarshipTurn = turn;
              break;
            }
          }
          if (firstWarshipTurn !== -1) break;
        }
      }
    }

    if (industryMaxedTurn > 0 && firstWarshipTurn > 0) {
      expect(industryMaxedTurn).toBeLessThanOrEqual(firstWarshipTurn);
    }
  });
});
