# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: ui-deployment.spec.ts >> Deployment: edge cases >> Deployment target is cleared after dispatch (one-time use)
- Location: tests/ui-deployment.spec.ts:437:8

# Error details

```
Error: expect(received).toBeNull()

Received: 2
```

# Page snapshot

```yaml
- main [ref=e3]:
    - generic [ref=e4]:
        - heading "Master of Orion Online" [level=1] [ref=e5]
        - generic [ref=e7]:
            - button "Settings" [ref=e8] [cursor=pointer]: ⚙
            - button "👥 Players" [ref=e9] [cursor=pointer]
            - button "🔬 Research" [ref=e10] [cursor=pointer]
            - button "🪐 Planets" [ref=e11] [cursor=pointer]
            - button "🚀 Ships" [ref=e12] [cursor=pointer]
            - button "Battles" [ref=e13] [cursor=pointer]
            - generic [ref=e14] [cursor=pointer]:
                - text: 'Empire focus: Ships'
                - combobox [ref=e15]:
                    - option "Industry"
                    - option "Ecology"
                    - option "Research"
                    - option "Ships" [selected]
                    - option "Defense"
            - button "💰 500.0 ▲ +25.0" [ref=e16] [cursor=pointer]:
                - generic [ref=e17]: 💰
                - generic [ref=e18]: '500.0'
                - generic [ref=e19]: ▲ +25.0
            - button "End Turn (0)" [ref=e20] [cursor=pointer]
    - generic [ref=e21]:
        - img "Galaxy map" [ref=e24]:
            - button "Select star Alpha" [ref=e25] [cursor=pointer]:
                - generic [ref=e29]: Alpha
                - button "Select unarmed ship at Alpha" [ref=e30]
                - generic [ref=e32]: '2'
                - button "Select colony ship at Alpha" [ref=e33]
            - button "Select star Beta" [ref=e35] [cursor=pointer]:
                - generic [ref=e38]: Beta
            - button "Select star Gamma" [ref=e39] [cursor=pointer]:
                - generic [ref=e41]: Gamma
            - button "Select star Delta" [ref=e42] [cursor=pointer]:
                - generic [ref=e44]: Delta
            - button "Select star Epsilon" [ref=e46] [cursor=pointer]:
                - generic [ref=e48]: Epsilon
        - complementary [ref=e49]:
            - 'button "yellow star Alpha ✎ yellow deployment target: 2 System focus: Empire Focus Set Deployment" [ref=e50] [cursor=pointer]':
                - img "yellow star" [ref=e51]
                - generic [ref=e52]:
                    - textbox [ref=e54]:
                        - generic [ref=e55]: Alpha
                        - generic "Double-click to rename" [ref=e56]: ✎
                    - generic [ref=e57]: yellow
                    - generic [ref=e58]: 'deployment target: 2'
                - generic [ref=e59]:
                    - generic [ref=e60]: 'System focus:'
                    - combobox "System focus:" [ref=e61]:
                        - option "Empire Focus" [selected]
                        - option "Industry"
                        - option "Ecology"
                        - option "Research"
                        - option "Ships"
                        - option "Defense"
                - button "Set Deployment" [ref=e62]
            - generic [ref=e63]:
                - button "terran medium planet Earth ✎ medium terran fertile 👤 10.0 / 9.6 ⚙️ 100.0 🛡️ 1.0 💰 200.0 🗡 0.0 Population 10.0 / 9.6 → 9.8 Industry 100.0 / 96.0 → 96.0 GDP 200.0 → 193.5 Defense 1.0 → 1.0 Troops 0.0 / 4.9 → 1.0 Ships* 75.0% Defense 0.0% Lock Defense Industry 0.0% Lock Industry Ecology 25.0% Lock Ecology Research 0.0% Lock Research" [ref=e64] [cursor=pointer]:
                    - generic [ref=e65]:
                        - img "terran medium planet" [ref=e66]
                        - generic [ref=e67]:
                            - textbox [ref=e69]:
                                - generic [ref=e70]: Earth
                                - generic "Double-click to rename" [ref=e71]: ✎
                            - generic [ref=e72]:
                                - generic [ref=e73]: medium
                                - generic [ref=e74]: terran
                                - 'generic "Fertile: Population growth increased by 50%." [ref=e75]': fertile
                            - generic [ref=e76]:
                                - generic "Population / Max Pop" [ref=e77]: 👤 10.0 / 9.6
                                - generic "Industry" [ref=e78]: ⚙️ 100.0
                                - generic "Defense" [ref=e79]: 🛡️ 1.0
                                - generic "GDP" [ref=e80]: 💰 200.0
                                - generic "Stationed Troops" [ref=e81]: 🗡 0.0
                    - generic [ref=e83]:
                        - generic [ref=e84]:
                            - generic [ref=e85]:
                                - generic [ref=e86]: Population
                                - generic [ref=e87]: 10.0 / 9.6
                                - generic [ref=e88]: → 9.8
                            - generic [ref=e89]:
                                - generic [ref=e90]: Industry
                                - generic [ref=e91]: 100.0 / 96.0
                                - generic [ref=e92]: → 96.0
                            - generic [ref=e93]:
                                - generic [ref=e94]: GDP
                                - generic [ref=e95]: '200.0'
                                - generic [ref=e96]: → 193.5
                            - generic [ref=e97]:
                                - generic [ref=e98]: Defense
                                - generic [ref=e99]: '1.0'
                                - generic [ref=e100]: → 1.0
                            - generic [ref=e101]:
                                - generic [ref=e102]: Troops
                                - generic [ref=e103]: 0.0 / 4.9
                                - generic [ref=e104]: → 1.0
                        - generic [ref=e105]:
                            - generic [ref=e106]:
                                - button "Ships*" [ref=e107]
                                - slider "Ships allocation" [ref=e108]: '75'
                                - generic [ref=e109]: 75.0%
                            - generic [ref=e110]:
                                - button "Defense" [ref=e111]
                                - slider "Defense allocation" [ref=e112]: '0'
                                - generic [ref=e113]: 0.0%
                                - button "Lock Defense" [ref=e114]: 🔓
                            - generic [ref=e115]:
                                - button "Industry" [ref=e116]
                                - slider "Industry allocation" [ref=e117]: '0'
                                - generic [ref=e118]: 0.0%
                                - button "Lock Industry" [ref=e119]: 🔓
                            - generic [ref=e120]:
                                - button "Ecology" [ref=e121]
                                - slider "Ecology allocation" [ref=e122]: '25'
                                - generic [ref=e123]: 25.0%
                                - button "Lock Ecology" [ref=e124]: 🔓
                            - generic [ref=e125]:
                                - button "Research" [ref=e126]
                                - slider "Research allocation" [ref=e127]: '0'
                                - generic [ref=e128]: 0.0%
                                - button "Lock Research" [ref=e129]: 🔓
                - button "terran medium planet New Eden medium terran 👤 0.0 / 9.6 ⚙️ 0.0 🛡️ 0.0 💰 0.0 🗡 0.0" [ref=e130] [cursor=pointer]:
                    - generic [ref=e131]:
                        - img "terran medium planet" [ref=e132]
                        - generic [ref=e133]:
                            - generic [ref=e134]: New Eden
                            - generic [ref=e135]:
                                - generic [ref=e136]: medium
                                - generic [ref=e137]: terran
                            - generic [ref=e138]:
                                - generic "Population / Max Pop" [ref=e139]: 👤 0.0 / 9.6
                                - generic "Industry" [ref=e140]: ⚙️ 0.0
                                - generic "Defense" [ref=e141]: 🛡️ 0.0
                                - generic "GDP" [ref=e142]: 💰 0.0
                                - generic "Stationed Troops" [ref=e143]: 🗡 0.0
                - button "arid small planet Richland small arid rich 👤 0.0 / 7.2 ⚙️ 0.0 🛡️ 0.0 💰 0.0 🗡 0.0" [ref=e144] [cursor=pointer]:
                    - generic [ref=e145]:
                        - img "arid small planet" [ref=e146]
                        - generic [ref=e147]:
                            - generic [ref=e148]: Richland
                            - generic [ref=e149]:
                                - generic [ref=e150]: small
                                - generic [ref=e151]: arid
                                - 'generic "Rich: GDP doubled (+100%)." [ref=e152]': rich
                            - generic [ref=e153]:
                                - generic "Population / Max Pop" [ref=e154]: 👤 0.0 / 7.2
                                - generic "Industry" [ref=e155]: ⚙️ 0.0
                                - generic "Defense" [ref=e156]: 🛡️ 0.0
                                - generic "GDP" [ref=e157]: 💰 0.0
                                - generic "Stationed Troops" [ref=e158]: 🗡 0.0
            - generic [ref=e159]:
                - heading "Ship Designs" [level=3] [ref=e160]
                - generic [ref=e161]:
                    - button "Combine All" [ref=e162] [cursor=pointer]
                    - button "Move All" [ref=e163] [cursor=pointer]
                - list [ref=e164]:
                    - listitem [ref=e165]:
                        - button "⠿" [ref=e166]
                        - generic [ref=e167]:
                            - textbox [ref=e169]:
                                - generic [ref=e170]: Scout
                                - generic "Double-click to rename" [ref=e171]: ✎
                            - generic [ref=e172]: small · Scout
                        - generic [ref=e173]: 'HP: 20/20'
                        - button "Move" [ref=e175] [cursor=pointer]
                    - listitem [ref=e176]:
                        - button "⠿" [ref=e177]
                        - generic [ref=e178]:
                            - textbox [ref=e180]:
                                - generic [ref=e181]: Scout
                                - generic "Double-click to rename" [ref=e182]: ✎
                            - generic [ref=e183]: small · Scout
                        - generic [ref=e184]: 'HP: 20/20'
                        - button "Move" [ref=e186] [cursor=pointer]
                    - listitem [ref=e187]:
                        - button "⠿" [ref=e188]
                        - generic [ref=e189]:
                            - textbox [ref=e191]:
                                - generic [ref=e192]: Colony Ship
                                - generic "Double-click to rename" [ref=e193]: ✎
                            - generic [ref=e194]: large · Colony Ship
                        - generic [ref=e195]: 'HP: 80/80'
                        - button "Move" [ref=e197] [cursor=pointer]
                - generic [ref=e198]:
                    - generic [ref=e199]:
                        - generic [ref=e200]: Production
                        - generic [ref=e201]: +0 cr/turn
                    - generic [ref=e203]:
                        - generic [ref=e204]: 'Target: 2'
                        - button "Change" [disabled] [ref=e205]
                        - button "Remove" [disabled] [ref=e206]
                    - generic [ref=e207]:
                        - generic [ref=e208]: Design
                        - combobox "Design" [ref=e209]:
                            - option "Colony Base (medium)" [selected]
                            - option "Colony Ship (large)"
                            - option "Colonist Transport (tiny)"
                            - option "Interstellar Colonist Transport (small)"
                            - option "Troop Transport (tiny)"
                            - option "Interstellar Troop Transport (small)"
                            - option "Scout (small)"
                            - option "Destroyer (small)"
                            - option "Frigate (medium)"
                            - option "Cruiser (large)"
                            - option "Battleship (huge)"
                            - option "Dreadnought (gigantic)"
                            - option "Crusader (large)"
                    - generic [ref=e210]: 'Cost: 700 PP'
                    - button "Queue Build" [ref=e211] [cursor=pointer]
                    - button "Repeat Previous" [ref=e212] [cursor=pointer]
                    - button "Build Trade Goods (2PP = 1 credit)" [ref=e213] [cursor=pointer]
                    - list [ref=e214]:
                        - generic [ref=e215]:
                            - generic [ref=e216]: Queue
                            - generic [ref=e217]: '150 PP/turn · Ships: 150'
                        - listitem [ref=e218]:
                            - button "⠿" [ref=e219]
                            - generic [ref=e220]: '1.'
                            - generic [ref=e221]: Colony Base
                            - generic [ref=e222]: 0/700 PP · 5 turns
                            - button "Remove from build queue" [ref=e223] [cursor=pointer]: ×
```

