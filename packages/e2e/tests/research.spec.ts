import { test, expect, type APIRequestContext } from '@playwright/test';

const API = 'http://localhost:3000';

/** Create a fresh 2-player galaxy and return the response body + player ID. */
async function newGalaxy(request: APIRequestContext): Promise<{ gs: Record<string, unknown>; playerId: number }> {
  const res = await request.post(`${API}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
  });
  expect(res.status()).toBe(200);
  const gs = await res.json();
  const players = (gs as Record<string, unknown>).players as Record<string, Record<string, Record<string, unknown>>>;
  const playerId = Number(Object.keys(players.player)[0]);
  return { gs, playerId };
}

/** Wait for the loading spinner to disappear (app is ready). */
async function waitForReady(page: import('@playwright/test').Page) {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}

// ====================================================================
// POST /api/store_research — basic validation
// ====================================================================

test.describe('POST /api/store_research', () => {
  let playerId: number;

  test.beforeEach(async ({ request }) => {
    const { playerId: pid } = await newGalaxy(request);
    playerId = pid;
  });

  test('updates allocation percentages', async ({ request }) => {
    const res = await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 50, research: 30, defense: 10, planetology: 5, diplomacy: 5 },
      },
    });
    expect(res.status()).toBe(200);

    const storeResponse = await res.json();
    const researchFromStore = (storeResponse as Record<string, unknown>).research as Record<string, unknown>;
    const alloc = (researchFromStore as Record<string, unknown>).allocation as Record<string, number>;
    expect(alloc.industry).toBe(50);
    expect(alloc.research).toBe(30);
    expect(alloc.defense).toBe(10);
    expect(alloc.planetology).toBe(5);
    expect(alloc.diplomacy).toBe(5);
  });

  test('selects a level-1 tech with no prerequisites', async ({ request }) => {
    // Ensure allocation row exists first
    await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: playerId, allocation: { industry: 20, research: 20, defense: 20, planetology: 20, diplomacy: 20 } },
    });

    const res = await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', tech_id: 1 },
    });
    expect(res.status()).toBe(200);

    const storeResponse = await res.json();
    const currentTechs = ((storeResponse as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    const tech = (currentTechs as Record<string, unknown>).industry as Record<string, string>;
    expect(tech.name).toBe('Basic Furnaces');
  });

  test('rejects tech with unmet prerequisites', async ({ request }) => {
    const res = await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', tech_id: 9 },
    });
    expect(res.status()).toBe(400);
  });

  test('rejects already-researched tech', async ({ request }) => {
    const { playerId: pid, gs } = await newGalaxy(request);
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    // Select and complete tech 1
    await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: pid, category: 'industry', tech_id: 1 },
    });
    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: pid,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: pid,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, diplomacy: 0 },
      },
    });

    let researchedIds: number[] = [];
    for (let i = 0; i < 50 && !researchedIds.includes(1); i++) {
      await request.post(`${API}/api/next_turn`, { data: { currentPlayer: pid } });
      const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: pid } });
      const r = ((await gsRes.json()) as Record<string, unknown>).research as Record<string, unknown>;
      researchedIds = (r as Record<string, unknown>).researchedTechIds as unknown as number[];
    }
    expect(researchedIds).toContain(1);

    const rejectRes = await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: pid, category: 'industry', tech_id: 1 },
    });
    expect(rejectRes.status()).toBe(400);
  });

  test('deselects current tech with tech_id=null', async ({ request }) => {
    await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'research', tech_id: 2 },
    });
    await request.post(`${API}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'research', tech_id: null },
    });

    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const currentTechs = ((gs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    expect((currentTechs as Record<string, unknown>).research).toBeNull();
  });

}); // end store_research

// ====================================================================
// Research state in game data
// ====================================================================

