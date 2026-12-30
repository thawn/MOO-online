/**
 * UI-based e2E test for invasion via troop pods.
 *
 * Verifies the complete invasion flow through the web UI:
 * 1. Navigate to combat arena star
 * 2. Click on the enemy planet in sidebar
 * 3. Set pod count and click "Invade"
 * 4. See "X pods orbiting" confirmation
 * 5. Click "End Turn"
 * 6. Verify planet ownership changed
 */

import {
  test,
  expect,
  viteBaseUrl,
  apiBaseUrl,
  getGameState,
  waitForReady,
} from './fixtures/api.js';

test.describe('UI: Invasion via Troop Pods', () => {
  test('invade enemy planet through UI and verify ownership change after End Turn', async ({
    page,
    request,
  }) => {
    // Create a combat arena (single star, two players, troop pod ships)
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as any;

    // Find P2's planet target, move armed ships to a neutral planet
    const exploredPlanets = galaxyData.planets.explored;
    const p2PlanetKeys = Object.keys(exploredPlanets).filter(
      (id) => exploredPlanets[id].owner_id === 2
    );
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    const enemyPlanetId = Number(p2PlanetKeys[0]);

    // Move P2's armed ships to a neutral planet so they don't block invasion
    const p2State = await getGameState(request, 2);
    const _p2Designs = new Map((p2State as any).config.shipDesigns.map((d: any) => [d.id, d]));
    const neutralPlanetId = Number(
      Object.keys(exploredPlanets).find((id: string) => exploredPlanets[id].owner_id === null)
    );
    const p2ArmedShips = (p2State as any).ships.own.filter(
      (s: any) =>
        s.design &&
        s.design.components.some((c: string) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    if (neutralPlanetId > 0) {
      for (const as of p2ArmedShips) {
        await request.post(`${apiBaseUrl()}/api/move_ship`, {
          data: { currentPlayer: 2, ship_id: as.id, dest_planet_id: neutralPlanetId },
        });
      }
    }

    const enemyPlanetName = exploredPlanets[enemyPlanetId].name;
    const starId = galaxyData.stars[0].id;
    expect(enemyPlanetId).toBeGreaterThan(0);

    // Navigate to the app
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Wait for utilities and sidebar
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    // Select the combat arena star
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Wait for planet entries to appear (4 total: 2 homeworlds + 2 neutral)
    await expect(page.locator('.planet-entry')).toHaveCount(4, { timeout: 5_000 });

    // Find the planet entry for P2's homeworld by its name.
    // Use evaluate to click the correct entry on the page side.
    const clicked = await page.evaluate((name) => {
      const entries = document.querySelectorAll('.planet-entry [class*="planet-entry-name"] span');
      for (const el of entries) {
        // Check if this span's textContent starts with the planet name (not inline rename)
        if (
          el.textContent &&
          el.textContent.startsWith(name) &&
          !el.className.includes('inline-rename') &&
          !el.className.includes('rename-display')
        ) {
          // Find the planet-entry-header to click
          const header = el.closest('.planet-entry')?.querySelector('.planet-entry-header');
          if (header) {
            (header as HTMLElement).click();
            return true;
          }
        }
      }
      return false;
    }, enemyPlanetName);

    if (!clicked) {
      throw new Error(`Could not find planet entry for "${enemyPlanetName}"`);
    }

    await page.waitForTimeout(300);

    // The active planet entry should now have the active class
    await expect(page.locator('.planet-entry.active')).toHaveCount(1, { timeout: 5_000 });

    // The Invade button should now be visible for the enemy planet
    const invadeBtn = page.locator('.invade-btn');
    await expect(invadeBtn).toBeVisible({ timeout: 5_000 });

    // Set the pod count to 3
    const podCountInput = page.locator('.land-count-input');
    await expect(podCountInput).toBeVisible();
    await podCountInput.fill('3');
    await page.waitForTimeout(100);

    // Click the Invade button and confirm the target dialog
    await invadeBtn.click();
    await expect(page.locator('.target-selection-modal')).toBeVisible({ timeout: 5_000 });
    await page.locator('.target-selection-modal button.danger').click();
    await page.waitForTimeout(500);

    // Verify confirmation message shows pods orbiting
    const invReadyMsg = page.locator('.inv-ready');
    await expect(invReadyMsg).toBeVisible({ timeout: 5_000 });
    expect(await invReadyMsg.textContent()).toContain('orbiting');

    // Click "End Turn" to process the invasion
    await page.getByRole('button', { name: 'End Turn' }).click();
    await page.waitForTimeout(3000);

    // Verify planet ownership changed via API
    const p1State = await getGameState(request, 1);
    expect((p1State as any).planets.owned[enemyPlanetId]).toBeDefined();
  });

  test('attack button unlocks invade while defender combat ships are present', async ({
    page,
    request,
  }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as any;

    const exploredPlanets = galaxyData.planets.explored;
    const p2PlanetKeys = Object.keys(exploredPlanets).filter(
      (id) => exploredPlanets[id].owner_id === 2
    );
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    const enemyPlanetId = Number(p2PlanetKeys[0]);
    const enemyPlanetName = exploredPlanets[enemyPlanetId].name;
    const starId = galaxyData.stars[0].id;

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('.planet-entry')).toHaveCount(4, { timeout: 5_000 });

    const clicked = await page.evaluate((name) => {
      const entries = document.querySelectorAll('.planet-entry [class*="planet-entry-name"] span');
      for (const el of entries) {
        if (
          el.textContent &&
          el.textContent.startsWith(name) &&
          !el.className.includes('inline-rename') &&
          !el.className.includes('rename-display')
        ) {
          const header = el.closest('.planet-entry')?.querySelector('.planet-entry-header');
          if (header) {
            (header as HTMLElement).click();
            return true;
          }
        }
      }
      return false;
    }, enemyPlanetName);
    expect(clicked).toBe(true);
    await page.waitForTimeout(300);

    // P2's starting combat ships at the star block invasion until an attack order is issued.
    await expect(page.locator('.invade-btn')).toBeHidden();
    const attackBtn = page.locator('.attack-nag-btn');
    await expect(attackBtn).toBeVisible({ timeout: 5_000 });
    await attackBtn.click();
    await expect(page.locator('.target-selection-modal')).toBeVisible({ timeout: 5_000 });
    await page.locator('.target-selection-modal button.danger').click();
    await page.waitForTimeout(500);

    await expect(page.locator('.invade-btn')).toBeVisible({ timeout: 5_000 });
  });

  test('allied warship at the target star does not hide the invade button', async ({
    page,
    request,
  }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 3,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as any;

    const exploredPlanets = galaxyData.planets.explored;
    const p2PlanetId = Number(
      Object.keys(exploredPlanets).find((id) => exploredPlanets[id].owner_id === 2)
    );
    expect(p2PlanetId).toBeGreaterThan(0);
    const enemyPlanetName = exploredPlanets[p2PlanetId].name;
    const starId = galaxyData.stars[0].id;

    // Move P2's armed ships away so only the allied P3 warships remain at the star.
    const p2State = (await getGameState(request, 2)) as any;
    const neutralPlanetId = Number(
      Object.keys(exploredPlanets).find((id) => exploredPlanets[id].owner_id === null)
    );
    expect(neutralPlanetId).toBeGreaterThan(0);
    const p2ArmedShips = p2State.ships.own.filter(
      (s: any) =>
        s.design &&
        s.design.components.some((c: string) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    for (const ship of p2ArmedShips) {
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 2, ship_id: ship.id, dest_planet_id: neutralPlanetId },
      });
    }

    const p1State = (await getGameState(request, 1)) as any;
    const p3WarshipDetected = p1State.ships.detected.some(
      (s: any) =>
        s.owner_id === 3 &&
        s.design &&
        s.design.components.some((c: string) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    expect(p3WarshipDetected).toBe(true);

    await page.route('**/api/get_player_game_data', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const p3State = body.diplomaticStates.find((d: any) => d.opponentId === 3);
      expect(p3State).toBeDefined();
      p3State.treaty = 'alliance';
      await route.fulfill({ response, json: body });
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('.planet-entry')).toHaveCount(5, { timeout: 5_000 });

    const clicked = await page.evaluate((name) => {
      const entries = document.querySelectorAll('.planet-entry [class*="planet-entry-name"] span');
      for (const el of entries) {
        if (
          el.textContent &&
          el.textContent.startsWith(name) &&
          !el.className.includes('inline-rename') &&
          !el.className.includes('rename-display')
        ) {
          const header = el.closest('.planet-entry')?.querySelector('.planet-entry-header');
          if (header) {
            (header as HTMLElement).click();
            return true;
          }
        }
      }
      return false;
    }, enemyPlanetName);
    expect(clicked).toBe(true);
    await page.waitForTimeout(300);

    await expect(page.locator('.invade-btn')).toBeVisible({ timeout: 5_000 });
  });
});
