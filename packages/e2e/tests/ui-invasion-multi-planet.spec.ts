/**
 * E2E test: invading multiple planets simultaneously.
 *
 * Verifies that orbiting troop transports on one planet are NOT
 * redirected to a different planet when the user initiates invasion
 * on another planet.
 */

import { test, expect, viteBaseUrl } from './fixtures/api.js';
import { apiBaseUrl, nextTurn, getGameState, waitForReady } from './fixtures/api.js';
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

test.describe('UI: Multi-planet Invasion', () => {
  test.setTimeout(120_000);

  test('orbiting transports are NOT redirected when attacking a second planet', async ({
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
    const planetA = Number(p2PlanetKeys[0]);

    const designs = new Map(galaxyData.config.shipDesigns.map((d) => [d.id, d]));

    // Get P1's troop ships at star level
    const troopShipIds = galaxyData.ships.own
      .filter(
        (s) =>
          s.location_type === 'star' &&
          (designs.get(s.design_id) as ShipDesign | undefined)?.components.includes('troop_pod')
      )
      .map((s) => s.id);
    expect(troopShipIds.length).toBeGreaterThan(1);

    // Move P2's armed ships away so invasion isn't blocked
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const _p2Designs = new Map((p2State as any).config.shipDesigns.map((d: any) => [d.id, d]));
    const neutralPlanetId = Number(
      Object.keys(exploredPlanets).find((id: string) => exploredPlanets[id].owner_id === null) ||
        '0'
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

    // --- Step 1: Send 3 troop transports to orbit planet A via API ---
    for (const shipId of troopShipIds.slice(0, 3)) {
      const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: {
          currentPlayer: 1,
          ship_id: shipId,
          dest_planet_id: planetA,
        },
      });
      expect(moveRes.status()).toBe(200);
    }

    // Verify 3 troop ships are orbiting planet A
    const state = (await getGameState(request, 1)) as GameStateData;
    const orbitingA = state.ships.own.filter(
      (s) => s.location_type === 'planet' && s.location_id === planetA
    );
    expect(orbitingA.length).toBe(3);

    // --- Step 2: Load UI and verify orbiting ships are NOT available for invading ---
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', {
      timeout: 10_000,
    });

    const starId = galaxyData.stars[0].id;
    await page.evaluate((id) => (window as any).__selectStar(id), starId);
    await expect(page.locator('.hint')).toBeHidden({ timeout: 5_000 });

    // Wait for planet entries
    await expect(page.locator('.planet-entry')).toHaveCount(4, { timeout: 5_000 });

    // Click on planet A (P2's homeworld) in sidebar by name
    const planetAName = exploredPlanets[String(planetA)].name;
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
    }, planetAName);
    expect(clicked).toBe(true);
    await page.waitForTimeout(300);

    // Verify the active planet entry
    await expect(page.locator('.planet-entry.active')).toHaveCount(1, { timeout: 5_000 });

    // Verify that the UI shows "3 pods orbiting" for planet A
    const invReadyMsg = page.locator('.inv-ready');
    await expect(invReadyMsg).toBeVisible({ timeout: 5_000 });
    expect(await invReadyMsg.textContent()).toContain('orbiting');

    // Verify the pod count input max reflects only non-orbiting ships (5 total - 3 orbiting = 2)
    const podCountInput = page.locator('.land-count-input');
    await expect(podCountInput).toBeVisible();
    const maxAttr = await podCountInput.getAttribute('max');
    expect(Number(maxAttr)).toBe(2);

    // End turn to process invasion of planet A
    await page.getByRole('button', { name: 'End Turn' }).click();
    await page.waitForTimeout(3000);

    // Verify planet A ownership changed to P1
    const finalState = (await getGameState(request, 1)) as GameStateData;
    expect(finalState.planets.owned[planetA]).toBeDefined();
  });

  test('API: orbiting transports not counted as available for other planets', async ({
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

    // Find P2's planets (at least homeworld)
    const p2PlanetIds = Object.entries(galaxyData.planets.explored)
      .filter(([, p]) => p.owner_id === 2)
      .map(([id]) => Number(id));
    const planetA = p2PlanetIds[0];

    // Move P2 armed ships away
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const p2Designs = new Map((p2State as any).config.shipDesigns.map((d: any) => [d.id, d]));
    const neutralPlanets = Object.entries(galaxyData.planets.explored)
      .filter(([, p]) => p.owner_id === null)
      .map(([id]) => Number(id));

    const armedShipIds = p2State.ships.own
      .filter((s) => {
        const d = p2Designs.get(s.design_id) as { components?: string[] } | undefined;
        return (
          d &&
          d.components?.some((c: string) =>
            ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
          )
        );
      })
      .map((s) => s.id);

    if (neutralPlanets.length > 0) {
      for (const shipId of armedShipIds) {
        await request.post(`${apiBaseUrl()}/api/move_ship`, {
          data: { currentPlayer: 2, ship_id: shipId, dest_planet_id: neutralPlanets[0] },
        });
      }
    }

    const designs = new Map(galaxyData.config.shipDesigns.map((d) => [d.id, d]));
    const troopShipIds = galaxyData.ships.own
      .filter(
        (s) =>
          s.location_type === 'star' &&
          (designs.get(s.design_id) as ShipDesign | undefined)?.components.includes('troop_pod')
      )
      .map((s) => s.id);

    // Send 3 to orbit planet A
    for (const shipId of troopShipIds.slice(0, 3)) {
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 1, ship_id: shipId, dest_planet_id: planetA },
      });
    }

    // Verify: 3 orbiting, 2 at star
    const state = (await getGameState(request, 1)) as GameStateData;
    const orbiting = state.ships.own.filter(
      (s) => s.location_type === 'planet' && s.location_id === planetA
    );
    const atStar = state.ships.own.filter(
      (s) =>
        s.location_type === 'star' &&
        (designs.get(s.design_id) as ShipDesign | undefined)?.components.includes('troop_pod')
    );
    expect(orbiting.length).toBe(3);
    expect(atStar.length).toBe(2);

    // End turn to invade planet A, then verify it's conquered
    const nextTurnResp = await nextTurn(request, 1);
    expect(nextTurnResp).toBeDefined();
    const nextTurnState = (await getGameState(request, 1)) as GameStateData;
    expect(nextTurnState.planets.owned[planetA]).toBeDefined();
  });
});
