/**
 * E2E test: orbiting fleet shows all ships, cancel orbit works.
 *
 * Verifies:
 * 1. Multiple troop ships sent to orbit appear as a single orbiting fleet entry
 * 2. Cancel one ship from orbit returns it to star level
 * 3. Cancel All removes every orbiting ship
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, getGameState, waitForReady } from './fixtures/api.js';
import type { Ship, ShipDesign } from '@mooo/shared';

interface GalaxyData {
  stars: Array<{ id: number }>;
  planets: {
    owned: Record<string, { id: number; owner_id: number; star_id: number; name: string }>;
    explored: Record<string, { id: number; owner_id: number; star_id: number; name: string }>;
  };
  ships: { own: Ship[] };
  config: {
    shipDesigns: ShipDesign[];
  };
}

interface GameStateData {
  planets: {
    owned: Record<string, { id: number; owner_id: number }>;
    explored: Record<string, { id: number; owner_id: number }>;
  };
  ships: { own: Ship[] };
  config: { shipDesigns: ShipDesign[] };
}

test.describe('Orbiting Fleet & Cancel Orbit', () => {
  test.setTimeout(120_000);

  test('multiple ships orbit enemy planet, cancel individual and cancel all', async ({
    page,
    request,
  }) => {
    // Create combat arena
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    // Find P2's planet target
    const exploredPlanets = galaxyData.planets.explored;
    const p2PlanetKeys = Object.keys(exploredPlanets).filter(
      (id) => exploredPlanets[id].owner_id === 2
    );
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    const targetPlanetId = Number(p2PlanetKeys[0]);

    // Move P2's armed ships to a neutral planet so invasion isn't blocked
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const neutralPlanetId = Number(
      Object.keys(exploredPlanets).find((id: string) => exploredPlanets[id].owner_id === null)
    );
    const _p2Designs = new Map(p2State.config.shipDesigns.map((d) => [d.id, d]));
    const p2ArmedShips = p2State.ships.own.filter(
      (s) =>
        s.design &&
        s.design.components.some((c) =>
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

    const designMap = new Map(galaxyData.config.shipDesigns.map((d) => [d.id, d]));
    const troopShips = galaxyData.ships.own.filter((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(troopShips.length).toBeGreaterThanOrEqual(3);

    // --- Send 3 ships to orbit ---
    const orbitShipIds = troopShips.slice(0, 3).map((s) => s.id);
    const landRes = await request.post(`${apiBaseUrl()}/api/land_troops`, {
      data: {
        currentPlayer: 1,
        ship_ids: orbitShipIds,
        dest_planet_id: targetPlanetId,
      },
    });
    expect(landRes.status()).toBe(200);
    const landBody = await landRes.json();
    expect(landBody.ship_ids.length).toBe(3);

    // Verify all 3 ships are now at planet type
    let updatedState = (await getGameState(request, 1)) as GameStateData;
    const orbitingShips = updatedState.ships.own.filter(
      (s) => s.location_type === 'planet' && s.location_id === targetPlanetId
    );
    expect(orbitingShips.length).toBe(3);

    // --- Load UI and verify orbiting fleet shows "3 ships" ---
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    const starId = galaxyData.stars[0].id;
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // The orbiting section should exist
    const orbitingSection = page.locator('.fleet-group-orbiting');
    await expect(orbitingSection).toBeVisible({ timeout: 5_000 });
    expect(await orbitingSection.count()).toBe(1);

    // Fleet meta should mention "3 ships"
    const fleetMeta = orbitingSection.locator('.fleet-meta');
    const metaText = await fleetMeta.textContent();
    expect(metaText).toContain('3 ships');

    // Only one ship row should be visible (the first ship)
    const orbitShipRows = page.locator('.fleet-group-orbiting .ship-row');
    expect(await orbitShipRows.count()).toBe(1);

    // Cancel All button should exist
    const cancelAllBtn = page.locator('.orbit-cancel-all');
    await expect(cancelAllBtn).toBeVisible();

    // --- Cancel one ship via API, verify UI updates ---
    await request.post(`${apiBaseUrl()}/api/cancel_orbit`, {
      data: {
        currentPlayer: 1,
        ship_id: orbitShipIds[0],
      },
    });

    // Reload game state via UI
    updatedState = (await getGameState(request, 1)) as GameStateData;
    const stillOrbiting = updatedState.ships.own.filter(
      (s) => s.location_type === 'planet' && s.location_id === targetPlanetId
    );
    expect(stillOrbiting.length).toBe(2);

    // The cancelled ship should be back at star level
    const cancelledShip = updatedState.ships.own.find((s) => s.id === orbitShipIds[0]);
    expect(cancelledShip?.location_type).toBe('star');

    // Page may not reflect the change until refresh, so reload
    await page.reload();
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Now the orbiting fleet meta should show "2 ships"
    const updatedMeta = page.locator('.fleet-group-orbiting .fleet-meta');
    await expect(updatedMeta).toBeVisible({ timeout: 5_000 });
    const updatedMetaText = await updatedMeta.textContent();
    expect(updatedMetaText).toContain('2 ships');

    // --- Click Cancel All and verify all orbiting ships are removed ---
    const cancelBtn = page.locator('.orbit-cancel-all');
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();
    await page.waitForTimeout(1000);

    // Reload game data to verify
    updatedState = (await getGameState(request, 1)) as GameStateData;
    const remainingOrbiting = updatedState.ships.own.filter(
      (s) => s.location_type === 'planet' && s.location_id === targetPlanetId
    );
    expect(remainingOrbiting.length).toBe(0);

    // All orbit Ship IDs should now be at star level
    for (const sid of orbitShipIds.slice(1)) {
      const sh = updatedState.ships.own.find((s) => s.id === sid);
      expect(sh?.location_type).toBe('star');
    }

    // UI should no longer show orbiting section (no more orbiting ships)
    const sectionAfter = page.locator('.fleet-group-orbiting');
    expect(await sectionAfter.count()).toBe(0);
  });
});
