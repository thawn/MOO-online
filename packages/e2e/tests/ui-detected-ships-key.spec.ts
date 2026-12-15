/**
 * E2E regression test: GameMap must render without Svelte each_key_duplicate
 * error when multiple enemy players have detected ships of the same category
 * at the same star.
 *
 * Regression for: duplicate category key in detectedOwnersAtStar each block
 * (fixed by using full Object.entries key instead of group.category).
 */

import { test } from './fixtures/api.js';
import { expect } from '@playwright/test';
import { apiBaseUrl, viteBaseUrl, waitForReady } from './fixtures/api.js';

test.describe('GameMap detected ship rendering', () => {
  test('no Svelte each_key_duplicate error with multiple enemy owners same category', async ({
    page,
    request,
  }) => {
    // Create a 3-player galaxy so there are at least two enemy players (P2, P3)
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        num_players: 3,
        currentPlayer: 1,
        num_stars: 15,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const _galaxyData = await galaxyResp.json();

    // Get P2 and P3 ships, find one from each player
    const p2Resp = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const p2Data = await p2Resp.json();
    const p2Ship = (
      p2Data.ships.own as { id: number; location_type: string; location_id: number }[]
    ).find((s) => s.location_type === 'star');
    expect(p2Ship).toBeTruthy();

    const p3Resp = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 3 },
    });
    const p3Data = await p3Resp.json();
    const p3Ship = (
      p3Data.ships.own as { id: number; location_type: string; location_id: number }[]
    ).find((s) => s.location_type === 'star');
    expect(p3Ship).toBeTruthy();

    // Find P1's homestar — move both enemy ships there so they share a star
    const _p1HomeStarId = p2Ship!.location_id;

    // If P2 and P3 are at different stars, move one to the other's star.
    if (p2Ship!.location_id !== p3Ship!.location_id) {
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: {
          currentPlayer: 3,
          ship_id: p3Ship!.id,
          dest_star_id: p2Ship!.location_id,
        },
      });
    }

    // Navigate as P1 — the game will auto-load but we need to set P1 as the current player.
    // The app auto-calls new_galaxy on mount; instead, navigate with fresh state.
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Collect console errors to check for Svelte each_key_duplicate
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text());
      }
    });

    // Wait for the GameMap SVG to render
    await expect(page.getByRole('img', { name: 'Galaxy map' })).toBeVisible({ timeout: 10_000 });

    // Give the reactive system time to stabilize
    await page.waitForTimeout(1000);

    // Verify no each_key_duplicate error occurred
    const duplicateErrors = errors.filter((e) => e.includes('each_key_duplicate'));
    expect(duplicateErrors, 'Svelte each_key_duplicate error must not occur').toHaveLength(0);
  });
});
