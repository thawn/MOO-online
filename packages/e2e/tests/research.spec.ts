import { test, expect, viteBaseUrl, apiBaseUrl, newGalaxy, waitForReady } from './fixtures/api.js';
import type { APIRequestContext } from '@playwright/test';

// ====================================================================
// POST /api/store_research — basic validation
// ====================================================================

test.describe('POST /api/store_research', () => {
  let playerId: number;

  test.beforeEach(async ({ request }) => {
    const gs = (await newGalaxy(request)) as Record<string, unknown>;
    const players = gs.players as Record<string, Record<string, Record<string, unknown>>>;
    playerId = Number(Object.keys(players.player)[0]);
  });

  test('updates allocation percentages', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 50, research: 30, defense: 10, planetology: 5, propulsion: 5 },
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
    expect(alloc.propulsion).toBe(5);
    // Focus should be preserved from defaults
    const allocFull = (researchFromStore as Record<string, unknown>).allocation as Record<string, unknown>;
    expect(allocFull.focus).toBe('industry');
    expect(allocFull.lockedCategories).toBe('');
  });

  test('selects a level-1 tech with no prerequisites', async ({ request }) => {
    // Ensure allocation row exists first
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, allocation: { industry: 20, research: 20, defense: 20, planetology: 20, propulsion: 20 } },
    });

    const res = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', tech_id: 1 },
    });
    expect(res.status()).toBe(200);

    const storeResponse = await res.json();
    const currentTechs = ((storeResponse as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    const tech = (currentTechs as Record<string, unknown>).industry as Record<string, string>;
    expect(tech.name).toBe('Basic Furnaces');
  });

  test('rejects tech with unmet prerequisites', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', tech_id: 9 },
    });
    expect(res.status()).toBe(400);
  });

  test('rejects already-researched tech', async ({ request }) => {
    const gs = (await newGalaxy(request)) as Record<string, unknown>;
    const players = gs.players as Record<string, Record<string, Record<string, unknown>>>;
    const pid = Number(Object.keys(players.player)[0]);
    const owned = gs.planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    // Select and complete tech 1
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: pid, category: 'industry', tech_id: 1 },
    });
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: pid,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: pid,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    let researchedIds: number[] = [];
    for (let i = 0; i < 50 && !researchedIds.includes(1); i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: pid } });
      const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: pid } });
      const r = ((await gsRes.json()) as Record<string, unknown>).research as Record<string, unknown>;
      researchedIds = (r as Record<string, unknown>).researchedTechIds as unknown as number[];
    }
    expect(researchedIds).toContain(1);

    const rejectRes = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: pid, category: 'industry', tech_id: 1 },
    });
    expect(rejectRes.status()).toBe(400);
  });

  test('deselects current tech with tech_id=null', async ({ request }) => {
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'research', tech_id: 2 },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'research', tech_id: null },
    });

    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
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
    const gs = (await newGalaxy(request)) as Record<string, unknown>;
    const players = gs.players as Record<string, Record<string, Record<string, unknown>>>;
    playerId = Number(Object.keys(players.player)[0]);
  });

  test('fresh galaxy has correct initial research state', async ({ request }) => {
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const research = (gs as Record<string, unknown>).research as Record<string, unknown>;

    expect(research.points).toBe(0);
    expect(research.researchPerTurn).toBe(0); // No research allocated initially

    const alloc = (research as Record<string, unknown>).allocation as Record<string, number>;
    expect(alloc.industry).toBe(20);
    expect(alloc.research).toBe(20);
    expect(alloc.defense).toBe(20);
    expect(alloc.planetology).toBe(20);
    expect(alloc.propulsion).toBe(20);

    const currentTechs = (research as Record<string, unknown>).currentTechs as Record<string, { id: number; name: string } | null>;
    // New galaxys now auto-select a level-1 tech per category to prevent
    // research-no-tech waste warnings, so these should no longer be null.
    expect(currentTechs.industry!.id).toBe(1);
    expect(currentTechs.research!.id).toBe(2);
    expect(currentTechs.defense!.id).toBe(3);
    expect(currentTechs.planetology!.id).toBe(4);
    expect(currentTechs.propulsion!.id).toBe(5);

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
    expect(level1Categories).toContain('propulsion');
  });

  test('research points accumulate after ending turns', async ({ request }) => {
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });

    const turnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
    const turnGs = await turnRes.json();
    const turnResearch = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
    const points = turnResearch.points as number;
    const rPerTurn = turnResearch.researchPerTurn as number;
    expect(points).toBeGreaterThan(0);
    expect(rPerTurn).toBeGreaterThan(0);
  });

  test('tech completes after enough turns — researched, slot cleared', async ({ request }) => {
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        tech_id: 1,
      },
    });

    let researchedIds: number[] = [];
    for (let i = 0; i < 50 && !researchedIds.includes(1); i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      researchedIds = (r as Record<string, unknown>).researchedTechIds as unknown as number[];
    }

    expect(researchedIds).toContain(1);

    const finalRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const finalGs = await finalRes.json();
    const currentTechs = ((finalGs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    expect((currentTechs as Record<string, unknown>).industry).toBeNull();
  });

  test('researched multiply tech affects planet stats', async ({ request }) => {
    const gs1Res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs1 = await gs1Res.json();
    const owned1 = (gs1 as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet1 = Object.values(owned1.owned)[0] as Record<string, unknown>;
    const baselineBonus = ((planet1 as Record<string, unknown>).stats as Record<string, unknown>).bonus as Record<string, unknown>;
    const baselineGdp = Number((baselineBonus as Record<string, unknown>).gdp);

    const planetId = String(planet1.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        tech_id: 6, // GDP Efficiency, cost=40
      },
    });

    let researchedIds: number[] = [];
    for (let i = 0; i < 80 && !researchedIds.includes(6); i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      researchedIds = (r as Record<string, unknown>).researchedTechIds as unknown as number[];
    }

    expect(researchedIds).toContain(6);

    const gs2Res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs2 = await gs2Res.json();
    const owned2 = (gs2 as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet2 = Object.values(owned2.owned)[0] as Record<string, unknown>;
    const newBonus = ((planet2 as Record<string, unknown>).stats as Record<string, unknown>).bonus as Record<string, unknown>;
    const newGdp = Number((newBonus as Record<string, unknown>).gdp);

    expect(newGdp).toBeGreaterThan(baselineGdp);
  });

}); // end research state