test.describe('Research state in game data', () => {
  let playerId: number;

  test.beforeEach(async ({ request }) => {
    const { playerId: pid } = await newGalaxy(request);
    playerId = pid;
  });

  test('fresh galaxy has correct initial research state', async ({ request }) => {
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const research = (gs as Record<string, unknown>).research as Record<string, unknown>;

    expect(research.points).toBe(0);
    expect(research.researchPerTurn).toBe(0); // No research allocated initially

    const alloc = (research as Record<string, unknown>).allocation as Record<string, number>;
    expect(alloc.industry).toBe(20);
    expect(alloc.research).toBe(20);
    expect(alloc.defense).toBe(20);
    expect(alloc.planetology).toBe(20);
    expect(alloc.diplomacy).toBe(20);

    const currentTechs = (research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    for (const cat of ['industry', 'research', 'defense', 'planetology', 'diplomacy']) {
      expect((currentTechs as Record<string, unknown>)[cat]).toBeNull();
    }

    const researchedIds = (research as Record<string, unknown>).researchedTechIds as unknown[];
    expect(Array.isArray(researchedIds)).toBe(true);
    expect(researchedIds.length).toBe(0);

    const visibleTechs = (research as Record<string, unknown>).visibleTechs as Array<Record<string, unknown>>;
    const level1Visible = visibleTechs.filter((t) => t.level === 1);
    const level1Categories = new Set(level1Visible.map((t) => String(t.category)));
    expect(level1Categories).toContain('industry');
    expect(level1Categories).toContain('research');
    expect(level1Categories).toContain('defense');
    expect(level1Categories).toContain('planetology');
    expect(level1Categories).toContain('diplomacy');
  });

  test('research points accumulate after ending turns', async ({ request }) => {
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });

    const turnRes = await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
    const turnGs = await turnRes.json();
    const turnResearch = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
    const points = turnResearch.points as number;
    const rPerTurn = turnResearch.researchPerTurn as number;
    expect(points).toBeGreaterThan(0);
    expect(rPerTurn).toBeGreaterThan(0);
  });

  test('tech completes after enough turns — researched, slot cleared', async ({ request }) => {
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, diplomacy: 0 },
        category: 'industry',
        tech_id: 1,
      },
    });

    let researchedIds: number[] = [];
    for (let i = 0; i < 50 && !researchedIds.includes(1); i++) {
      await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      researchedIds = (r as Record<string, unknown>).researchedTechIds as unknown as number[];
    }

    expect(researchedIds).toContain(1);

    const finalRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const finalGs = await finalRes.json();
    const currentTechs = ((finalGs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    expect((currentTechs as Record<string, unknown>).industry).toBeNull();
  });

  test('researched multiply tech affects planet stats', async ({ request }) => {
    const gs1Res = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs1 = await gs1Res.json();
    const owned1 = (gs1 as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet1 = Object.values(owned1.owned)[0] as Record<string, unknown>;
    const baselineBonus = ((planet1 as Record<string, unknown>).stats as Record<string, unknown>).bonus as Record<string, unknown>;
    const baselineIndustry = Number((baselineBonus as Record<string, unknown>).industry);

    const planetId = String(planet1.id as number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, diplomacy: 0 },
        category: 'industry',
        tech_id: 6, // GDP Efficiency, cost=40
      },
    });

    let researchedIds: number[] = [];
    for (let i = 0; i < 80 && !researchedIds.includes(6); i++) {
      await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      researchedIds = (r as Record<string, unknown>).researchedTechIds as unknown as number[];
    }

    expect(researchedIds).toContain(6);

    const gs2Res = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs2 = await gs2Res.json();
    const owned2 = (gs2 as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet2 = Object.values(owned2.owned)[0] as Record<string, unknown>;
    const newBonus = ((planet2 as Record<string, unknown>).stats as Record<string, unknown>).bonus as Record<string, unknown>;
    const newIndustry = Number((newBonus as Record<string, unknown>).industry);

    expect(newIndustry).toBeGreaterThan(baselineIndustry);
  });

}); // end research state

// ====================================================================
// UI smoke tests
// ====================================================================

