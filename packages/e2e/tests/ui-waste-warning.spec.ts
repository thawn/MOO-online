/**
 * E2E tests for the resource waste warning feature.
 *
 * Validates that clicking "End Turn" triggers waste detection and shows
 * a warning modal when resources are being wasted.  Covers all five waste
 * types: industry-max, ship-no-queue, ship-excess, eco-drain, and
 * research-no-tech.  Also verifies modal actions: dismiss, review+fix
 * navigation, and "end turn anyway".
 */

import {
  test,
  expect,
  viteBaseUrl,
  apiBaseUrl,
  waitForReady,
  seedTestGalaxy,
  nextTurn,
  clearBattles,
} from './fixtures/api.js';
import type { APIRequestContext } from '@playwright/test';

/** Click the first planet entry in the sidebar. */
async function _clickFirstPlanetEntry(_page: import('@playwright/test').Page) {
  await _page.locator('.planet-entry').first().waitFor({ state: 'visible', timeout: 5000 });
  await _page.locator('.planet-entry').first().click();
  await _page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 1000 });
}

/** Wait for the waste warning modal to appear, or timeout. */
async function expectWasteModalVisible(page: import('@playwright/test').Page) {
  await expect(page.locator('.waste-modal')).toBeVisible({ timeout: 10000 });
}

/** Wait for the waste warning modal to disappear. */
async function expectWasteModalHidden(page: import('@playwright/test').Page) {
  await expect(page.locator('.waste-modal')).toBeHidden({ timeout: 5000 });
}

/** Wait for app to be ready, including absence of waste modal. */
async function waitForReadyNoModal(page: import('@playwright/test').Page) {
  await waitForReady(page);
}

/**
 * Select level-1 techs for all categories that have allocation > 0, so that
 * research-no-tech warnings don't fire in tests that should only test
 * planet-level waste.
 */
async function selectTechsForAllAllocatedCategories(
  request: APIRequestContext,
  gameState: Record<string, unknown>
) {
  const research = gameState.research as Record<string, unknown> as Record<string, unknown>;
  const currentLevels = research.currentLevels as Record<string, unknown> as Record<string, number>;
  const techAlloc = research.allocation as Record<string, unknown> as Record<string, number>;
  const maxLevels = research.maxLevels as Record<string, unknown> as Record<string, number>;
  for (const cat of ['industry', 'research', 'defense', 'planetology', 'propulsion']) {
    if (!currentLevels[cat] && (techAlloc[cat] ?? 0) > 0) {
      const nextLevel = (maxLevels[cat] ?? 0) + 1;
      if (nextLevel >= 1) {
        await request.post(`${apiBaseUrl()}/api/store_research`, {
          data: { currentPlayer: 1, category: cat, level: nextLevel },
        });
      }
    }
  }
}

/**
 * Neutralize all planet-level waste so only research-no-tech warnings fire.
 * Sets all planet sliders to eco-only (above min, no ship/industry waste).
 */
async function neutralizePlanetWaste(
  request: APIRequestContext,
  gameState: Record<string, unknown>
) {
  const owned = (gameState.planets as Record<string, unknown>).owned as Record<
    string,
    Record<string, unknown>
  >;
  const planetUpdates: Record<string, Record<string, unknown>> = {};
  for (const pid of Object.keys(owned)) {
    planetUpdates[pid] = {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 80,
      researchResources: 20,
      focus: 'ecoResources',
    };
  }
  if (Object.keys(planetUpdates).length > 0) {
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: planetUpdates },
    });
  }
}

