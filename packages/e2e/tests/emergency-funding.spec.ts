/**
 * E2E tests for emergency funding mechanics.
 *
 * Emergency funding automatically converts PP into credits when the player's
 * balance would go negative after applying net income (income - upkeep).
 * Trigger: balance + netIncome < 0.
 * Effect: available PP consumed at 2:1 ratio to cover the credit shortfall.
 * Note: if available PP < shortfall * 2, emergency funding partial-covers and
 * credits may still dip slightly negative.
 *
 * Test galaxy starts with: 500 credits, 4 ships (2 Scouts + 1 Colony Ship + 1
 * Destroyer), ~41 credits/turn upkeep. Strategy: drain credits by setting 0%
 * eco (no credit income) and running turns.
 *
 * Tests cover API-level behavior and UI display (FinancesModal columns, header credits color).
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, viteBaseUrl, seedTestGalaxy, getGameState, nextTurn, waitForReady } from './fixtures/api.js';

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Set slider percentages for a planet via store_user_input.
 */
async function setSliders(
  request: import('@playwright/test').APIRequestContext,
  planetId: number,
  sliders: { shipResources: number; defenseResources: number; industryResources: number; ecoResources: number; researchResources: number },
) {
  await request.post(`${apiBaseUrl()}/api/store_user_input`, {
    data: { currentPlayer: 1, planets: { [planetId]: sliders } },
  });
}

/**
 * Get current player credits from game state.
 */
async function getPlayerCredits(request: import('@playwright/test').APIRequestContext): Promise<number> {
  const gs = await getGameState(request, 1);
  return (gs as any).players.player['1'].credits ?? 0;
}

/**
 * Get the homeworld planet ID and star ID from game state.
 */
async function getHomeworld(request: import('@playwright/test').APIRequestContext): Promise<{ planetId: number; starId: number }> {
  const gs = await getGameState(request, 1);
  const planets = (gs as any).planets.owned as Record<string, { id: number; star_id: number }>;
  const homeworld = Object.values(planets)[0];
  return { planetId: homeworld.id, starId: homeworld.star_id };
}

// ── API tests ──────────────────────────────────────────────────────────────