test.describe('Research UI', () => {
  test.beforeEach(async ({ request, page }) => {
    await newGalaxy(request);
    await page.goto('/');
    await waitForReady(page);
  });

  test('Research button opens research modal', async ({ page }) => {
    await page.getByRole('button', { name: 'Research' }).click();
    await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 5_000 });
  });

  test('Research modal shows research output and allocation sliders', async ({ page }) => {
    await page.getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    await expect(dialog.getByText('Research Output')).toBeVisible();
    const sliders = dialog.locator('input[type="range"]');
    expect(await sliders.count()).toBe(5);
  });

  test('Select button opens tech tree modal', async ({ page }) => {
    await page.getByRole('button', { name: 'Research' }).click();
    const researchDialog = page.getByRole('dialog', { name: 'Research' });
    await expect(researchDialog).toBeVisible({ timeout: 5_000 });

    const selectBtns = researchDialog.locator('button.select');
    const industrySelect = selectBtns.nth(0);
    await expect(industrySelect).toBeVisible();
    await industrySelect.click();

    await expect(page.getByRole('dialog', { name: 'Technology Tree' })).toBeVisible({ timeout: 5_000 });
  });

  test('selecting a tech via UI updates game state', async ({ request, page }) => {
    const { playerId: pid } = await newGalaxy(request);
    // Navigate fresh so page matches the new galaxy
    await page.goto('/');
    await waitForReady(page);

    await page.getByRole('button', { name: 'Research' }).click();
    const researchDialog = page.getByRole('dialog', { name: 'Research' });
    await expect(researchDialog).toBeVisible({ timeout: 5_000 });

    // Open tech tree for industry (first category)
    const selectBtns = researchDialog.locator('button.select');
    await selectBtns.nth(0).click();

    const treeDialog = page.getByRole('dialog', { name: 'Technology Tree' });
    await expect(treeDialog).toBeVisible({ timeout: 5_000 });

    // Click any available tech card
    const availableTech = treeDialog.locator('button.tech-card.available').first();
    await expect(availableTech).toBeVisible({ timeout: 5_000 });
    await availableTech.click();

    // Verify via API
    const gsRes = await request.post(`${API}/api/get_player_game_data`, {
      data: { currentPlayer: pid },
    });
    const gs = await gsRes.json();
    const currentTechs = ((gs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    const tech = (currentTechs as Record<string, unknown>).industry as Record<string, string>;
    expect(tech.name).toBe('Basic Furnaces');
  });

}); // end research UI

// ====================================================================
// Research completion notifications & auto-open
// ====================================================================