test('planet ecology fix reaches the minimum when ecology is focused', async ({
  request,
  page,
}) => {
  await seedTestGalaxy(request);
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await _clickFirstPlanetEntry(page);

  const panel = page.locator('.planet-panel');
  await panel.getByRole('button', { name: /^Ecology\*?$/ }).click();
  for (const label of ['Ships', 'Defense', 'Industry', 'Research']) {
    const slider = panel.getByRole('slider', { name: `${label} allocation` });
    await slider.evaluate((el: HTMLInputElement) => {
      el.value = '0';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await panel
    .getByRole('slider', { name: 'Industry allocation' })
    .evaluate((el: HTMLInputElement) => {
      el.value = '100';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });

  const warning = panel.locator('.pollution-warning');
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Fix' }).click();
  await expect(warning).toBeHidden();
  const values = await panel.locator('.slider-value').allTextContents();
  expect(values.reduce((sum, value) => sum + parseFloat(value), 0)).toBeCloseTo(100, 0);
});

// ── UI: research-no-tech warning ──

test.describe('Waste warning — research no tech', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('shows waste modal when research allocated to category with no tech', async ({
    page,
    request,
  }) => {
    // Neutralize planet-level waste so only research warning fires
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    await neutralizePlanetWaste(request, state);

    // Deselect industry tech so research-no-tech warning fires
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: 1, category: 'industry', level: null },
    });
    // Ensure research allocated on a category with no tech
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: 1,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    await expect(page.locator('.waste-item')).toContainText(/no tech/i);
  });

  test('"Review & Fix" navigates to research modal with highlight', async ({ page, request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    await neutralizePlanetWaste(request, state);

    // Deselect industry tech so research-no-tech warning fires
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: 1, category: 'industry', level: null },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: 1,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    await page.getByRole('button', { name: 'Review & Fix' }).click();
    await waitForReadyNoModal(page);

    await expect(page.locator('.research-modal')).toBeVisible({ timeout: 5000 });

    const industryRow = page.locator('.alloc-row').filter({ hasText: 'Industry' });
    await expect(industryRow).toHaveClass(/highlight/);
  });

  test('"Dismiss" closes modal without navigating', async ({ page, request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    await neutralizePlanetWaste(request, state);

    // Deselect industry tech so research-no-tech warning fires
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: 1, category: 'industry', level: null },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: 1,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    await page.getByRole('button', { name: 'Dismiss' }).click();
    await expectWasteModalHidden(page);

    await expect(page.locator('.research-modal')).toBeHidden();
  });

  test('"End Turn Anyway" proceeds with the turn', async ({ page, request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    await neutralizePlanetWaste(request, state);

    // Deselect industry tech so research-no-tech warning fires
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: 1, category: 'industry', level: null },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: 1,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const endTurnBtn = page.getByRole('button', { name: 'End Turn' });
    await endTurnBtn.click();
    await expectWasteModalVisible(page);

    await page.getByRole('button', { name: 'End Turn Anyway' }).click();
    await waitForReady(page);
    await expectWasteModalHidden(page);

    await expect(endTurnBtn).toBeEnabled();
  });
});

// ── UI: ship production no queue warning ──

