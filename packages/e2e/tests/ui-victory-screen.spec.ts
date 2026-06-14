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
  test('shows "Victory!" when the current player is the winner', async ({ request, page }) => {
    // Seed a galaxy where P2 has no planets, so P1 is the sole remaining player.
    await seedWithOpts(request, { eliminate_players: [2] });

    // Verify server reports P1 as the winner.
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await gs.json();
    expect(body.gameOver).toBe(true);
    expect(body.winner).not.toBeNull();
    expect(body.winner!.id).toBe(1);

    // Navigate as P1 and verify the UI shows "Victory!".
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.locator('.victory-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Victory!')).toBeVisible();
    await expect(page.getByText('You are the sole ruler of the galaxy.')).toBeVisible();
  });

  test('shows "Defeat" when an opponent is the winner', async ({ request, page }) => {
    // Seed with P1 eliminated so P2 is the sole remaining player.
    await seedWithOpts(request, { eliminate_players: [1] });

    // Verify server reports P2 as the winner.
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const body = await gs.json();
    expect(body.gameOver).toBe(true);
    expect(body.winner).not.toBeNull();
    expect(body.winner!.id).toBe(2);

    // Navigate and verify the UI shows "Defeat".
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.locator('.victory-overlay')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Defeat')).toBeVisible();
    await expect(page.getByText('has conquered the galaxy.')).toBeVisible();
  });
});