// ====================================================================
// UI smoke tests
// ====================================================================

test.describe('Research UI', () => {
  test.beforeEach(async ({ request, page }) => {
    await newGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
  });

  test('Research button opens research modal', async ({ page }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 5_000 });
  });

  test('Research modal shows research output, focus indicator, and lock buttons', async ({ page }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    await expect(dialog.getByText('Research Output')).toBeVisible();
    const sliders = dialog.locator('input[type="range"]');
    expect(await sliders.count()).toBe(5);
    // Focus label should have * suffix
    const focusLabel = dialog.locator('.focus-label.is-focus');
    expect(await focusLabel.count()).toBeGreaterThan(0);
    const focusText = await focusLabel.first().textContent();
    expect(focusText).toMatch(/\*$/);
    // Lock buttons exist (hidden for focus key, but still rendered)
    const lockBtns = dialog.locator('.lock-btn');
    expect(await lockBtns.count()).toBe(5);
  });

  test('Slider change normalizes allocation (focus absorbs remainder)', async ({ page, request }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // Default: all 20. Focus is industry (row 0). Move research slider (row 1) to 30.
    // fixedSum = defense(20) + planetology(20) + propulsion(20) = 60.
    // research clamped = min(30, 100-60) = 30.
    // industry (focus) = 100 - 30 - 60 = 10.
    const allocFieldset = dialog.locator('fieldset.allocation');
    const researchRange = allocFieldset.locator('.alloc-row').nth(1).locator('input[type="range"]');
    await researchRange.evaluate((el: HTMLInputElement, v: number) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, 30);

    // Wait debounce to fire
    await page.waitForTimeout(400);

    // Re-open fresh so we read from server
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // research = 30.0% (+10 from default), industry (focus) absorbed from 20→10
    const researchPct = allocFieldset.locator('.pct').nth(1);
    await expect(researchPct).toHaveText('30.0%');
    const industryPct = allocFieldset.locator('.pct').nth(0);
    await expect(industryPct).toHaveText('10.0%');
    // Others untouched at 20
    const defensePct = allocFieldset.locator('.pct').nth(2);
    await expect(defensePct).toHaveText('20.0%');
  });

  test('Focus label is clickable and transfers values', async ({ page, request }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const allocFieldset = dialog.locator('fieldset.allocation');
    // Set industry to something non-default so we can see transfer
    const industryRange = allocFieldset.locator('.alloc-row').nth(0).locator('input[type="range"]');
    await industryRange.evaluate((el: HTMLInputElement, v: number) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, 70);
    await page.waitForTimeout(400);

    // Close and reopen
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // Focus is on 'Industry*' — verify
    const focusLabel = allocFieldset.locator('.focus-label.is-focus');
    expect((await focusLabel.first().textContent())?.endsWith('*')).toBe(true);

    // Click 'Defense*' (row 2 focus label) — focus should transfer to it
    const defenseFocusLabel = allocFieldset.locator('.focus-label').nth(2);
    await defenseFocusLabel.click();
    await page.waitForTimeout(400);

    // Expect defense to now be focus (has *)
    const newFocus = allocFieldset.locator('.focus-label.is-focus');
    const focusText = await newFocus.first().textContent();
    expect(focusText).toContain('Defense');
    expect(focusText).toMatch(/\*$/);
  });

  test('Lock button toggles and protects a slider from focus changes', async ({ page, request }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const allocFieldset = dialog.locator('fieldset.allocation');

    // Lock planetology (row 3) — click its lock button
    const planetologyLockBtn = allocFieldset.locator('.alloc-row').nth(3).locator('.lock-btn');
    await planetologyLockBtn.click();
    await page.waitForTimeout(400);

    // Verify it shows locked
    await expect(planetologyLockBtn.locator('text=🔒')).toBeVisible();

    // Now drag the focus slider (Industry) down, which increases others
    // But planetology should stay at 20 because it's locked
    const industryRange = allocFieldset.locator('.alloc-row').nth(0).locator('input[type="range"]');
    await industryRange.evaluate((el: HTMLInputElement, v: number) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, 10);
    await page.waitForTimeout(400);

    // Close and reopen to read from server
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // Industry should be 10.0%
    await expect(allocFieldset.locator('.pct').nth(0)).toHaveText('10.0%');
    // Planetology should still be 20.0% (locked)
    await expect(allocFieldset.locator('.pct').nth(3)).toHaveText('20.0%');
    // Remaining 70 should be split among 3 unlocked: research=23.3, defense=23.3, propulsion=23.3
    const researchPct = allocFieldset.locator('.pct').nth(1);
    await expect(researchPct).toHaveText('23.3%');
  });

  test('Lock button hidden for focus category', async ({ page, request }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const allocFieldset = dialog.locator('fieldset.allocation');
    // Industry is focus by default. Its lock button should have the .hidden class
    const industryRow = allocFieldset.locator('.alloc-row').nth(0);
    const industryLockBtn = industryRow.locator('.lock-btn.hidden');
    await expect(industryLockBtn).toBeVisible({ visible: false });
    // Actually the element is hidden via CSS, so it should not be visible
    expect(await industryLockBtn.isVisible()).toBe(false);
  });

  test('Changing focus unlocks a previously locked category', async ({ page, request }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const allocFieldset = dialog.locator('fieldset.allocation');

    // Lock research (row 1)
    const researchLockBtn = allocFieldset.locator('.alloc-row').nth(1).locator('.lock-btn');
    await researchLockBtn.click();
    await page.waitForTimeout(400);
    await expect(researchLockBtn.locator('text=🔒')).toBeVisible();

    // Now click the research focus label — clicking an unlocked target should unlock it
    const researchFocusLabel = allocFieldset.locator('.focus-label').nth(1);
    await researchFocusLabel.click();
    await page.waitForTimeout(400);

    // Research should now be focus and unlocked
    const newFocus = allocFieldset.locator('.focus-label.is-focus');
    const focusText = await newFocus.first().textContent();
    expect(focusText).toContain('Research');
    // Lock button should show open padlock (unlocked)
    await expect(researchLockBtn).not.toBeVisible(); // hidden because it's now the focus
  });

  test('Select button opens tech tree modal', async ({ page }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const researchDialog = page.getByRole('dialog', { name: 'Research' });
    await expect(researchDialog).toBeVisible({ timeout: 5_000 });

    const selectBtns = researchDialog.locator('button.select');
    const industrySelect = selectBtns.nth(0);
    await expect(industrySelect).toBeVisible();
    await industrySelect.click();

    await expect(page.getByRole('dialog', { name: 'Technology Tree' })).toBeVisible({ timeout: 5_000 });
  });

  test('selecting a tech via UI updates game state', async ({ request, page }) => {
    // Create galaxy via API, then let the page load it fresh
    await newGalaxy(request);

    // Navigate so the client loads game state for currentPlayerId (defaults to 1)
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const researchDialog = page.getByRole('dialog', { name: 'Research' });
    await expect(researchDialog).toBeVisible({ timeout: 5_000 });

    // Open tech tree for industry (first category)
    const selectBtns = researchDialog.locator('button.select');
    await selectBtns.nth(0).click();

    const treeDialog = page.getByRole('dialog', { name: 'Technology Tree' });
    await expect(treeDialog).toBeVisible({ timeout: 5_000 });

    // Click the first available tech card
    const firstAvailableTech = treeDialog.locator('button.tech-card.available').first();
    await expect(firstAvailableTech).toBeVisible({ timeout: 5_000 });
    await firstAvailableTech.click();

    // The TechTreeModal calls api.storeResearch then gameStore.load, closing the
    // tech tree dialog. Wait for it to close.
    await expect(treeDialog).toBeHidden({ timeout: 5_000 });

    // Verify via API — ask the same player the UI loaded for (currentPlayerId = 1)
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gs = await gsRes.json();
    const currentTechs = ((gs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    const selected = (currentTechs as Record<string, unknown>).industry as Record<string, string> | null;
    expect(selected).not.toBeNull();
    expect(selected!.name).toBeTruthy();
  });

}); // end research UI