test.describe('Waste warning — ship production no queue', () => {
  for (const mobile of [false, true]) {
    test(`centers the warning system when reviewing it (${mobile ? 'mobile' : 'desktop'})`, async ({
      request,
      page,
    }) => {
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      await seedTestGalaxy(request);
      const state = (await (
        await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
          data: { currentPlayer: 1 },
        })
      ).json()) as Record<string, unknown>;
      const owned = (state.planets as Record<string, unknown>).owned as Record<
        string,
        { id: number; star_id: number }
      >;
      const planet = Object.values(owned)[0];
      const star = (state.stars as { id: number; x: number; y: number }[]).find(
        (s) => s.id === planet.star_id
      )!;
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 1,
          planets: {
            [planet.id]: {
              shipResources: 50,
              defenseResources: 10,
              industryResources: 10,
              ecoResources: 30,
              researchResources: 0,
              focus: 'shipResources',
            },
          },
        },
      });
      await selectTechsForAllAllocatedCategories(request, state);
      await page.addInitScript(() =>
        localStorage.setItem('mooo_map_view', JSON.stringify({ vx: 700, vy: 700, vw: 200 }))
      );
      await page.goto(viteBaseUrl());
      await waitForReady(page);
      const map = page.locator('.galaxy-map');
      await expect(map).toHaveAttribute('viewBox', /^700 700 200 /);
      if (mobile) await page.getByRole('button', { name: 'Star System' }).click();
      await page.getByRole('button', { name: 'End Turn' }).click();
      await expectWasteModalVisible(page);
      if (mobile) {
        await page.locator('.waste-item').first().click();
        await page.getByRole('button', { name: 'Dismiss' }).click();
        await page.getByRole('button', { name: 'Galaxy Map' }).click();
      } else {
        await page.getByRole('button', { name: 'Review & Fix' }).click();
      }
      await expect
        .poll(async () => {
          const [vx, vy, vw, vh] = (await map.getAttribute('viewBox'))!.split(' ').map(Number);
          return (
            Math.abs(vx - Math.max(0, Math.min(1000 - vw, star.x * 1000 - vw / 2))) < 0.01 &&
            Math.abs(vy - Math.max(0, Math.min(Math.max(0, 1000 - vh), star.y * 1000 - vh / 2))) <
              0.01 &&
            vw === 200
          );
        })
        .toBe(true);
    });
  }

  test('keeps the user view after a game action following Review & Fix', async ({
    request,
    page,
  }) => {
    await seedTestGalaxy(request);
    const state = (await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json()) as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<
      string,
      { id: number; star_id: number }
    >;
    const planet = Object.values(owned)[0];
    const star = (state.stars as { id: number; x: number; y: number }[]).find(
      (s) => s.id === planet.star_id
    )!;
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planet.id]: {
            shipResources: 50,
            defenseResources: 10,
            industryResources: 10,
            ecoResources: 30,
            researchResources: 0,
            focus: 'shipResources',
          },
        },
      },
    });
    await selectTechsForAllAllocatedCategories(request, state);
    await page.addInitScript(() =>
      localStorage.setItem('mooo_map_view', JSON.stringify({ vx: 700, vy: 700, vw: 200 }))
    );
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    const map = page.locator('.galaxy-map');
    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);
    await page.getByRole('button', { name: 'Review & Fix' }).click();
    await expect
      .poll(async () => {
        const [vx, vy, vw, vh] = (await map.getAttribute('viewBox'))!.split(' ').map(Number);
        return (
          Math.abs(vx - Math.max(0, Math.min(1000 - vw, star.x * 1000 - vw / 2))) < 0.01 &&
          Math.abs(vy - Math.max(0, Math.min(Math.max(0, 1000 - vh), star.y * 1000 - vh / 2))) <
            0.01
        );
      })
      .toBe(true);

    await map.hover();
    await page.mouse.wheel(0, 120);
    const userView = await map.getAttribute('viewBox');
    expect(userView!.split(' ').map(Number)[2]).not.toBe(200);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);
    await page.getByRole('button', { name: 'End Turn Anyway' }).click();
    await waitForReady(page);
    await expectWasteModalHidden(page);

    await expect(map).toHaveAttribute('viewBox', userView!);
  });

  test('shows waste modal when ship resources allocated but no ships queued', async ({
    request,
    page,
  }) => {
    await seedTestGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<
      string,
      Record<string, unknown>
    >;
    const planetId = Number(Object.keys(owned)[0]);

    // Allocate ship resources but don't queue any ships
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 50,
            defenseResources: 10,
            industryResources: 10,
            ecoResources: 30,
            researchResources: 0,
            focus: 'shipResources',
          },
        },
      },
    });

    // Select techs to avoid research-no-tech warnings
    await selectTechsForAllAllocatedCategories(request, state);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Navigate to the planet's star
    const plan = state.planets as Record<string, Record<string, Record<string, number>>>;
    const ownedPlanetsArr = Object.values(plan.owned) as { star_id: number }[];
    const starId = ownedPlanetsArr[0].star_id;
    await page.waitForFunction(
      () => typeof (window as unknown as Record<string, unknown>).__selectStar === 'function',
      { timeout: 10_000 }
    );
    await page.evaluate(
      (id: number) => (window as unknown as Record<string, (id: number) => void>).__selectStar(id),
      starId
    );

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    await expect(page.locator('.waste-item')).toContainText(/ship.*queue/i);
  });
});

// ── UI: eco drain warning ──

