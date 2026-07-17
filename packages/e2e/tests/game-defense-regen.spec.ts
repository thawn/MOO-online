/**
 * E2E test: homeworld defense should NOT regenerate after being destroyed
 * when defenseResources is 0.
 *
 * Bug found & fixed: resolveLocationCombatWithDefense did not mark a defense
 * ship as destroyed when it was absent from the combat survivors list.
 * The defenseRemaining map defaulted to the original defense value, so
 * destroyed defenses were never persisted to the planet row.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedWithOpts } from './fixtures/api.js';
import { P2_HOMEPLANET_ID } from './fixtures/galaxy.fixture.js';

test.describe('Homeworld defense does not regenerate', () => {
  test('defense stays at 0 after destruction when defenseResources is 0', async ({ request }) => {
    // 1. Seed with 'combat' scenario: P1 fleet at star 4, P2 homeworld defense=1
    await seedWithOpts(request, { scenario: 'combat' });

    // 2. Verify P2 homeworld defense starts at 1 (homeworld grant)
    const gsP2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const stateP2 = await gsP2.json();
    const p2Planet: Record<string, unknown> = stateP2.planets.owned[P2_HOMEPLANET_ID];
    expect(p2Planet.defense).toBe(1);

    // 3. Force P2 defenseResources=0 BEFORE the turn, so no defense regeneration
    //    happens during applyTurnForPlayer (which runs before combat).
    //    Without this, the AI sets defenseResources > 0 during its turn,
    //    and defense grows before combat, leaving a non-zero fraction after.
    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 2,
        planets: {
          [P2_HOMEPLANET_ID]: {
            shipResources: 0,
            defenseResources: 0,
            industryResources: 80,
            ecoResources: 20,
            researchResources: 0,
            focus: 'industryResources',
          },
        },
      },
    });

    // 4. Advance turn — combat triggers (P1 fleet at star 4 vs P2 homeworld defense)
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // 5. Capture post-combat defense value (may not be exactly 0 due to combat rounding)
    const gsP2After = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const stateP2After = await gsP2After.json();
    const p2PlanetAfter: Record<string, unknown> = stateP2After.planets.owned[P2_HOMEPLANET_ID];
    const defenseAfterCombat = p2PlanetAfter.defense as number;
    expect(defenseAfterCombat, 'Defense should be reduced after combat').toBeLessThan(1);

    // 6. Advance several more turns, reset P2 defenseResources=0 before each turn,
    //    and verify defense stays the same (does not regenerate)
    for (let turn = 1; turn <= 5; turn++) {
      await request.post(`${apiBaseUrl()}/api/store_user_input`, {
        data: {
          currentPlayer: 2,
          planets: {
            [P2_HOMEPLANET_ID]: {
              shipResources: 0,
              defenseResources: 0,
              industryResources: 80,
              ecoResources: 20,
              researchResources: 0,
              focus: 'industryResources',
            },
          },
        },
      });

      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

      const st = await request
        .post(`${apiBaseUrl()}/api/get_player_game_data`, {
          data: { currentPlayer: 2 },
        })
        .then((r) => r.json());
      const planet: Record<string, unknown> = st.planets.owned[P2_HOMEPLANET_ID];
      expect(planet.defense, `Defense should not regenerate after turn ${turn}`).toBe(
        defenseAfterCombat
      );
    }
  });

  test('defense regenerates correctly when defenseResources > 0 (positive control)', async ({
    request,
  }) => {
    const galaxyRes = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
    });
    expect(galaxyRes.status()).toBe(200);
    const galaxyData = await galaxyRes.json();
    const p1PlanetId = Number(Object.keys(galaxyData.planets.owned)[0]);

    await request.post(`${apiBaseUrl()}/api/store_user_input`, {
      data: {
        currentPlayer: 1,
        planets: {
          [p1PlanetId]: {
            shipResources: 0,
            defenseResources: 20,
            industryResources: 40,
            ecoResources: 30,
            researchResources: 10,
            focus: 'industryResources',
          },
        },
      },
    });

    const beforeData = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const beforePlanet: Record<string, unknown> = (await beforeData.json()).planets.owned[
      p1PlanetId
    ];
    const defenseBefore = beforePlanet.defense as number;

    for (let i = 0; i < 5; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    }

    const afterPlanet: Record<string, unknown> = (
      await request
        .post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } })
        .then((r) => r.json())
    ).planets.owned[p1PlanetId];
    const defenseAfter = afterPlanet.defense as number;

    expect(defenseAfter, 'Defense should have grown with 20% allocation').toBeGreaterThan(
      defenseBefore
    );
  });
});