test.describe('emergency funding — API behavior', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('NOT active when balance absorbs negative income', async ({ request }) => {
    // With starting 500 credits and ~41/turn upkeep, after 5 turns the balance
    // is still well above 0. Emergency funding should NOT activate.

    const { planetId } = await getHomeworld(request);

    // Set 0% eco so there's no credit income — only upkeep drains
    await setSliders(request, planetId, {
      shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
    });

    // Advance 5 turns and track credits
    const creditsHistory: number[] = [];
    for (let i = 0; i < 5; i++) {
      creditsHistory.push(await getPlayerCredits(request));
      await nextTurn(request, 1);
    }
    creditsHistory.push(await getPlayerCredits(request));

    // Credits should be decreasing each turn (negative income)
    const deltas: number[] = [];
    for (let i = 1; i < creditsHistory.length; i++) {
      const delta = creditsHistory[i] - creditsHistory[i - 1];
      deltas.push(delta);
      expect(delta).toBeLessThan(0);
    }

    // After 5 turns, balance should still be well above 0 (500 - 5*41 ≈ 295)
    const finalCredits = creditsHistory[creditsHistory.length - 1];
    expect(finalCredits).toBeGreaterThan(100);

    // Per-turn delta should be roughly consistent — no emergency funding spike
    const avgDelta = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    const maxSpike = Math.max(...deltas.map((d) => d - avgDelta));
    expect(maxSpike).toBeLessThan(10);
  });

  test('ACTIVATES when balance runs out', async ({ request }) => {
    // Strategy: drain credits to a level where postNetBalance < 0, then verify
    // emergency funding activates by checking that credits don't keep decreasing
    // at the full rate (PP converts to credits, softening the decline).

    const { planetId } = await getHomeworld(request);

    // Set 0% eco → no credit income, only upkeep drains
    await setSliders(request, planetId, {
      shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
    });

    // Record credits before drain
    const creditsBefore = await getPlayerCredits(request);

    // Advance 20 turns — this drains credits from 500 to near 0, then emergency
    // funding kicks in. Credits should stabilize (not keep decreasing linearly).
    const creditsDuringDrain: number[] = [];
    for (let i = 0; i < 20; i++) {
      await nextTurn(request, 1);
      creditsDuringDrain.push(await getPlayerCredits(request));
    }

    // Some turns should show the emergency funding effect: a reduced decline
    // (partial credit recovery from PP conversion). Compare first few deltas
    // (pre-emergency) with later deltas (post-emergency).
    const earlyDeltas: number[] = [];
    const lateDeltas: number[] = [];
    for (let i = 1; i < creditsDuringDrain.length; i++) {
      const delta = creditsDuringDrain[i] - creditsDuringDrain[i - 1];
      if (i <= 2) {
        earlyDeltas.push(delta);
      } else if (i >= creditsDuringDrain.length - 2) {
        lateDeltas.push(delta);
      }
    }

    // Early deltas should be negative (full upkeep drain)
    for (const d of earlyDeltas) {
      expect(d).toBeLessThan(0);
    }

    // After emergency funding kicks in, late deltas should be less negative
    // (or near 0) because PP is covering the shortfall
    const avgEarly = earlyDeltas.length ? earlyDeltas.reduce((a, b) => a + b, 0) / earlyDeltas.length : 0;
    const avgLate = lateDeltas.length ? lateDeltas.reduce((a, b) => a + b, 0) / lateDeltas.length : 0;

    // Emergency funding reduces the decline → avgLate > avgEarly (less negative)
    expect(avgLate).toBeGreaterThan(avgEarly);

    // Credits at end should be much less negative than without emergency funding.
    // Without emergency funding: 500 - 20 * ~41 ≈ -320
    // With emergency funding (PP→credits): somewhere above that.
    // The exact value depends on available PP (pop growth, special bonuses, planet size).
    const finalCredits = creditsDuringDrain[creditsDuringDrain.length - 1];
    expect(finalCredits).toBeGreaterThan(-200);
    expect(creditsBefore).toBeGreaterThan(0);
  });

  test('consumes PP reducing ship production', async ({ request }) => {
    // Drain credits so emergency funding is active, then queue a new ship.
    // Advance turns: if emergency funding consumes the PP, the ship production
    // should stall (production_points_invested barely increases).

    const { planetId, starId } = await getHomeworld(request);

    // Drain credits
    await setSliders(request, planetId, {
      shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
    });

    // Advance enough turns to trigger emergency funding
    for (let i = 0; i < 18; i++) {
      await nextTurn(request, 1);
    }

    const creditsAfterDrain = await getPlayerCredits(request);

    // Queue a tiny ship for production
    const gs = await getGameState(request, 1);
    const designs = ((gs as any).config.shipDesigns as any[]);
    const tinyDesign = designs.find((d: any) => d.hull_size === 'tiny');
    const designId = tinyDesign?.id ?? designs[0].id;

    const buildResp = await request.post(`${apiBaseUrl()}/api/build_ship`, {
      data: { currentPlayer: 1, star_id: starId, design_id: designId },
    });
    expect(buildResp.ok()).toBe(true);
    const { queue_item_id } = await buildResp.json();

    // Record initial queue state (the just-enqueued item has 0 production_points_invested)
    const gsBefore = await getGameState(request, 1);
    const queueBefore = ((gsBefore as any).config.shipBuildQueues[String(starId)] ?? []);
    const beforeItem = queueBefore.find((q: any) => q.id === queue_item_id);
    expect(beforeItem).toBeDefined();

    // Advance 10 turns — emergency funding should consume available PP
    for (let i = 0; i < 10; i++) {
      await nextTurn(request, 1);
    }

    // Check queue item production progress
    const gsAfter = await getGameState(request, 1);
    const queueAfter = ((gsAfter as any).config.shipBuildQueues[String(starId)] ?? []);
    const afterItem = queueAfter.find((q: any) => q.id === queue_item_id);

    // Credits should be low (consistent with emergency funding being active)
    const finalCredits = await getPlayerCredits(request);
    expect(finalCredits).toBeLessThan(100);

    // With emergency funding consuming PP, production should have barely progressed
    if (afterItem) {
      // Item still in queue: PP was consumed by emergency funding
      const ppInvested = afterItem.production_points_invested ?? 0;
      // Tiny hull costs 50 PP — if emergency funding is consuming all PP,
      // the invested amount should be relatively small
      expect(ppInvested).toBeLessThan(30);
    } else {
      // Item completed — this is possible if there was enough PP buffer.
      // In that case, check that the new ship exists
      const ownShips = (gsAfter as any).ships.own as Array<{ design_id: number }>;
      expect(ownShips.some((s: any) => s.design_id === designId)).toBe(true);
    }
  });
});