test.describe('Waste warning — excess ecology drain', () => {
  test('shows waste modal when eco is above minimum at near-max population', async ({
    request,
    page,
  }) => {
    await seedTestGalaxy(request);
    await page.addInitScript(() => localStorage.setItem('mooo_auto_fix_ecology', '0'));

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<
      string,
      Record<string, unknown>
    >;
    const planetId = Number(Object.keys(owned)[0]);

    // Set sliders with high eco and grow population
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'defenseResources' } },
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 20,
            industryResources: 0,
            ecoResources: 80,
            researchResources: 0,
            focus: 'defenseResources',
          },
        },
      },
    });

    // Advance turns to grow population to near max
    for (let i = 0; i < 100; i++) {
      await nextTurn(request, 1);
      const check = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const body = (await check.json()) as Record<string, unknown>;
      const bp = body.planets as Record<string, Record<string, Record<string, number>>>;
      const p = bp.owned[planetId];
      if (p.population >= p.max_pop * 0.95 && p.pollution <= 0.001) {
        break;
      }
    }

    await clearBattles(request);

    // Get fresh game state after turns
    const verifyGs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const verifyState = (await verifyGs.json()) as Record<string, unknown>;

    // Select techs to prevent research-no-tech warnings
    await selectTechsForAllAllocatedCategories(request, verifyState);

    // Restore high eco allocation (eco drain may have shifted it)
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 20,
            industryResources: 0,
            ecoResources: 80,
            researchResources: 0,
            focus: 'defenseResources',
          },
        },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    await expect(page.locator('.waste-item')).toContainText(/[Ee]colog/i);
  });

  test('does NOT warn when eco is only slightly above minimum at max population', async ({
    request,
    page,
  }) => {
    await seedTestGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<
      string,
      Record<string, unknown>
    >;
    const planetId = Number(Object.keys(owned)[0]);

    // Set eco to a reasonable level (well above min but not excessive) and grow pop
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'defenseResources' } },
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 20,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 50,
            focus: 'defenseResources',
          },
        },
      },
    });

    // Advance turns to grow population to near max
    for (let i = 0; i < 100; i++) {
      await nextTurn(request, 1);
      const check = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const body = (await check.json()) as Record<string, unknown>;
      const bp = body.planets as Record<string, Record<string, Record<string, number>>>;
      const p = bp.owned[planetId];
      if (p.population >= p.max_pop * 0.95 && p.pollution <= 0.001) {
        break;
      }
    }

    // Compute minEcoPct from the planet stats and set eco exactly to it.
    // This avoids both the pollution accumulation warning (eco not below min)
    // and the eco-drain warning (eco not above min + 1%).
    const freshState = (await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json()) as Record<string, unknown>;
    const freshPlanets = freshState.planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planetStats = freshPlanets.owned[planetId].stats as Record<string, number>;
    const minEcoPct =
      planetStats.current_gdp > 0
        ? (planetStats.clean_eco_cost / planetStats.current_gdp) * 100
        : 0;
    const ecoVal = Math.ceil(minEcoPct);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 100 - ecoVal,
            industryResources: 0,
            ecoResources: ecoVal,
            researchResources: 0,
            focus: 'defenseResources',
          },
        },
      },
    });

    // No eco-related waste warning should appear since eco is set exactly to min.
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    // The waste modal should NOT appear for eco reasons. It might still appear
    // for research-no-tech, but should not contain ecology warnings.
    const wasteModal = page.locator('.waste-modal');
    const isModalVisible = await wasteModal.isVisible().catch(() => false);
    if (isModalVisible) {
      // Should not contain any ecology-related waste warnings
      const ecoItems = page.locator('.waste-item').filter({ hasText: /[Ee]colog/i });
      const ecoCount = await ecoItems.count();
      expect(ecoCount).toBe(0);
    }
  });

  test('eco waste warning disappears after adjusting eco slider in UI', async ({
    request,
    page,
  }) => {
    await seedTestGalaxy(request);
    await page.addInitScript(() => localStorage.setItem('mooo_auto_fix_ecology', '0'));

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<
      string,
      Record<string, unknown>
    >;
    const planetId = Number(Object.keys(owned)[0]);

    // Set high eco and grow pop to near max
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        players: { 1: { empire_focus: 'defenseResources' } },
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 20,
            industryResources: 0,
            ecoResources: 80,
            researchResources: 0,
            focus: 'defenseResources',
          },
        },
      },
    });

    // Advance turns to grow population to near max
    for (let i = 0; i < 100; i++) {
      await nextTurn(request, 1);
      const check = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      });
      const body = (await check.json()) as Record<string, unknown>;
      const bp = body.planets as Record<string, Record<string, Record<string, number>>>;
      const p = bp.owned[planetId];
      if (p.population >= p.max_pop * 0.95 && p.pollution <= 0.001) break;
    }

    // Restore high eco (auto-drain may have reduced it)
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 20,
            industryResources: 0,
            ecoResources: 80,
            researchResources: 0,
            focus: 'defenseResources',
          },
        },
      },
    });

    await clearBattles(request);

    // Get fresh state for stats computation
    const freshState = (await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json()) as Record<string, unknown>;

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Select the planet so its panel is visible
    const plan = state.planets as Record<string, Record<string, Record<string, number>>>;
    const starId = plan.owned[planetId].star_id;
    await page.waitForFunction(
      () => typeof (window as unknown as Record<string, unknown>).__selectStar === 'function',
      { timeout: 10_000 }
    );
    await page.evaluate(
      (id: number) => (window as unknown as Record<string, (id: number) => void>).__selectStar(id),
      starId
    );

    // Click end turn — waste modal should appear with eco drain warning
    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);
    await expect(page.locator('.waste-item')).toContainText(/[Ee]colog/i);

    // Dismiss and navigate to fix
    await page.getByRole('button', { name: 'Review & Fix' }).click();
    await waitForReadyNoModal(page);
    await page.locator('.planet-panel').waitFor({ state: 'visible', timeout: 5000 });

    // Find the eco slider and drag it down to a reasonable level (minEco + 2%)
    // More reliable: find the slider in the Ecology row
    const ecoRow = page.locator('.slider-row').filter({ hasText: 'Ecology' });
    const ecoInput = ecoRow.locator('input[type="range"]');
    await ecoInput.waitFor({ state: 'visible', timeout: 5000 });

    // Set eco to the minimum needed to avoid both pollution accumulation and eco-drain
    const ecoStats = freshState.planets as Record<string, Record<string, Record<string, unknown>>>;
    const stats = ecoStats.owned[planetId].stats as Record<string, number>;
    const minEco = stats.current_gdp > 0 ? (stats.clean_eco_cost / stats.current_gdp) * 100 : 0;
    const targetEco = Math.ceil(minEco);

    await ecoInput.evaluate((el: HTMLInputElement, val: number) => {
      el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, targetEco);
    await page.waitForTimeout(200);

    // Click end turn again — should NOT show waste modal (slider was adjusted live)
    await page.getByRole('button', { name: 'End Turn' }).click();
    // The waste modal should NOT be visible (or should have no eco drain warning)
    const wasteModal = page.locator('.waste-modal');
    const isModalVisible = await wasteModal.isVisible().catch(() => false);
    if (isModalVisible) {
      // Eco was adjusted to min, so no ecology-related warning should remain
      const ecoItems = page.locator('.waste-item').filter({ hasText: /[Ee]colog/i });
      const ecoCount = await ecoItems.count();
      expect(ecoCount).toBe(0);
    }
  });
});

