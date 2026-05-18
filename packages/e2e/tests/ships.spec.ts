/**
 * E2E tests for ship-related API endpoints and UI.
 *
 * API tests hit the running Fastify server directly.
 * UI tests use Playwright to interact with the Svelte frontend.
 */

import { test, expect } from '@playwright/test';

const API = 'http://localhost:3000';

// ── helpers ──────────────────────────────────────────────────────────────────

async function waitForReady(page: import('@playwright/test').Page) {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}

async function newGalaxy(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
  });
  expect(res.ok()).toBe(true);
  return res.json();
}

// ── API: /api/create_ship_design ──────────────────────────────────────────────

test.describe('API: create_ship_design', () => {
  test.beforeEach(async ({ request }) => {
    await newGalaxy(request);
  });

  test('creates a custom ship design', async ({ request }) => {
    const res = await request.post(`${API}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'E2E Scout',
        hull_size: 'small',
        components: ['ftl_drive', 'weapon_laser'],
      },
    });
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body.design.name).toBe('E2E Scout');
    expect(body.design.hull_size).toBe('small');
    expect(body.design.components).toContain('ftl_drive');
  });

  test('rejects invalid hull size', async ({ request }) => {
    const res = await request.post(`${API}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'Bad',
        hull_size: 'notasize',
        components: [],
      },
    });
    expect(res.status()).toBe(400);
  });

  test('design appears in game state config.shipDesigns', async ({ request }) => {
    await request.post(`${API}/api/create_ship_design`, {
      data: {
        currentPlayer: 1,
        name: 'My Cruiser',
        hull_size: 'medium',
        components: ['ftl_drive', 'weapon_laser'],
      },
    });

    const stateRes = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await stateRes.json();
    const names = state.config.shipDesigns.map((d: { name: string }) => d.name);
    expect(names).toContain('My Cruiser');
  });
});

// ── API: /api/build_ship ──────────────────────────────────────────────────────

test.describe('API: build_ship', () => {
  let planetId: number;
  let designId: number;

  test.beforeEach(async ({ request }) => {
    const state = await newGalaxy(request);
    const ownedPlanets = Object.values(state.planets.owned) as { id: number }[];
    planetId = ownedPlanets[0].id;
    designId = state.config.shipDesigns[0].id;
  });

  test('adds a ship to the build queue', async ({ request }) => {
    const res = await request.post(`${API}/api/build_ship`, {
      data: { currentPlayer: 1, planet_id: planetId, design_id: designId },
    });
    expect(res.ok()).toBe(true);
    const body = await res.json();
    expect(body.queue_item_id).toBeGreaterThan(0);

    // Verify it shows up in the build queue in game state
    const state = await (await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    })).json();
    const queue = state.config.shipBuildQueues[String(planetId)];
    expect(queue).toBeDefined();
    expect(queue.length).toBeGreaterThan(0);
  });

  test('rejects build on enemy planet', async ({ request }) => {
    const res = await request.post(`${API}/api/build_ship`, {
      data: { currentPlayer: 2, planet_id: planetId, design_id: designId },
    });
    expect(res.status()).toBe(403);
  });
});

// ── API: /api/move_ship ───────────────────────────────────────────────────────