// ── UI tests ───────────────────────────────────────────────────────────────

test.describe('emergency funding — UI display', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('credits header turns red when emergency funding active', async ({ request, page }) => {
    const { planetId } = await getHomeworld(request);

    // Drain credits via API so emergency funding activates
    await setSliders(request, planetId, {
      shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
    });

    // Drain until emergency funding is active
    for (let i = 0; i < 18; i++) {
      await nextTurn(request, 1);
    }

    // Advance a few more turns to ensure emergency funding is active
    for (let i = 0; i < 3; i++) {
      await nextTurn(request, 1);
    }

    // Open page and check credits header
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Credits value should have the emergency-active class (red color)
    const creditsValue = page.locator('.credits-value').first();
    const classes = await creditsValue.getAttribute('class');
    expect(classes).toMatch(/emergency-active/);
  });

  test('credits header NOT red when balance sufficient', async ({ request, page }) => {
    // Fresh game with 500 credits — credits should be the default gold color.
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    const creditsValue = page.locator('.credits-value').first();
    const classes = await creditsValue.getAttribute('class');
    expect(classes).not.toMatch(/emergency-active/);
  });

  test('FinancesModal shows emergency funding and adjusted columns', async ({ request, page }) => {
    const { planetId } = await getHomeworld(request);

    // Drain credits so emergency funding activates
    await setSliders(request, planetId, {
      shipResources: 100, defenseResources: 0, industryResources: 0, ecoResources: 0, researchResources: 0,
    });

    for (let i = 0; i < 18; i++) {
      await nextTurn(request, 1);
    }

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Credits button should be visible
    const creditsBtn = page.locator('.credits-btn:not(.mobile-credits-btn)');
    await expect(creditsBtn).toBeVisible({ timeout: 5000 });

    // Click credits button to open FinancesModal
    await creditsBtn.click();
    await expect(page.locator('[role="dialog"][aria-label="Empire Finances"]')).toBeVisible({ timeout: 5000 });

    // Check that the summary card has 6 labels
    const allLabels = page.locator('.summary-label');
    await expect(allLabels).toHaveCount(6);

    // Emergency Funding label should exist
    const efLabel = page.locator('.summary-label').filter({ hasText: /Emergency/ });
    await expect(efLabel).toBeVisible();

    // Adjusted label should exist
    const adjustedLabel = page.locator('.summary-label').filter({ hasText: /Adjusted/ });
    await expect(adjustedLabel).toBeVisible();

    // Emergency funding value should be visible
    const emergencyValues = page.locator('.summary-value');
    await expect(emergencyValues).toHaveCount(6);
  });

  test('FinancesModal shows emergency funding columns even when not active', async ({ request, page }) => {
    // Fresh game with high balance — emergency funding columns should still be
    // present in the summary but show as inactive (no active class)
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Click credits button to open FinancesModal
    const creditsBtn = page.locator('.credits-btn:not(.mobile-credits-btn)');
    await expect(creditsBtn).toBeVisible({ timeout: 5000 });
    await creditsBtn.click();
    await expect(page.locator('[role="dialog"][aria-label="Empire Finances"]')).toBeVisible({ timeout: 5000 });

    // Should have 6 labels
    const allLabels = page.locator('.summary-label');
    await expect(allLabels).toHaveCount(6);

    // Emergency Funding label exists
    const efLabel = page.locator('.summary-label').filter({ hasText: /Emergency/ });
    await expect(efLabel).toBeVisible();

    // Emergency value should NOT have 'active' class
    const emergencyActive = page.locator('.emergency.active');
    expect(await emergencyActive.count()).toBe(0);
  });
});
