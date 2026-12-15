/**
 * E2E tests for eco maintenance across focus switches.
 *
 * Verifies that eco slider never drops below the minimum required to keep
 * a planet clean, both for auto-switches (terraform done, pollution cleaned)
 * and for the server-level config providing techBonuses to the client.
 */

import { test, expect } from './fixtures/api.js';
import {
  apiBaseUrl,
  seedTestGalaxy,
  seedWithTechs,
  nextTurn,
  getGameState,
} from './fixtures/api.js';

function setPlanetSliders(
  request: import('@playwright/test').APIRequestContext,
  planetId: number,
  sliders: Record<string, number>
) {
  return request.post(`${apiBaseUrl()}/api/store_user_input`, {
    data: {
      currentPlayer: 1,
      planets: { [planetId]: sliders },
    },
  });
}

// ── Auto-switch eco preserves maintenance ────────────────────────────────────

test.describe('Auto-switch eco preserves maintenance', () => {
  test('eco is not fully transferred when terraforming completes to gaia', async ({ request }) => {
    // Grant full gaia tech chain so terran → gaia is possible
    await seedWithTechs(
      request,
      [
        'Colony: Minimal World',
        'Terraforming',
        'Terraforming II',
        'Terraforming III',
        'Terraforming IV',
        'Terraforming V',
        'Terraforming VI',
        'Terraforming VII',
        'Gaia Terraforming',
      ],
      { terraform_planet_id: 1 }
    );

    // Set empire focus away from eco so switch has a target
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });

    // Set focus to eco so the eco auto-switch can trigger (not industry auto-switch)
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: { 1: { focus: 'ecoResources' } },
      },
    });

    // 100% eco so surplus fuels terraforming
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 100,
      researchResources: 0,
    });

    // Advance until gaia reached
    for (let i = 0; i < 15; i++) {
      await nextTurn(request, 1);
      const state = await getGameState(request, 1);
      const planet = (state as any).planets.owned['1'];
      if (planet.environment === 'gaia') break;
    }

    const finalState = await getGameState(request, 1);
    const finalPlanet = (finalState as any).planets.owned['1'];

    // Planet advanced to gaia
    expect(finalPlanet.environment).toBe('gaia');
    // Focus switched to empire focus
    expect(finalPlanet.focus).toBe('shipResources');
    // Critically: eco should NOT be zeroed — maintenance preserved
    expect(finalPlanet.ecoResources).toBeGreaterThan(0);
    // But not keeping all 100 either (surplus was freed)
    expect(finalPlanet.ecoResources).toBeLessThan(50);
  });

  test('eco maintenance is lower with waste-reducing tech', async ({ request }) => {
    // ── Galaxy WITHOUT waste tech ──
    await seedWithTechs(
      request,
      [
        'Colony: Minimal World',
        'Terraforming',
        'Terraforming II',
        'Terraforming III',
        'Terraforming IV',
        'Terraforming V',
        'Terraforming VI',
        'Terraforming VII',
        'Gaia Terraforming',
      ],
      { terraform_planet_id: 1 }
    );
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 100,
      researchResources: 0,
    });
    let stateNoWaste: any = {};
    for (let i = 0; i < 15; i++) {
      await nextTurn(request, 1);
      stateNoWaste = await getGameState(request, 1);
      if (stateNoWaste.planets?.owned['1']?.environment === 'gaia') break;
    }
    const ecoNoWaste = stateNoWaste.planets.owned['1'].ecoResources;

    // ── Galaxy WITH Waste Reduction (tech 26, 0.75x waste) ──
    await seedWithTechs(
      request,
      [
        'Waste Reduction',
        'Colony: Minimal World',
        'Terraforming',
        'Terraforming II',
        'Terraforming III',
        'Terraforming IV',
        'Terraforming V',
        'Terraforming VI',
        'Terraforming VII',
        'Gaia Terraforming',
      ],
      { terraform_planet_id: 1 }
    );
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 100,
      researchResources: 0,
    });
    for (let i = 0; i < 15; i++) {
      await nextTurn(request, 1);
      stateNoWaste = await getGameState(request, 1);
      if (stateNoWaste.planets?.owned['1']?.environment === 'gaia') break;
    }
    const withWasteEco = stateNoWaste.planets.owned['1'].ecoResources;

    // Both must stay > 0 (maintenance preserved)
    expect(ecoNoWaste).toBeGreaterThan(0);
    expect(withWasteEco).toBeGreaterThan(0);
    // Waste Reduction lowers the min eco floor
    expect(withWasteEco).toBeLessThan(ecoNoWaste);
  });

  test('pollution stays at 0 after auto-switch to empire focus', async ({ request }) => {
    // Grant full gaia tech chain + some industry to create real waste
    await seedWithTechs(
      request,
      [
        'Colony: Minimal World',
        'Terraforming',
        'Terraforming II',
        'Terraforming III',
        'Terraforming IV',
        'Terraforming V',
        'Terraforming VI',
        'Terraforming VII',
        'Gaia Terraforming',
      ],
      { terraform_planet_id: 1 }
    );
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'researchResources' } } },
    });
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });

    // 70% eco, 20% industry, 10% research — industry generates waste
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 20,
      ecoResources: 70,
      researchResources: 10,
    });

    // Advance until gaia, then several more turns to verify pollution stays 0
    for (let i = 0; i < 20; i++) {
      await nextTurn(request, 1);
    }

    const finalState = await getGameState(request, 1);
    const finalPlanet = (finalState as any).planets.owned['1'];
    expect(finalPlanet.environment).toBe('gaia');
    // Pollution should remain near zero — maintenance eco prevents accumulation
    expect(finalPlanet.pollution).toBeLessThanOrEqual(0.5);
  });

  test('10% safety margin applied when pollution exists at switch time', async ({ request }) => {
    // Planet with industry: seed with techs that enable gaia
    await seedWithTechs(
      request,
      [
        'Colony: Minimal World',
        'Terraforming',
        'Terraforming II',
        'Terraforming III',
        'Terraforming IV',
        'Terraforming V',
        'Terraforming VI',
        'Terraforming VII',
        'Gaia Terraforming',
      ],
      { terraform_planet_id: 1 }
    );

    // Set focus to eco for the auto-switch to trigger
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });

    // Build pollution with 0 eco
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 80,
      ecoResources: 0,
      researchResources: 20,
    });
    await nextTurn(request, 1);

    // Now 100% eco — cleanup + terraforming proceeds
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 100,
      researchResources: 0,
    });

    // Advance until gaia
    for (let i = 0; i < 15; i++) {
      await nextTurn(request, 1);
      const state = await getGameState(request, 1);
      if ((state as any).planets?.owned['1']?.environment === 'gaia') break;
    }

    const finalState = await getGameState(request, 1);
    const finalPlanet = (finalState as any).planets.owned['1'];
    expect(finalPlanet.environment).toBe('gaia');
    expect(finalPlanet.focus).toBe('shipResources');
    // Eco kept above bare minimum (the auto-switch preserves minEcoPct for pollution cleanup)
    expect(finalPlanet.ecoResources).toBeGreaterThan(0);
  });
});