test.describe('API: move_ship', () => {
  test('rejects moving a non-existent ship', async ({ request }) => {
    await newGalaxy(request);
    const res = await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: 99999, dest_star_id: 1 },
    });
    expect(res.status()).toBe(404);
  });

  test('rejects move with no destination', async ({ request }) => {
    await newGalaxy(request);
    const res = await request.post(`${API}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: 1 },
    });
    expect(res.status()).toBe(400);
  });
});

// ── API: game state includes ships ────────────────────────────────────────────

test.describe('API: game state ships field', () => {
  test('game state response includes ships object with own/detected/spotted arrays', async ({ request }) => {
    await newGalaxy(request);
    const res = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    expect(res.ok()).toBe(true);
    const state = await res.json();
    expect(state.ships).toBeDefined();
    expect(Array.isArray(state.ships.own)).toBe(true);
    expect(Array.isArray(state.ships.detected)).toBe(true);
    expect(Array.isArray(state.ships.spotted)).toBe(true);
  });

  test('each player starts with 2 scouts and 1 colony ship', async ({ request }) => {
    const state = await newGalaxy(request);
    // Player 1 own ships
    const ownShips = state.ships.own as { name: string }[];
    expect(ownShips.length).toBe(3);
    const scoutCount = ownShips.filter(s => s.name === 'Scout').length;
    const colonyCount = ownShips.filter(s => s.name === 'Colony Ship').length;
    expect(scoutCount).toBe(2);
    expect(colonyCount).toBe(1);
  });

  test('config.shipDesigns includes predefined designs', async ({ request }) => {
    await newGalaxy(request);
    const res = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await res.json();
    expect(state.config.shipDesigns.length).toBeGreaterThan(0);
    const predefined = state.config.shipDesigns.filter((d: { is_predefined: number }) => d.is_predefined === 1);
    expect(predefined.length).toBeGreaterThan(0);
  });
});

// ── UI: ship panel ────────────────────────────────────────────────────────────

test.describe('UI: ship panel', () => {
  test.beforeEach(async ({ request, page }) => {
    await newGalaxy(request);
    await page.goto('/');
    await waitForReady(page);
  });

  test('ship panel renders without error at a selected star', async ({ page, request }) => {
    // Get homeworld star ID from API — scouts are spawned there
    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const homeworldStarId = ownedPlanets[0].star_id;

    // Use the test hook exposed by App.svelte to select the star programmatically
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    // Wait for the hint to disappear — confirms DOM has updated after selectStar
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // ShipPanel only renders when shipsAtStar.length > 0; no error banner should appear
    await expect(page.locator('.error-banner')).toBeHidden();
  });

  test('move mode: clicking Move shows prompt and cancel dismisses it', async ({ page, request }) => {
    // Get homeworld star ID from API — scouts are spawned there
    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const homeworldStarId = ownedPlanets[0].star_id;

    // Click the homeworld star directly using data-star-id attribute
    // Use the __selectStar test hook exposed by App.svelte
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    // Wait for DOM update: hint disappears when a star is selected
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 3000 });
    expect(moveBtn).not.toBeNull();

    // Click Move — move prompt should appear
    await moveBtn.click();
    await expect(page.locator('.move-prompt')).toBeVisible();

    // The map SVG should enter move-mode class
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Cancel dismisses move mode
    await page.locator('.cancel-btn').click();
    await expect(page.locator('.move-prompt')).toBeHidden();
    await expect(page.locator('svg.move-mode')).toBeHidden();
  });

  test('move mode: clicking a destination star issues move order and ship enters transit', async ({ page, request }) => {
    // Need at least 2 stars so we can pick a destination
    const newState = await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 15, num_players: 2 },
    });
    expect(newState.ok()).toBe(true);
    await page.reload();
    await waitForReady(page);

    // Get homeworld star ID from API
    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    expect(ownedPlanets.length).toBeGreaterThan(0);
    const homeworldStarId = ownedPlanets[0].star_id;

    // Click the homeworld star directly (use __selectStar test hook)
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    // Wait for DOM update: hint disappears when a star is selected
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 3000 });

    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();

    // Click the first destination star (non-origin — has class 'destination')
    const destStar = page.locator('g.star-group.destination').first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('click');

    // Move mode should end and no error banner
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('.error-banner')).toBeHidden();

    // The moved ship should now be in transit (location_type = 'transit') via API
    const gsAfter = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gsBody = await gsAfter.json();
    const ships = gsBody.ships.own as { location_type: string }[];
    const hasTransit = ships.some((s) => s.location_type === 'transit');
    expect(hasTransit).toBe(true);
  });

  test('cancel dispatch: dispatched ship returns to the origin star (regression)', async ({ page, request }) => {
    // Need enough stars to have a distinct destination
    const newState = await request.post(`${API}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 15, num_players: 2 },
    });
    expect(newState.ok()).toBe(true);
    await page.reload();
    await waitForReady(page);

    // Get homeworld star from API
    const gs = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const ownedPlanets = Object.values(state.planets.owned) as { star_id: number }[];
    const homeworldStarId = ownedPlanets[0].star_id;
    const shipsBefore = state.ships.own as { id: number; location_type: string; location_id: number }[];
    const countBefore = shipsBefore.length;

    // Select the homeworld star
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 10_000 });
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Click Move on a ship, then click a destination star to dispatch it
    const moveBtn = page.locator('.ship-row button', { hasText: 'Move' }).first();
    await expect(moveBtn).toBeVisible({ timeout: 3000 });
    await moveBtn.click();
    await expect(page.locator('svg.move-mode')).toBeVisible();
    const destStar = page.locator('g.star-group.destination').first();
    await expect(destStar).toBeVisible();
    await destStar.dispatchEvent('click');
    await expect(page.locator('svg.move-mode')).toBeHidden({ timeout: 10_000 });

    // Re-select homeworld star so the transit section is visible
    await page.evaluate((id) => (window as any).__selectStar(id), homeworldStarId);

    // Cancel Dispatch button should be visible (ship has dispatched_this_turn = 1)
    const cancelBtn = page.locator('button.cancel-dispatch-btn').first();
    await expect(cancelBtn).toBeVisible({ timeout: 5_000 });

    // Click Cancel Dispatch
    await cancelBtn.click();

    // Wait for UI to refresh
    await page.waitForTimeout(500);

    // Ship count must be unchanged — ship was NOT deleted, it returned to star
    const gsAfter = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const shipsAfter = (await gsAfter.json()).ships.own as { id: number; location_type: string; location_id: number }[];
    expect(shipsAfter.length).toBe(countBefore);

    // The cancelled ship must now be at the homeworld star with location_type='star'
    const transitAfter = shipsAfter.filter((s) => s.location_type === 'transit');
    expect(transitAfter.length).toBe(0);

    const atHomeworld = shipsAfter.filter((s) => s.location_type === 'star' && s.location_id === homeworldStarId);
    expect(atHomeworld.length).toBe(countBefore); // all ships back at home star
  });
});
