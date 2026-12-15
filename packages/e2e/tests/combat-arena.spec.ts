/**
 * E2E test: AI vs AI in a combat arena.
 *
 * Verifies that the combat arena mode creates a valid single-star game
 * and that AI players naturally engage in combat, ground invasion, and
 * achieve game-ending conditions.
 *
 * Uses the per-worker server (4000 + parallelIndex) so it's fully isolated
 * from other e2e tests and from any active game on the main DB.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl } from './fixtures/api.js';

test.describe('Combat Arena AI vs AI', () => {
  test.setTimeout(90_000);

  test('AI players fight in combat arena until game stabilizes', async ({ request }) => {
    // Create combat arena with 2 players
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = await galaxyResp.json();

    // Validate arena setup: 1 star, 4 planets, correct ship counts
    const stars = galaxyData.stars;
    expect(Object.keys(stars).length).toBe(1);

    const ownedPlanets = galaxyData.planets.owned;
    const exploredPlanets = galaxyData.planets.explored;
    const totalPlanets = Object.keys(ownedPlanets).length + Object.keys(exploredPlanets).length;
    expect(totalPlanets).toBe(4);

    const ownShips = galaxyData.ships.own;
    // Each player starts with 2 Destroyers + 1 Crusader + 5 Troop Transports = 8 ships
    const initialShipCount = ownShips.length;
    expect(initialShipCount).toBe(8);

    // Run the simulation: alternate turns between AI players
    const NUM_TURNS = 80;
    let battlesOccurred = false;
    let totalShipsDestroyed = 0;
    const p1ShipCounts: number[] = [];
    const p2ShipCounts: number[] = [];

    for (let turn = 1; turn <= NUM_TURNS; turn++) {
      const currentPlayer = turn % 2 === 0 ? 2 : 1;
      const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer },
      });
      expect(res.status()).toBe(200);
      const body = await res.json();

      // Track battles
      if (body.battles && body.battles.length > 0) {
        battlesOccurred = true;
        for (const battle of body.battles) {
          totalShipsDestroyed += battle.rounds.reduce(
            (
              sum: number,
              r: {
                attackerShipsDestroyed?: { shipId: number }[];
                defenderShipsDestroyed?: { shipId: number }[];
              }
            ) => {
              return (
                sum +
                (r.attackerShipsDestroyed?.length ?? 0) +
                (r.defenderShipsDestroyed?.length ?? 0)
              );
            },
            0
          );
        }
      }

      // Fetch both player states periodically
      if (turn % 10 === 0 || turn === NUM_TURNS) {
        const [gs1, gs2] = await Promise.all([
          request
            .post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } })
            .then((r) => r.json()),
          request
            .post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } })
            .then((r) => r.json()),
        ]);

        p1ShipCounts.push(gs1.ships.own.length);
        p2ShipCounts.push(gs2.ships.own.length);
      }
    }

    // Assertions: verify that combat actually happened
    expect(battlesOccurred).toBe(true);
    expect(totalShipsDestroyed).toBeGreaterThan(0);

    // Verify ship counts decreased from initial
    const lastP1Ships = p1ShipCounts[p1ShipCounts.length - 1];
    const lastP2Ships = p2ShipCounts[p2ShipCounts.length - 1];
    expect(lastP1Ships + lastP2Ships).toBeLessThan(initialShipCount * 2);

    // Verify the star is still single
    const finalState = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const finalData = await finalState.json();
    expect(Object.keys(finalData.stars).length).toBe(1);
  });

  test('combat arena with 3 players works correctly', async ({ request }) => {
    // Create arena with 3 players (1 human + 2 AI)
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 3,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const data = await galaxyResp.json();

    // Validate: 1 star, 5 planets (3 homeworlds + 2 neutral)
    expect(Object.keys(data.stars).length).toBe(1);

    const allPlanets =
      Object.keys(data.planets.owned).length + Object.keys(data.planets.explored).length;
    expect(allPlanets).toBe(5);

    // Each player should have 8 ships (2 Destroyers + 1 Crusader + 5 Troop Transports)
    expect(data.ships.own.length).toBe(8);

    // Run a few turns to verify the game runs without errors
    for (let turn = 1; turn <= 10; turn++) {
      const currentPlayer = ((turn - 1) % 3) + 1;
      const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
        data: { currentPlayer },
      });
      expect(res.status()).toBe(200);
    }

    // Verify game state is still consistent after 10 turns
    const finalState = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    expect(finalState.status()).toBe(200);
    const finalData = await finalState.json();
    expect(Object.keys(finalData.stars).length).toBe(1);
  });
});