// ====================================================================
// Research completion notifications & auto-open
// ====================================================================

test.describe('Research completion toasts & auto-open', () => {
  let playerId: number;

  test.beforeEach(async ({ request }) => {
    const gs = (await newGalaxy(request)) as Record<string, unknown>;
    const players = gs.players as Record<string, Record<string, Record<string, unknown>>>;
    playerId = Number(Object.keys(players.player)[0]);
  });

  test('toast appears after tech completes via end turn', async ({ request, page }) => {
    // Configure a planet to produce research
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });

    // Select cheapest tech (Basic Furnaces, id=1, cost=15) with 100% industry allocation
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // End turns via API until tech completes — capture the completion response
    let completedNames: Array<{ name: string; lucky: boolean }> = [];
    for (let i = 0; i < 50 && completedNames.length === 0; i++) {
      const turnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const turnGs = await turnRes.json();
      const research = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
      completedNames = (research as Record<string, unknown>).completedTechs as Array<{ name: string; lucky: boolean }>;
    }

    expect(completedNames.map(t => t.name)).toContain('Basic Furnaces');

    // Verify the tech is in researched set
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const dataGs = await dataRes.json();
    const researchedIds = ((dataGs as Record<string, unknown>).research as Record<string, unknown>).researchedTechIds as number[];
    expect(researchedIds).toContain(1);

    // UI: after navigating to page, the research modal auto-opens when toast appears.
    // For this test we verify via the API — the UI toast rendering is tested below.
  });

  test('research modal auto-opens when toast appears after completion', async ({ request, page }) => {
    // Configure planet for research + select a high-cost tech so it doesn't complete immediately
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });

    // Select tech 1 (Basic Furnaces, cost=30) with 50% industry allocation so it takes multiple turns
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 50, research: 10, defense: 10, planetology: 15, propulsion: 15 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // Advance a couple turns via API to accumulate partial progress (but not complete)
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });

    // Verify tech is still active (not completed)
    const checkRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const checkGs = await checkRes.json();
    const curTechs = ((checkGs as Record<string, unknown>).research as Record<string, unknown>).currentTechs as Record<string, unknown>;
    expect((curTechs as Record<string, unknown>).industry).not.toBeNull();

    // Navigate to the page — client state is fresh
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Intercept the next_turn response to detect completion
    let toastAppeared = false;
    page.on('response', async (response) => {
      if (response.url().includes('/api/next_turn')) {
        try {
          const body = await response.json();
          const names = ((body as Record<string, unknown>).research as Record<string, unknown>)?.completedTechs as string[];
          if (names?.length > 0) toastAppeared = true;
        } catch { /* ignore */ }
      }
    });

    // Click End Turn until tech completes (~20 turns at 50% allocation with pop-based research)
    for (let i = 0; i < 50 && !toastAppeared; i++) {
      await page.getByRole('button', { name: 'End Turn' }).click({ force: true });
      await waitForReady(page);
    }

    expect(toastAppeared).toBe(true);

    // Give Svelte reactivity time to open the modal from the toast store.
    // Wait for the toast element (not just the container) to confirm the toast
    // data propagated through Svelte's $derived. Then wait for the research
    // modal that the $effect opens in response.
    await page.locator('.toast').first().waitFor({ state: 'visible', timeout: 5_000 });
    await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 10_000 });
  });

  test('toast data is ephemeral — cleared after one fetch', async ({ request }) => {
    // Configure planet for research
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });

    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // End turns until tech completes — the next_turn response includes completedTechs
    let turnResponse: Record<string, unknown> | null = null;
    for (let i = 0; i < 50; i++) {
      const res = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const body = await res.json();
      const c = ((body as Record<string, unknown>).research as Record<string, unknown>).completedTechs as string[];
      if (c.length > 0) {
        turnResponse = body as Record<string, unknown>;
        break;
      }
    }

    expect(turnResponse).not.toBeNull();
    const completedTechs = ((turnResponse! as Record<string, unknown>).research as Record<string, unknown>).completedTechs as Array<{ name: string; lucky: boolean }>;
    expect(completedTechs.map(t => t.name)).toContain('Basic Furnaces');

    // Next fetch should have completedTechs empty (ephemeral — cleared on game state refresh)
    const followRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const followGs = await followRes.json();
    const followTechs = ((followGs as Record<string, unknown>).research as Record<string, unknown>).completedTechs as Array<{ name: string; lucky: boolean }>;
    expect(followTechs).toEqual([]);
  });

  test('research progress bar is visible in modal', async ({ request, page }) => {
    // Configure planet for research
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<string, Record<string, Record<string, unknown>>>;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as Number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0, defenseResources: 0, industryResources: 0,
            ecoResources: 30, researchResources: 70, focus: 'researchResources',
          },
        },
      },
    });

    // Select tech 1 (Basic Furnaces, cost=30) with only 10% industry allocation so progress accrues gradually
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 10, research: 20, defense: 20, planetology: 25, propulsion: 25 },
        category: 'industry',
        tech_id: 1,
      },
    });

    // End turns via API to accumulate progress (at ~10% of research output per turn, takes several turns to reach cost=30)
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });

    // Verify progress is accumulating (and tech hasn't completed yet)
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: playerId } });
    const dataGs = await dataRes.json();
    const research = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
    const progress = (research as Record<string, unknown>).progress as Record<string, number>;
    const researchedIds = (research as Record<string, unknown>).researchedTechIds as number[];
    expect(progress.industry).toBeGreaterThan(0);
    expect(researchedIds).not.toContain(1); // Tech still active

    // Reload page to sync client state, then open research modal
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 10_000 });

    // Progress bar element should exist and have non-zero width
    const progressBars = dialog.locator('.progress-bar');
    const barCount = await progressBars.count();
    expect(barCount).toBeGreaterThan(0);

    // Progress label should show numbers like "8.5/30"
    const progressLabels = dialog.locator('.tech-meta');
    expect(await progressLabels.first().textContent()).toMatch(/\d+\.\d+\/\d+/);
  });
}); // end research toasts & auto-open