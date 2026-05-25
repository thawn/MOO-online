/**
 * E2E tests for eco maintenance across focus switches.
 *
 * Verifies that eco slider never drops below the minimum required to keep
 * a planet clean, both for auto-switches (terraform done, pollution cleaned)
 * and for the server-level config providing techBonuses to the client.
 */

import { test, expect } from '@playwright/test';

const API = 'http://localhost:3000';

// ── helpers ──────────────────────────────────────────────────────────────────

async function seedWithTechs(
  request: import('@playwright/test').APIRequestContext,
  techIds: number[],
  opts?: { terraformPlanetId?: number },
) {
  const payload: Record<string, unknown> = { grant_techs: { '1': techIds } };
  if (opts?.terraformPlanetId) {
    payload.terraform_planet_id = opts.terraformPlanetId;
  }
  const res = await request.post(`${API}/api/seed_test_galaxy`, { data: payload });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed (${res.status()}): ${await res.text()}`);
  }
  return res.json();
}

async function seedTestGalaxy(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API}/api/seed_test_galaxy`, { data: {} });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed (${res.status()}): ${await res.text()}`);
  }
  return res.json();
}

async function nextTurn(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API}/api/next_turn`, { data: { currentPlayer: 1 } });
  expect(res.ok()).toBe(true);
  return res.json();
}

async function getGameState(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  expect(res.ok()).toBe(true);
  return res.json();
}

function setPlanetSliders(
  request: import('@playwright/test').APIRequestContext,
  planetId: number,
  sliders: Record<string, number>,
) {
  return request.post(`${API}/api/store_user_input`, {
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
    await seedWithTechs(request, [4, 45, 12, 52, 53, 54, 55, 56, 57], { terraformPlanetId: 1 });

    // Set empire focus away from eco so switch has a target
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });

    // Set focus to eco so the eco auto-switch can trigger (not industry auto-switch)
    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: { 1: { focus: 'ecoResources' } },
      },
    });

    // 100% eco so surplus fuels terraforming
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 0,
      ecoResources: 100, researchResources: 0,
    });

    // Advance until gaia reached
    for (let i = 0; i < 15; i++) {
      await nextTurn(request);
      const state = await getGameState(request);
      const planet = (state as any).planets.owned['1'];
      if (planet.environment === 'gaia') break;
    }

    const finalState = await getGameState(request);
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
    await seedWithTechs(request, [4, 45, 12, 52, 53, 54, 55, 56, 57], { terraformPlanetId: 1 });
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 0,
      ecoResources: 100, researchResources: 0,
    });
    let stateNoWaste: any = {};
    for (let i = 0; i < 15; i++) {
      await nextTurn(request);
      stateNoWaste = await getGameState(request);
      if (stateNoWaste.planets?.owned['1']?.environment === 'gaia') break;
    }
    const ecoNoWaste = stateNoWaste.planets.owned['1'].ecoResources;

    // ── Galaxy WITH Waste Reduction (tech 7, 0.75x waste) ──
    await seedWithTechs(request, [4, 7, 45, 12, 52, 53, 54, 55, 56, 57], { terraformPlanetId: 1 });
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 0,
      ecoResources: 100, researchResources: 0,
    });
    for (let i = 0; i < 15; i++) {
      await nextTurn(request);
      stateNoWaste = await getGameState(request);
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
    await seedWithTechs(request, [4, 45, 12, 52, 53, 54, 55, 56, 57], { terraformPlanetId: 1 });
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'researchResources' } } },
    });
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });

    // 70% eco, 20% industry, 10% research — industry generates waste
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 20,
      ecoResources: 70, researchResources: 10,
    });

    // Advance until gaia, then several more turns to verify pollution stays 0
    for (let i = 0; i < 20; i++) {
      await nextTurn(request);
    }

    const finalState = await getGameState(request);
    const finalPlanet = (finalState as any).planets.owned['1'];
    expect(finalPlanet.environment).toBe('gaia');
    // Pollution should remain near zero — maintenance eco prevents accumulation
    expect(finalPlanet.pollution).toBeLessThanOrEqual(0.5);
  });

  test('10% safety margin applied when pollution exists at switch time', async ({ request }) => {
    // Planet with industry: seed with techs that enable gaia
    await seedWithTechs(request, [4, 45, 12, 52, 53, 54, 55, 56, 57], { terraformPlanetId: 1 });

    // Set focus to eco for the auto-switch to trigger
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });

    // Build pollution with 0 eco
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 80,
      ecoResources: 0, researchResources: 20,
    });
    await nextTurn(request);

    // Now 100% eco — cleanup + terraforming proceeds
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 0,
      ecoResources: 100, researchResources: 0,
    });

    // Advance until gaia
    for (let i = 0; i < 15; i++) {
      await nextTurn(request);
      const state = await getGameState(request);
      if ((state as any).planets?.owned['1']?.environment === 'gaia') break;
    }

    const finalState = await getGameState(request);
    const finalPlanet = (finalState as any).planets.owned['1'];
    expect(finalPlanet.environment).toBe('gaia');
    expect(finalPlanet.focus).toBe('shipResources');
    // Eco kept above bare minimum (margin bumps it up when polluted)
    expect(finalPlanet.ecoResources).toBeGreaterThan(20);
  });
});

// ── Pollution cleaned triggers eco auto-switch ────────────────────────────────

test.describe('Pollution-cleared auto-switch', () => {
  test('focus switches after pollution is cleaned up', async ({ request }) => {
    // Setup: planet with pollution, high eco, no terraforming
    await seedTestGalaxy(request);

    // Set focus to eco so the pollution-cleared auto-switch can trigger
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, planets: { 1: { focus: 'ecoResources' } } },
    });

    // Set empire focus
    await request.post(`${API}/api/store_user_input`, {
      data: { currentPlayer: 1, players: { 1: { empire_focus: 'shipResources' } } },
    });

    // Build pollution: eco=0, industry=80
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 80,
      ecoResources: 0, researchResources: 20,
    });

    // A couple turns to accumulate pollution
    for (let i = 0; i < 5; i++) {
      await nextTurn(request);
    }

    let state = await getGameState(request);
    let planet = (state as any).planets.owned['1'];
    expect(planet.pollution).toBeGreaterThan(0);

    // Switch to 100% eco to clean
    await setPlanetSliders(request, 1, {
      shipResources: 0, defenseResources: 0, industryResources: 0,
      ecoResources: 100, researchResources: 0,
    });

    // Advance until pollution is cleaned
    let cleaned = false;
    for (let i = 0; i < 30; i++) {
      await nextTurn(request);
      state = await getGameState(request);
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
    const state = await getGameState(request);
    expect(state.config.techBonuses).toBeDefined();
    expect(typeof state.config.techBonuses).toBe('object');
  });

  test('techBonuses reflects Waste Reduction tech (tech 7)', async ({ request }) => {
    await seedWithTechs(request, [7]);
    const state = await getGameState(request);
    expect(state.config.techBonuses.waste).toBe(0.75);
  });

  test('techBonuses reflects Waste Cleanup tech (tech 22)', async ({ request }) => {
    await seedWithTechs(request, [22]);
    const state = await getGameState(request);
    expect(state.config.techBonuses.waste_cost).toBe(0.7);
  });

  test('techBonuses combines multiple waste techs multiplicatively', async ({ request }) => {
    await seedWithTechs(request, [7, 22]);
    const state = await getGameState(request);
    expect(state.config.techBonuses.waste).toBe(0.75);
    expect(state.config.techBonuses.waste_cost).toBe(0.7);
  });
});
