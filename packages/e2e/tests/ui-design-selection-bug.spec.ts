/**
 * E2E test that reproduces the design selection reset bug.
 * 
 * Bug description: After selecting a ship design and clicking "Queue Build",
 * the selected design ID is incorrectly reset to 1 (colony base) instead of
 * the user's selection. This happens because the $effect in ShipPanel.svelte
 * incorrectly resets selectedDesignId when the designs array changes.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl } from './fixtures/api.js';

test.describe('Design selection bug reproduction', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 5, num_players: 2 },
    });
    await page.goto(viteBaseUrl());
    await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
    
    // Select the homeworld star to open ShipPanel
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json() as Record<string, any>;
    const ownedPlanets = Object.values(state.planets.owned as Record<string, { id: number; star_id: number }>);
    const homeworldStarId = ownedPlanets[0].star_id;
    
    await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
  });

  test('should preserve user-selected design through Queue Build', async ({ page, request }) => {
    // Get the ship designs from the API to know which one is NOT the colony base
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json() as Record<string, any>;
    const shipDesigns = state.config.shipDesigns as Array<{ id: number; name: string }>;
    
    // Find a design that is NOT the colony base (design_id: 1)
    const nonColonyDesign = shipDesigns.find(d => d.id !== 1);
    if (!nonColonyDesign) {
      throw new Error('No ship designs available except colony base');
    }
    
    // Select the non-colony design from the dropdown
    // Use index 1 if available (usually index 0 is colony base, index 1 is something else)
    const designIndex = shipDesigns.findIndex(d => d.id === nonColonyDesign.id);
    expect(designIndex).toBeGreaterThan(-1);
    
    // Select the design using its index
    await page.selectOption('#build-design-select', { index: designIndex });
    
    // Verify the dropdown shows the correct design
    const selectedDesignId = await page.locator('#build-design-select').evaluate((el: HTMLSelectElement) => el.value);
    expect(selectedDesignId).toBe(String(nonColonyDesign.id));
    
    // Click Queue Build button
    await page.locator('.build-btn').click();
    
    // Wait for the build to complete
    await expect.poll(async () => {
      const queueItems = page.locator('.queue-item');
      return queueItems.count();
    }, { timeout: 10_000 }).toBeGreaterThan(0);
    
    // Check the API to verify the correct design was queued
    const queueState = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const queueData = await queueState.json() as Record<string, any>;
    const starId = String(nonColonyDesign.id); // Using design id as key placeholder
    
    // Find the build queue for the homeworld star
    const shipBuildQueues = queueData.config.shipBuildQueues as Record<string, Array<{ design_id: number }>>;
    const starQueue = Object.values(shipBuildQueues).find(q => q && q.length > 0);
    
    expect(starQueue).toBeDefined();
    expect(starQueue!.length).toBeGreaterThan(0);
    
    // THIS IS THE BUG: design_id should be nonColonyDesign.id, but it's 1
    const queuedDesignId = starQueue![0].design_id;
    expect(queuedDesignId).toBe(nonColonyDesign.id), 
      `Expected design_id ${nonColonyDesign.id} (${nonColonyDesign.name}), but got ${queuedDesignId}`;
  });

  test('should not reset design selection when designs array changes', async ({ page, request }) => {
    // Select a design (not the colony base)
    await page.selectOption('#build-design-select', { index: 1 });
    
    const selectedDesignBefore = await page.locator('#build-design-select').evaluate((el: HTMLSelectElement) => el.value);
    
    // Queue build (this triggers gameStore.load which replaces the designs array)
    await page.locator('.build-btn').click();
    
    // Wait for the build to complete
    await expect.poll(async () => {
      const queueItems = page.locator('.queue-item');
      return queueItems.count();
    }, { timeout: 10_000 }).toBeGreaterThan(0);
    
    // Check the API to verify the design
    const queueState = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const queueData = await queueState.json() as Record<string, any>;
    const shipBuildQueues = queueData.config.shipBuildQueues as Record<string, Array<{ design_id: number }>>;
    const starQueue = Object.values(shipBuildQueues).find(q => q && q.length > 0);
    
    const queuedDesignId = starQueue![0].design_id;
    
    // The design should NOT be 1 (colony base)
    expect(queuedDesignId).toBeGreaterThan(1),
      `Design was incorrectly reset to ${queuedDesignId} (colony base). Selected: ${selectedDesignBefore}`;
  });
});