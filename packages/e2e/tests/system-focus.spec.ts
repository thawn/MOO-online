/**
 * E2E tests for system-wide focus.
 *
 * Verifies that system_focus on a star overrides the player's empire_focus
 * when auto-switching a planet's focus at end of turn.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, nextTurn, getGameState } from './fixtures/api.js';

test.describe('system_focus overrides empire_focus on auto-switch', () => {
  test('planet auto-switches to system_focus instead of empire_focus at max industry', async ({
    request,
  }) => {
    await seedTestGalaxy(request);

    // Set empire_focus to 'shipResources'
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });

    // Get planet 1 to know its star id
    const stateBefore = await getGameState(request, 1);
    const planet = (stateBefore as any).planets.owned['1'];
    const starId = planet.star_id as number;

    // Set system_focus on planet's star to 'researchResources'
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, stars: { [starId]: { system_focus: 'researchResources' } } },
    });

    // Verify the system_focus was stored
    const stateAfterFocusSet = await getGameState(request, 1);
    const star = (stateAfterFocusSet as any).stars.find((s: any) => s.id === starId);
    expect(star).toBeDefined();
    expect(star.system_focus).toBe('researchResources');

    // Set planet to industry focus with max industry already reached
    // Force planet to be at max industry so auto-switch triggers
    const stats = planet.stats;
    const _maxIndustry = stats?.max_industry;
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planet.id]: {
            focus: 'industryResources',
            industryResources: 100,
            ecoResources: 0,
            shipResources: 0,
            defenseResources: 0,
            researchResources: 0,
          },
        },
      },
    });

    // Advance enough turns for industry to cap
    for (let i = 0; i < 30; i++) {
      await nextTurn(request, 1);
      const state = await getGameState(request, 1);
      const p = (state as any).planets.owned[String(planet.id)];
      if (!p) break;
      if (p.focus !== 'industryResources') break;
    }

    const finalState = await getGameState(request, 1);
    const finalPlanet = (finalState as any).planets.owned[String(planet.id)];

    // Planet should have switched to system_focus ('researchResources'), not empire_focus ('shipResources')
    expect(finalPlanet.focus).toBe('researchResources');
  });

  test('clearing system_focus (setting to null) reverts to empire_focus behavior', async ({
    request,
  }) => {
    await seedTestGalaxy(request);

    // Set empire_focus and system_focus
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });

    const stateBefore = await getGameState(request, 1);
    const planet = (stateBefore as any).planets.owned['1'];
    const starId = planet.star_id as number;

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, stars: { [starId]: { system_focus: 'defenseResources' } } },
    });

    // Now clear system_focus
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, stars: { [starId]: { system_focus: null } } },
    });

    const stateAfterClear = await getGameState(request, 1);
    const star = (stateAfterClear as any).stars.find((s: any) => s.id === starId);
    expect(star.system_focus).toBeNull();

    // Set planet to industry focus
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [planet.id]: {
            focus: 'industryResources',
            industryResources: 100,
            ecoResources: 0,
            shipResources: 0,
            defenseResources: 0,
            researchResources: 0,
          },
        },
      },
    });

    // Advance turns until auto-switch triggers
    for (let i = 0; i < 30; i++) {
      await nextTurn(request, 1);
      const state = await getGameState(request, 1);
      const p = (state as any).planets.owned[String(planet.id)];
      if (!p) break;
      if (p.focus !== 'industryResources') break;
    }

    const finalState = await getGameState(request, 1);
    const finalPlanet = (finalState as any).planets.owned[String(planet.id)];

    // With system_focus cleared, should switch to empire_focus ('shipResources')
    expect(finalPlanet.focus).toBe('shipResources');
  });
});
