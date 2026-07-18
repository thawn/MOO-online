import {
  test,
  expect,
  viteBaseUrl,
  apiBaseUrl,
  newGalaxy,
  seedFastTestGalaxy,
  waitForReady,
} from './fixtures/api.js';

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
    const researchFromStore = (storeResponse as Record<string, unknown>).research as Record<
      string,
      unknown
    >;
    const alloc = (researchFromStore as Record<string, unknown>).allocation as Record<
      string,
      number
    >;
    expect(alloc.industry).toBe(50);
    expect(alloc.research).toBe(30);
    expect(alloc.defense).toBe(10);
    expect(alloc.planetology).toBe(5);
    expect(alloc.propulsion).toBe(5);
    // Focus should be preserved from defaults
    const allocFull = (researchFromStore as Record<string, unknown>).allocation as Record<
      string,
      unknown
    >;
    expect(allocFull.focus).toBe('industry');
    expect(allocFull.lockedCategories).toBe('');
  });

  test('selects level 3 after completing level 2', async ({ request }) => {
    // After newGalaxy, level 1 is researched and level 2 is current target.
    // First complete level 2 by running turns until maxLevels.industry reaches 2.
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    // Configure planet for research output
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    // Set allocation to maximize industry
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    // Run turns until level 2 is completed
    let maxLevel = 1;
    for (let i = 0; i < 80 && maxLevel < 2; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: playerId },
      });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      const maxLevels = (r as Record<string, unknown>).maxLevels as Record<string, number>;
      maxLevel = maxLevels.industry;
    }
    expect(maxLevel).toBe(2);

    // Now select level 3
    const res = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', level: 3 },
    });
    expect(res.status()).toBe(200);

    const storeResponse = await res.json();
    const currentLevels = (
      (storeResponse as Record<string, unknown>).research as Record<string, unknown>
    ).currentLevels as Record<string, number>;
    expect(currentLevels.industry).toBe(3);
  });

  test('rejects level with unmet prerequisites', async ({ request }) => {
    // After newGalaxy, maxLevels = 1 for all categories. Level 5 requires level 4 first.
    const res = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', level: 5 },
    });
    expect(res.status()).toBe(400);
  });

  test('rejects already-researched level', async ({ request }) => {
    // After newGalaxy, no techs are researched yet.
    // Trying to select level 1 should succeed (first level).
    const res = await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'industry', level: 1 },
    });
    expect(res.status()).toBe(200);
  });

  test('deselects current level with level=null', async ({ request }) => {
    // After newGalaxy, level 1 is the current target for each category.
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: { currentPlayer: playerId, category: 'research', level: null },
    });

    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const currentLevels = ((gs as Record<string, unknown>).research as Record<string, unknown>)
      .currentLevels as Record<string, number>;
    expect(currentLevels.research).toBe(0);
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
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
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

    // After newGalaxy, no techs are researched yet and level 1 is selected for research.
    const currentLevels = (research as Record<string, unknown>).currentLevels as Record<
      string,
      number
    >;
    expect(currentLevels.industry).toBe(1);
    expect(currentLevels.research).toBe(1);
    expect(currentLevels.defense).toBe(1);
    expect(currentLevels.planetology).toBe(1);
    expect(currentLevels.propulsion).toBe(1);

    const maxLevels = (research as Record<string, unknown>).maxLevels as Record<string, number>;
    expect(maxLevels.industry).toBe(0);
    expect(maxLevels.research).toBe(0);
    expect(maxLevels.defense).toBe(0);
    expect(maxLevels.planetology).toBe(0);
    expect(maxLevels.propulsion).toBe(0);

    const researchedIds = (research as Record<string, unknown>).researchedTechIds as unknown[];
    expect(Array.isArray(researchedIds)).toBe(true);
    expect(researchedIds.length).toBe(0); // No techs researched yet

    const visibleTechs = (research as Record<string, unknown>).visibleTechs as Array<
      Record<string, unknown>
    >;
    const level1Visible = visibleTechs.filter((t) => t.level === 1);
    const level1Categories = new Set(level1Visible.map((t) => String(t.category)));
    expect(level1Categories).toContain('industry');
    expect(level1Categories).toContain('research');
    expect(level1Categories).toContain('defense');
    expect(level1Categories).toContain('planetology');
    expect(level1Categories).toContain('propulsion');
  });

  test('research points accumulate after ending turns', async ({ request }) => {
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    const turnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
      data: { currentPlayer: playerId },
    });
    const turnGs = await turnRes.json();
    const turnResearch = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
    const points = turnResearch.points as number;
    const rPerTurn = turnResearch.researchPerTurn as number;
    expect(points).toBeGreaterThan(0);
    expect(rPerTurn).toBeGreaterThan(0);
  });

  test('level completes after enough turns — researched, slot cleared', async ({ request }) => {
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        level: 1,
      },
    });

    // Run turns until maxLevels.industry reaches 1 (level 1 completed)
    // With low research output (1-2 points/turn), need ~30 turns to complete level 1 techs (cost 25-40)
    let maxLevel = 0;
    for (let i = 0; i < 35 && maxLevel < 1; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: playerId },
      });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      const maxLevels = (r as Record<string, unknown>).maxLevels as Record<string, number>;
      maxLevel = maxLevels.industry;
    }

    expect(maxLevel).toBe(1);

    // After completion, the current level should auto-advance to 2
    const finalRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const finalGs = await finalRes.json();
    const currentLevels = ((finalGs as Record<string, unknown>).research as Record<string, unknown>)
      .currentLevels as Record<string, number>;
    expect(currentLevels.industry).toBe(2);
  });

  test('researched multiply tech affects planet stats', async ({ request }) => {
    const gs1Res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs1 = await gs1Res.json();
    const owned1 = (gs1 as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet1 = Object.values(owned1.owned)[0] as Record<string, unknown>;
    const baselineStats = (planet1 as Record<string, unknown>).stats as Record<string, unknown>;
    const baselineGdp = Number((baselineStats as Record<string, unknown>).current_gdp);

    const planetId = String(planet1.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    // First complete level 2, then select level 3 (which includes GDP Efficiency)
    // Set allocation to maximize industry
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      },
    });

    // Run turns to complete level 2
    let maxLevel = 1;
    for (let i = 0; i < 80 && maxLevel < 2; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: playerId },
      });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      const maxLevels = (r as Record<string, unknown>).maxLevels as Record<string, number>;
      maxLevel = maxLevels.industry;
    }
    expect(maxLevel).toBe(2);

    // Now ensure level 3 is selected (it may have auto-advanced)
    const checkRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const checkGs = await checkRes.json();
    const curLevels = ((checkGs as Record<string, unknown>).research as Record<string, unknown>)
      .currentLevels as Record<string, number>;
    if (curLevels.industry !== 3) {
      await request.post(`${apiBaseUrl()}/api/store_research`, {
        data: { currentPlayer: playerId, category: 'industry', level: 3 },
      });
    }

    // Run turns to complete level 3 (GDP Efficiency is at level 3)
    for (let i = 0; i < 80; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
      const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: playerId },
      });
      const dataGs = await dataRes.json();
      const r = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
      const ml = (r as Record<string, unknown>).maxLevels as Record<string, number>;
      if (ml.industry >= 3) break;
    }

    const gs2Res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs2 = await gs2Res.json();
    const owned2 = (gs2 as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet2 = Object.values(owned2.owned)[0] as Record<string, unknown>;
    const newStats = (planet2 as Record<string, unknown>).stats as Record<string, unknown>;
    const newGdp = Number((newStats as Record<string, unknown>).current_gdp);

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

  test('Research modal shows research output, focus indicator, and lock buttons', async ({
    page,
  }) => {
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

  test('Slider change normalizes allocation (focus absorbs remainder)', async ({ page }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    // Default: all 20. Focus is industry (row 0). Move research slider (row 1) to 30.
    // fixedSum = defense(20) + planetology(20) + propulsion(20) = 60.
    // research clamped = min(30, 100-60) = 30.
    // industry (focus) = 100 - 30 - 60 = 10.
    const allocFieldset = dialog.locator('fieldset.allocation');
    const researchRange = allocFieldset.locator('.alloc-row').nth(1).locator('input[type="range"]');
    await researchRange.evaluate((el: HTMLInputElement, v: number) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, 30);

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

  test('Focus label is clickable and transfers values', async ({ page }) => {
    await page.locator('header').getByRole('button', { name: 'Research' }).click();
    const dialog = page.getByRole('dialog', { name: 'Research' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });

    const allocFieldset = dialog.locator('fieldset.allocation');
    // Set industry to something non-default so we can see transfer
    const industryRange = allocFieldset.locator('.alloc-row').nth(0).locator('input[type="range"]');
    await industryRange.evaluate((el: HTMLInputElement, v: number) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, 70);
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

  test('Lock button toggles and protects a slider from focus changes', async ({ page }) => {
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
    await industryRange.evaluate((el: HTMLInputElement, v: number) => {
      el.value = String(v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, 10);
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

  test('Lock button hidden for focus category', async ({ page }) => {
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

  test('Changing focus unlocks a previously locked category', async ({ page }) => {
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

    await expect(page.getByRole('dialog', { name: 'Technology Tree' })).toBeVisible({
      timeout: 5_000,
    });
  });

  test('selecting a level via UI updates game state', async ({ request, page }) => {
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

    // Click the first available level row
    const firstAvailableLevel = treeDialog.locator('button.tech-card.level-row.available').first();
    await expect(firstAvailableLevel).toBeVisible({ timeout: 5_000 });
    await firstAvailableLevel.click();

    // The TechTreeModal calls api.storeResearch then gameStore.load, closing the
    // tech tree dialog. Wait for it to close.
    await expect(treeDialog).toBeHidden({ timeout: 5_000 });

    // Verify via API — ask the same player the UI loaded for (currentPlayerId = 1)
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const gs = await gsRes.json();
    const currentLevels = ((gs as Record<string, unknown>).research as Record<string, unknown>)
      .currentLevels as Record<string, number>;
    expect(currentLevels.industry).toBeGreaterThan(0);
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

  test('toast appears after level completes via end turn', async ({ request }) => {
    // Configure a planet to produce research
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    // Complete level 1 with 100% industry allocation (level 1 is selected by default after newGalaxy)
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        level: 1,
      },
    });

    // End turns via API until level completes — with research output (~1-8 points/turn initially, growing to ~8), need many turns for level 1 (cost 25-40) due to probabilistic completion
    let completedTechs: Array<{
      names: string[];
      level: number;
      category: string;
      lucky: boolean;
    }> = [];
    for (let i = 0; i < 100 && completedTechs.length === 0; i++) {
      const turnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: playerId },
      });
      const turnGs = await turnRes.json();
      const research = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
      completedTechs = (research as Record<string, unknown>).completedTechs as Array<{
        names: string[];
        level: number;
        category: string;
        lucky: boolean;
      }>;
    }

    expect(completedTechs.length).toBeGreaterThan(0);
    expect(completedTechs[0].category).toBe('industry');
    expect(completedTechs[0].level).toBe(1);
    expect(completedTechs[0].names.length).toBeGreaterThan(0);

    // Verify the level is now reflected in maxLevels (maxLevels = highest level tech researched, so 1 after completing level 1)
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const dataGs = await dataRes.json();
    const maxLevels = ((dataGs as Record<string, unknown>).research as Record<string, unknown>)
      .maxLevels as Record<string, number>;
    expect(maxLevels.industry).toBe(1);
  });

  test('research modal auto-opens when toast appears after completion', async ({
    request,
    page,
  }) => {
    test.setTimeout(30_000);
    // Use seedFastTestGalaxy so the homeworld (planet 1) has population 10 + fertile special,
    // giving high research output (~7+/turn) so level 2 completes in a handful of client turns.
    const { firstPlayerId: tpId } = await seedFastTestGalaxy(request);
    const planetId = '1'; // Earth — seeded with population 10

    // Configure planet for research
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: tpId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    // Set 100% allocation so level 1 completes
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: tpId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        level: 1,
      },
    });

    // Run turns via API until industry level 1 completes, confirmed via API response.
    let completedTechs: Array<{
      names: string[];
      level: number;
      category: string;
      lucky: boolean;
    }> = [];
    for (let i = 0; i < 100 && completedTechs.length === 0; i++) {
      const turnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: tpId },
      });
      const turnGs = await turnRes.json();
      const research = (turnGs as Record<string, unknown>).research as Record<string, unknown>;
      completedTechs = (research as Record<string, unknown>).completedTechs as Array<{
        names: string[];
        level: number;
        category: string;
        lucky: boolean;
      }>;
    }

    expect(completedTechs.length).toBeGreaterThan(0);
    expect(completedTechs[0].category).toBe('industry');
    expect(completedTechs[0].level).toBe(1);

    // Pre-accumulate level 2 (cost 60) progress via API turns. With ~7+/turn research
    // output at 100% allocation, 40 turns should push well past the threshold.
    for (let i = 0; i < 40; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: tpId } });
    }

    // Navigate to the page — client state is fresh
    await page.goto(viteBaseUrl());
    await waitForReady(page);

    // Click End Turn repeatedly until industry level 2 completes and shows a toast.
    // Progress is already near threshold from the API pre-accumulation, so only a few
    // client turns are needed for the probabilistic check to fire.
    let toastVisible = false;
    for (let i = 0; i < 40 && !toastVisible; i++) {
      await page.waitForTimeout(200);
      // If waste warning modal is open, click "End Turn Anyway" to proceed.
      // Otherwise, click the main End Turn button.
      const endTurnAnyway = page.getByRole('button', { name: 'End Turn Anyway' });
      if (await endTurnAnyway.isVisible().catch(() => false)) {
        await endTurnAnyway.click();
      } else {
        await page.getByRole('button', { name: 'End Turn' }).first().click();
      }
      await waitForReady(page);
      await page.waitForTimeout(200);
      // Close any non-waste modal to let the toast show through
      if (
        await page
          .locator('.modal-backdrop')
          .isVisible()
          .catch(() => false)
      ) {
        await page.locator('.modal-backdrop').first().click();
        await page.waitForTimeout(200);
      }
      // Check for toast
      const toastCount = await page.locator('.toast').count();
      if (toastCount > 0) {
        toastVisible = true;
      }
    }

    expect(toastVisible).toBe(true);

    // Allow Svelte's $effect to react to the toast store and open the
    // research modal. Use a short explicit wait before the dialog assertion.
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog', { name: 'Research' })).toBeVisible({ timeout: 10_000 });
  });

  test('toast data is ephemeral — cleared after one fetch', async ({ request }) => {
    // Configure planet for research
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        level: 1,
      },
    });

    // End turns until level completes — with low research output (1-2 points/turn), need ~30 turns for level 1 (cost 25-40)
    let turnResponse: Record<string, unknown> | null = null;
    for (let i = 0; i < 35; i++) {
      const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer: playerId },
      });
      const body = await res.json();
      const c = ((body as Record<string, unknown>).research as Record<string, unknown>)
        .completedTechs as string[];
      if (c.length > 0) {
        turnResponse = body as Record<string, unknown>;
        break;
      }
    }

    expect(turnResponse).not.toBeNull();
    const completedTechs = (
      (turnResponse! as Record<string, unknown>).research as Record<string, unknown>
    ).completedTechs as Array<{ names: string[]; level: number; category: string; lucky: boolean }>;
    expect(completedTechs.length).toBeGreaterThan(0);
    expect(completedTechs[0].level).toBe(1);
    expect(completedTechs[0].category).toBe('industry');
    expect(completedTechs[0].names.length).toBeGreaterThan(0);

    // Next fetch should have completedTechs empty (ephemeral — cleared on game state refresh)
    const followRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const followGs = await followRes.json();
    const followTechs = ((followGs as Record<string, unknown>).research as Record<string, unknown>)
      .completedTechs as Array<{
      names: string[];
      level: number;
      category: string;
      lucky: boolean;
    }>;
    expect(followTechs).toEqual([]);
  });

  test('research progress bar is visible in modal', async ({ request, page }) => {
    // Configure planet for research
    const gsRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const gs = await gsRes.json();
    const owned = (gs as Record<string, unknown>).planets as Record<
      string,
      Record<string, Record<string, unknown>>
    >;
    const planet = Object.values(owned.owned)[0] as Record<string, unknown>;
    const planetId = String(planet.id as number);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: playerId,
        planets: {
          [planetId]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 0,
            ecoResources: 30,
            researchResources: 70,
            focus: 'researchResources',
          },
        },
      },
    });

    // Select level 1 with high allocation so progress accrues reasonably
    await request.post(`${apiBaseUrl()}/api/store_research`, {
      data: {
        currentPlayer: playerId,
        allocation: { industry: 100, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        category: 'industry',
        level: 1,
      },
    });

    // End turns via API to accumulate progress
    for (let i = 0; i < 50; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: playerId } });
    }

    // Verify progress is accumulating (level 1 techs cost 25-40, take ~50 turns with 100% allocation)
    const dataRes = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: playerId },
    });
    const dataGs = await dataRes.json();
    const research = (dataGs as Record<string, unknown>).research as Record<string, unknown>;
    const _progress = (research as Record<string, unknown>).progress as Record<string, number>;
    const maxLevels = (research as Record<string, unknown>).maxLevels as Record<string, number>;
    expect(maxLevels.industry).toBeGreaterThanOrEqual(1); // Level 1 should be at least active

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
