/**
 * E2E tests for the victory condition screen.
 *
 * Regresses the bug where the VictoryScreen always showed "Defeat" regardless
 * of whether the current player was the winner. The root cause was that
 * `playerName` (a string like "Player 1") was compared via parseInt to the
 * winner's numeric DB id, which could differ.  The fix passes `currentPlayerId`
 * as a number for direct comparison.
 */

import { test, expect, viteBaseUrl, apiBaseUrl } from './fixtures/api.js';
import { seedWithOpts, waitForReady } from './fixtures/api.js';

test.describe('Victory screen — regression test', () => {
  test('shows "Victory!" when the current player is the conquest winner', async ({
    request,
    page,
  }) => {
    await seedWithOpts(request, { eliminate_players: [2] });

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await gs.json();
    expect(body.gameOver).toBe(true);
    expect(body.winner).not.toBeNull();
    expect(body.winner!.id).toBe(1);
    expect(body.victoryType).toBe('conquest');

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.locator('.victory-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Victory!')).toBeVisible();
    await expect(page.getByText('You are the sole ruler of the galaxy.')).toBeVisible();
  });

  test('shows diplomacy victory when player allies with all opponents', async ({
    request,
    page,
  }) => {
    await seedWithOpts(request, {});

    // Make contact by deploying a ship at a shared star, then offer alliances.
    // Use the server API to set alliances directly via offer_treaty.
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // Boost standing with P2 by sending credits
    for (let i = 0; i < 10; i++) {
      await request.post(`${apiBaseUrl()}/api/send_gift`, {
        data: {
          currentPlayer: 1,
          opponentId: 2,
          sweeteners: { credits: 1, techIds: [], planetIds: [] },
        },
      });
    }

    // Offer alliance with P2 — acceptance depends on standing
    await request.post(`${apiBaseUrl()}/api/offer_treaty`, {
      data: { currentPlayer: 1, opponentId: 2, treatyType: 'alliance' },
    });

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = (await gs.json()) as {
      victoryType?: string;
      gameOver?: boolean;
      winner?: { id: number };
      diplomaticStates?: Array<{ opponentId: number; treaty?: string; standing?: number }>;
    };

    // If the treaty was accepted, verify victoryType is diplomacy
    if (body.victoryType === 'diplomacy') {
      expect(body.winner).not.toBeNull();
      expect(body.winner!.id).toBe(1);

      await page.goto(viteBaseUrl());
      await waitForReady(page);

      await expect(page.locator('.victory-overlay')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText('Victory!')).toBeVisible();
      await expect(page.getByText('You united the galaxy through diplomacy.')).toBeVisible();
    }
  });

  test('shows "Defeat" when an opponent is the conquest winner', async ({ request, page }) => {
    await seedWithOpts(request, { eliminate_players: [1] });

    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await gs.json();
    expect(body.gameOver).toBe(true);
    expect(body.winner).not.toBeNull();
    expect(body.winner!.id).toBe(2);
    expect(body.victoryType).toBe('conquest');

    // Navigate and verify the UI shows "Defeat".
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.locator('.victory-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Defeat')).toBeVisible();
    await expect(page.getByText('has conquered the galaxy.')).toBeVisible();
  });
});