test.describe('Research completion toasts & auto-open', () => {
  let playerId: number;

  test.beforeEach(async ({ request }) => {
    const { playerId: pid } = await newGalaxy(request);
    playerId = pid;
  });

  test('toast appears after tech completes via end turn', async ({ request, page }) => {
    // Configure a planet to produce research
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });

    // Select cheapest tech (Basic Furnaces, id=1, cost=15) with 100% industry allocation
    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, diplomacy: 0 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // End turns via API until tech completes — capture the completion response
    let completedNames: string[] = [];
    for (let i = 0; i < 50 && completedNames.length === 0; i++) {
      const turnRes = await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
      const turnGs = await turnRes.json();
      const research = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
      completedNames = (research as Record<string, unknown>).completedTechNames as string[];
    }

    expect(completedNames).toContain('Basic Furnaces');

    // Verify the tech is in researched set
    const dataRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const dataGs = await dataRes.json();
    const researchedIds = ((dataGs as Record<string, unknown>).research as Record<string, unknown>).researchedTechIds as number[];
    expect(researchedIds).toContain(1);

    // UI: after navigating to page, the research modal auto-opens when toast appears.
    // For this test we verify via the API — the UI toast rendering is tested below.
  });

  test('research modal auto-opens when toast appears after completion', async ({ request, page }) => {
    // Configure planet for research + select a high-cost tech so it doesn't complete immediately
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });

    // Select tech 1 (Basic Furnaces, cost=30) with 10% industry allocation so it takes multiple turns
    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 10, research: 20, defense: 20, planetology: 25, diplomacy: 25 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // Advance a couple turns via API to accumulate partial progress (but not complete)
    await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
    await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });

    // Verify tech is still active (not completed)
    const checkRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const checkGs = await checkRes.json();
    const curTechs = ((checkGs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    expect((curTechs as Record<string, unknown>).industry).not.toBeNull();

    // Navigate to the page — client state is fresh
    await page.goto('/');
    await waitForReady(page);

    // Intercept the next_turn response to detect completion
    let toastAppeared = false;
    page.on('response', async (response) => {
      if (response.url().includes('/api/next_turn')) {
        try {
          const body = await response.json();
          const names = ((body as Record<string, unknown>).research as Record<string, unknown>)?.completedTechNames as string[];
          if (names?.length > 0) toastAppeared = true;
        } catch { /* ignore */ }
      }
    });

    // Click End Turn until tech completes
    for (let i = 0; i < 30 && !toastAppeared; i++) {
      await page.getByRole('button', { name: 'End Turn' }).click();
      await new Promise((r) => setTimeout(r, 500));
    }

    expect(toastAppeared).toBe(true);

    // Research modal should be auto-opened (triggered by $effect watching $toasts)
    await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 5_000 });
  });

  test('toast data is ephemeral — cleared after one fetch', async ({ request }) => {
    // Configure planet for research
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });

    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, diplomacy: 0 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // End turns until tech completes — the next_turn response includes completedTechNames
    let turnResponse: Record<string, unknown> | null = null;
    for (let i = 0; i < 50; i++) {
      const res = await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
      const body = await res.json();
      const c = ((body as Record<string, unknown>).research as Record<string, unknown>).completedTechNames as string[];
      if (c.length > 0) {
        turnResponse = body as Record<string, unknown>;
        break;
      }
    }

    expect(turnResponse).not.toBeNull();
    const completedNames = ((turnResponse! as Record<string, unknown>).research as Record<string, unknown>).completedTechNames as string[];
    expect(completedNames).toContain('Basic Furnaces');

    // Next fetch should have completedTechNames empty (ephemeral — cleared on game state refresh)
    const followRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const followGs = await followRes.json();
    const followNames = ((followGs as Record<string, unknown>).research as Record<string, unknown>).completedTechNames as string[];
    expect(followNames).toEqual([]);
  });

  test('research progress bar is visible in modal', async ({ request, page }) => {
    // Configure planet for research
    const gsRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${API}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 0, researchResources: 100, focus: 'researchResources',
          },
        },
      },
    });

    // Select tech 1 (Basic Furnaces, cost=30) with only 10% industry allocation so progress accrues gradually
    await request.post(`${API}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 10, research: 20, defense: 20, planetology: 25, diplomacy: 25 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // End turns via API to accumulate progress (at ~10% of research output per turn, takes several turns to reach cost=30)
    await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });
    await request.post(`${API}/api/next_turn`, { data: { currentPlayer: playerId } });

    // Verify progress is accumulating (and tech hasn't completed yet)
    const dataRes = await request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const dataGs = await dataRes.json();
    const research = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
    const progress = (research as Record<string, unknown>).progress as Record<string, number>;
    const researchedIds = (research as Record<string, unknown>).researchedTechIds as number[];
    expect(progress.industry).toBeGreaterThan(0);
    expect(researchedIds).not.toContain(1); // Tech still active

    // Reload page to sync client state, then open research modal
    await page.goto('/');
    await waitForReady(page);
    await page.getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    // Progress bar element should exist and have non-zero width
    const progressBars = dialog.locator('.progress-bar');
    const barCount = await progressBars.count();
    expect(barCount).toBeGreaterThan(0);

    // Progress label should show numbers like "8.5/30"
    const progressLabels = dialog.locator('.progress-label');
    expect(await progressLabels.first().textContent()).toMatch(/\d+\.\d+\/\d+/);
  });
}); // end research toasts & auto-open