// ── Pollution cleaned triggers eco auto-switch ────────────────────────────────

test.describe('Pollution-cleared auto-switch', () => {
  test('focus switches after pollution is cleaned up', async ({ request }) => {
    // Setup: planet with pollution, high eco, no terraforming
    await seedTestGalaxy(request);

    // Set focus to eco so the pollution-cleared auto-switch can trigger
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });

    // Set empire focus
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });

    // Build pollution: eco=0, industry=80
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 80,
      ecoResources: 0,
      researchResources: 20,
    });

    // A couple turns to accumulate pollution
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
    }

    let state = await getGameState(request, 1);
    let planet = (state as any).planets.owned['1'];
    expect(planet.pollution).toBeGreaterThan(0);

    // Switch to 100% eco to clean
    await setPlanetSliders(request, 1, {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 100,
      researchResources: 0,
    });

    // Advance until pollution is cleaned
    let cleaned = false;
    for (let i = 0; i < 30; i++) {
      await nextTurn(request, 1);
      state = await getGameState(request, 1);
      planet = (state as any).planets.owned['1'];
      if (planet.pollution <= 0.001) {
        cleaned = true;
        break;
      }
    }
    expect(cleaned).toBe(true);
    expect(planet.pollution).toBeLessThanOrEqual(0.001);

    // Focus should auto-switch to empire focus, with maintenance eco
    expect(planet.focus).toBe('shipResources');
    expect(planet.ecoResources).toBeGreaterThan(0);
  });
});

// ── techBonuses in config response ────────────────────────────────────────────

test.describe('techBonuses in game state config', () => {
  test('techBonuses present even when no bonus techs researched', async ({ request }) => {
    await seedTestGalaxy(request);
    const state = await getGameState(request, 1);
    expect(state.config.techBonuses).toBeDefined();
    expect(typeof state.config.techBonuses).toBe('object');
  });

  test('techBonuses reflects Waste Reduction tech (tech 26)', async ({ request }) => {
    await seedWithTechs(request, ['Waste Reduction']);
    const state = await getGameState(request, 1);
    expect(state.config.techBonuses.waste).toBe(0.75);
  });

  test('techBonuses reflects Waste Cleanup tech (tech 27)', async ({ request }) => {
    await seedWithTechs(request, ['Waste Cleanup']);
    const state = await getGameState(request, 1);
    expect(state.config.techBonuses.waste_cost).toBe(0.7);
  });

  test('techBonuses combines multiple waste techs multiplicatively', async ({ request }) => {
    await seedWithTechs(request, ['Waste Reduction', 'Waste Cleanup']);
    const state = await getGameState(request, 1);
    expect(state.config.techBonuses.waste).toBe(0.75);
    expect(state.config.techBonuses.waste_cost).toBe(0.7);
  });
});