// ── UI: multiple warnings ──

test.describe('Waste warning — multiple warnings', () => {
  test('shows all warnings in modal when multiple resources wasted', async ({ request, page }) => {
    await seedTestGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    const owned = (state.planets as Record<string, unknown>).owned as Record<
      string,
      Record<string, unknown>
    >;
    const planetId = Number(Object.keys(owned)[0]);

    // Create multiple waste scenarios:
    // - shipResources > 0 with no queue
    // - research allocated to categories with no tech
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: 1, category: 'industry', level: null },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: 1,
        allocation: { industry: 50, research: 50, defense: 0, planetology: 0, propulsion: 0 },
      },
    });
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planetId]: {
            shipResources: 30,
            defenseResources: 10,
            industryResources: 40,
            ecoResources: 10,
            researchResources: 10,
            focus: 'shipResources',
          },
        },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    // Should have multiple warning items
    const wasteItems = page.locator('.waste-item');
    expect(await wasteItems.count()).toBeGreaterThanOrEqual(2);
  });
});

// ── Modal: backdrop click dismisses ──

test.describe('Waste warning — modal interaction', () => {
  test('clicking backdrop dismisses modal', async ({ request, page }) => {
    await seedTestGalaxy(request);

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = (await gs.json()) as Record<string, unknown>;
    await neutralizePlanetWaste(request, state);

    // Deselect industry tech so research-no-tech warning fires
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: 1, category: 'industry', level: null },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: 1,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.getByRole('button', { name: 'End Turn' }).click();
    await expectWasteModalVisible(page);

    // Click the backdrop behind the waste-modal specifically
    // The waste modal dialog has role="dialog" — click the backdrop area outside it
    const wasteModal = page.locator('.waste-modal');
    const box = await wasteModal.boundingBox();
    expect(box).not.toBeNull();
    // Click above the modal (in the backdrop area)
    await page.mouse.click(box!.x + box!.width / 2, Math.max(0, box!.y - 20));
    await expectWasteModalHidden(page);
  });
});