# Test source

```ts
  366 |       const stateNow = await gsNow.json();
  367 |       const ships = stateNow.ships.own as any[];
  368 |       const completedShip = ships.find((s) => s.name === 'Colony Base');
  369 |       if (completedShip) {
  370 |         // Verify ship is at star (not in transit)
  371 |         expect(completedShip.location_type).toBe('star');
  372 |         expect(completedShip.location_id).toBe(homeworldStarId);
  373 |
  374 |         // Verify deployment target was cleared
  375 |         const homeworldStar = (stateNow.stars as StarRow[]).find((s) => s.id === homeworldStarId);
  376 |         expect(homeworldStar?.deployment_target_star_id).toBeNull();
  377 |         break;
  378 |       }
  379 |     }
  380 |   });
  381 |
  382 |   test('Removing deployment target prevents future dispatch', async ({ page, request }) => {
  383 |     // seedFastTestGalaxy creates stars 1-5, with star 1 = Alpha (homeworld), star 2 = Beta (secondary)
  384 |     const homeworldStarId = 1;
  385 |     const destStarId = 2;
  386 |
  387 |     // Set deployment target
  388 |     await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
  389 |       data: {
  390 |         currentPlayer: 1,
  391 |         star_id: homeworldStarId,
  392 |         target_star_id: destStarId,
  393 |       },
  394 |     });
  395 |     await reloadGameState(page, 1);
  396 |
  397 |     // Remove deployment target via UI
  398 |     await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
  399 |     await expect(page.locator('.deployment-cancel-btn')).toHaveCount(2);
  400 |     await expect(page.locator('.deployment-cancel-btn').nth(1)).toBeVisible();
  401 |     await expect(page.locator('.deployment-cancel-btn').nth(1)).toBeEnabled();
  402 |     await page.locator('.deployment-cancel-btn').nth(1).click();
  403 |     await page.waitForTimeout(500);
  404 |
  405 |     // Check what the server sees before assertion
  406 |     const beforeGs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  407 |     const beforeState = await beforeGs.json();
  408 |     const beforeHomeworldStar = (beforeState.stars as StarRow[]).find((s) => s.id === homeworldStarId);
  409 |     console.log('After click - deployment target:', beforeHomeworldStar?.deployment_target_star_id);
  410 |
  411 |     // Verify target cleared
  412 |     const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  413 |     const stateAfter = await gsAfter.json();
  414 |     const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
  415 |     expect(homeworldStar?.deployment_target_star_id).toBeNull();
  416 |
  417 |     // Build a ship (should not auto-dispatch)
  418 |     await buildShip(page);
  419 |
  420 |     // Advance turn
  421 |     await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  422 |
  423 |     // Verify ship stayed at star
  424 |     const gsFinal = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  425 |     const stateFinal = await gsFinal.json();
  426 |     const ships = stateFinal.ships.own as any[];
  427 |     const newShip = ships.find((s) => s.location_type === 'star' && s.location_id === homeworldStarId);
  428 |     expect(newShip).toBeDefined();
  429 |   });
  430 | });
  431 |
  432 | test.describe('Deployment: edge cases', () => {
  433 |   test.beforeEach(async ({ request, page }) => {
  434 |     await seedFastTestGalaxy(request);
  435 |     await page.goto(viteBaseUrl());
  436 |     await waitForReady(page);
  437 |   });  test('Deployment target is cleared after dispatch (one-time use)', async ({ page, request }) => {
  438 |     // seedFastTestGalaxy: star 1 = homeworld, star 2 = secondary
  439 |     const homeworldStarId = 1;
  440 |     const destStarId = 2;
  441 |
  442 |     // Set deployment target
  443 |     await request.post(`${apiBaseUrl()}/api/set_deployment_target`, {
  444 |       data: {
  445 |         currentPlayer: 1,
  446 |         star_id: homeworldStarId,
  447 |         target_star_id: destStarId,
  448 |       },
  449 |     });
  450 |     await reloadGameState(page, 1);
  451 |
  452 |     // Build and dispatch first ship
  453 |     await page.evaluate((id: number) => (window as any).__selectStar(id), homeworldStarId);
  454 |     await buildShip(page);
  455 |
  456 |     // Debug: check what design was selected
  457 |     const designText = await page.locator('#build-design-select option:checked').textContent();
  458 |     console.log('Design selected for build:', designText);
  459 |
  460 |     await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  461 |
  462 |     // Verify deployment target was cleared
  463 |     const gsAfter = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  464 |     const stateAfter = await gsAfter.json();
  465 |     const homeworldStar = (stateAfter.stars as StarRow[]).find((s) => s.id === homeworldStarId);
> 466 |     expect(homeworldStar?.deployment_target_star_id).toBeNull();
      |                                                      ^ Error: expect(received).toBeNull()
  467 |
  468 |     // Build second ship - should NOT auto-dispatch
  469 |     await buildShip(page);
  470 |     await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  471 |
  472 |     // Verify second ship stayed at star
  473 |     const gsFinal = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  474 |     const stateFinal = await gsFinal.json();
  475 |     const ships = stateFinal.ships.own as any[];
  476 |     const secondShip = ships.find((s) => s.location_type === 'star' && s.location_id === homeworldStarId);
  477 |     expect(secondShip).toBeDefined();
  478 |   });
  479 | });
  480 |
```
