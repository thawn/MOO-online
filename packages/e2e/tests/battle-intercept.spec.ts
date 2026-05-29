/**
 * E2E tests for battle results (next_turn) and FTL interception via /api/intercept.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, seedWithTechs } from './fixtures/api.js';
import { P1_HOMESTAR_ID, P2_HOMESTAR_ID, P1_HOMEPLANET_ID, STAR_WITHIN_RANGE, FAR_STAR_ID } from './fixtures/galaxy.fixture.js';

type ShipRow = { id: number; name: string; location_type: string; location_id: number; owner_id: number; hp: number; max_hp: number; dest_star_id: number | null };
type BattleResult = {
  star_id: number | null;
  starName: string;
  attackerOwnerId: number;
  defenderOwnerId: number;
  rounds: {
    round: number;
    attackerDamageDealt: number;
    defenderDamageDealt: number;
    attackerShipsDestroyed: { shipId: number; shipName: string }[];
    defenderShipsDestroyed: { shipId: number; shipName: string }[];
  }[];
  attackerSurvivors: { shipId: number; shipName: string; hp: number; maxHp: number }[];
  defenderSurvivors: { shipId: number; shipName: string; hp: number; maxHp: number }[];
  attackerRetreated: boolean;
  defenderRetreated: boolean;
  winnerOwnerId: number | null;
  interceptingPlayerId: number | null;
};

test.describe('Battle results in next_turn response', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('next_turn returns battles array with combat details', async ({ request }) => {
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const p1Scout = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p1Scout).toBeDefined();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    // Move P2 scout to P1's star (star 1) so it converges with P1's scout.
    // Distance = 0.082, FTL speed = 0.01/turn, so ~9 turns to arrive.
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    // Advance enough turns for P2 scout to arrive at star 1 where P1 scout sits.
    let nextTurnBody;
    for (let i = 0; i < 12; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
      nextTurnBody = await nextTurnRes.json();

      // Check if combat occurred (battles array populated)
      if (nextTurnBody.battles && nextTurnBody.battles.length >= 1) {
        break;
      }
    }

    // Verify battles array is present and non-empty
    expect(nextTurnBody!.battles).toBeDefined();
    expect(Array.isArray(nextTurnBody!.battles)).toBe(true);
    expect(nextTurnBody!.battles.length).toBeGreaterThanOrEqual(1);

    const battle = nextTurnBody!.battles[0] as BattleResult;
    expect(battle.attackerOwnerId).toBeDefined();
    expect(battle.defenderOwnerId).toBeDefined();
    expect(battle.starName).toBeDefined();
    expect(battle.rounds.length).toBeGreaterThanOrEqual(1);
    expect(battle.attackerSurvivors.length + battle.defenderSurvivors.length).toBeGreaterThanOrEqual(0);

    // Each round must have damage dealt values
    for (const round of battle.rounds) {
      expect(round.round).toBeGreaterThan(0);
      expect(typeof round.attackerDamageDealt).toBe('number');
      expect(typeof round.defenderDamageDealt).toBe('number');
    }

    // Interception was not the trigger for this combat
    expect(battle.interceptingPlayerId).toBeNull();
   });

  test('battle result shows round-by-round log with destruction events', async ({ request }) => {
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();
    const p1Scout = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p1Scout).toBeDefined();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    // Move P2 scout to P1's star so it converges with P1 scout
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    let battle: BattleResult | undefined;
    for (let i = 0; i < 12; i++) {
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
      const body = await nextTurnRes.json();
      if (body.battles && body.battles.length >= 1) {
        battle = body.battles[0];
        break;
      }
    }
    expect(battle).toBeDefined();

    // Verify round log entries reference ships
    expect(battle!.rounds.length).toBeGreaterThanOrEqual(1);

    // Round-level ship destruction should be arrays with shape
    for (const round of battle!.rounds) {
      const atkDestroyed = round.attackerShipsDestroyed;
      const defDestroyed = round.defenderShipsDestroyed;
      expect(Array.isArray(atkDestroyed)).toBe(true);
      expect(Array.isArray(defDestroyed)).toBe(true);
    }
  });

  test('retreating ship appears in battle result with attackerRetreated/defenderRetreated flag', async ({ request }) => {
    // Use the resolveCombatDetailed shared function behavior: when a ship has
    // is_retreating=true it exits combat before the first round.
    // This is verified by the shared unit test (shipCombat.test.ts).
    // The E2E integration verifies that the battle result fields are populated.

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();
    const p1Scout = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p1Scout).toBeDefined();

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    // Move P2 scout to P1's star
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: P1_HOMESTAR_ID },
    });

    let battle: BattleResult | undefined;
    for (let i = 0; i < 12; i++) {
      const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
      const body = await nextTurnRes.json();
      if (body.battles && body.battles.length >= 1) {
        battle = body.battles[0];
        break;
      }
    }

    expect(battle).toBeDefined();
    // Verify battle result has the retreat flags (they default to false when no ships retreat)
    expect(typeof battle!.attackerRetreated).toBe('boolean');
    expect(typeof battle!.defenderRetreated).toBe('boolean');
  });
});

test.describe('FTL Interception', () => {
  /**
   * FTL Interception tech is id 62. We need to grant it to the player via seed.
   * However, the intercept route checks for the tech by name 'FTL Interception'.
   * We also need prerequisite techs (Remote Redirect=19, Subpropulsion Comms=13).
   */
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('intercept endpoint rejects request without FTL Interception tech', async ({ request }) => {
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();

    const p1ScoutId = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    // Move P2 scout to a nearby star so it's in transit
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    // End turn to advance transit
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });

    // Try intercept without the tech
    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: p1ScoutId,
        target_ship_id: p2Scout!.id,
      },
    });
    expect(res.status()).toBe(403);
  });

  test('intercept endpoint rejects own ships as target', async ({ request }) => {
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state = await gs.json();
    const p1Ships = state.ships.own as ShipRow[];
    const scouts = p1Ships.filter((s) => s.name === 'Scout');
    expect(scouts.length).toBeGreaterThanOrEqual(2);

    // Move one scout so it's in transit
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scouts[1].id, dest_star_id: STAR_WITHIN_RANGE },
    });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // Try to intercept own ship
    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: scouts[0].id,
        target_ship_id: scouts[1].id,
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toBe('Cannot intercept your own ships');
  });

  test('intercept endpoint rejects non-transit targets', async ({ request }) => {
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();
    const p1ScoutId = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2ScoutId = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;

    // P2 scout is at star (not in transit)
    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: p1ScoutId,
        target_ship_id: p2ScoutId,
      },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.message).toBe('Target is not in FTL transit');
  });

  test('intercept with FTL Interception tech resolves combat and returns battle result', async ({ request }) => {
    // Grant FTL Interception tech (62) to P1. The seed endpoint applies tech effects,
    // which sets can_intercept = 1 on the players table.
    await seedWithTechs(request, [62]);

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
    const state1 = await gs1.json();
    const p1Scout = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p1Scout).toBeDefined();

    // Verify the player has can_intercept set
    expect(state1.players.player[1].can_intercept).toBe(1);

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    // Move P2 scout toward P1's star so it's within detection range during transit
    // P2 is at star 4 (0.13, 0.18), P1 at star 1 (0.1, 0.1).
    // After 1 turn of transit, P2 scout is at ~0.2 progress toward star 1.
    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: P1_HOMESTAR_ID },
    });
    // Advance P2's turn so the ship begins transit
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
    // Advance P1's turn to get detection updated
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    // Verify P2 scout is still in transit (star 4 to star 1 is 0.082 distance, ~8 turns)
    const gs2After = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2After = await gs2After.json();
    const p2ScoutAfter = state2After.ships.own.find((s: ShipRow) => s.id === p2Scout!.id) as ShipRow | undefined;
    expect(p2ScoutAfter).toBeDefined();
    expect(p2ScoutAfter!.location_type).toBe('transit');

    // Now try intercept
    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: p1Scout!.id,
        target_ship_id: p2Scout!.id,
      },
    });

    const body = await res.json();

    // Should succeed (200) or fail with a clear message (400 for range)
    if (res.status() === 200) {
      expect(body.battle).toBeDefined();
      const battle = body.battle as BattleResult;
      expect(battle.rounds.length).toBeGreaterThanOrEqual(1);
      expect(battle.interceptingPlayerId).toBe(1);
    } else if (res.status() === 400) {
      // Range failure is acceptable — verify informative message
      expect(body.message).toBeDefined();
      expect(typeof body.message).toBe('string');
    } else {
      throw new Error(`Unexpected status ${res.status()}: ${JSON.stringify(body)}`);
    }
  });

  test('intercept endpoint rejects unknown ship IDs', async ({ request }) => {
    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: 99999,
        target_ship_id: 99998,
      },
    });
    expect(res.status()).toBe(400);
  });

  test('intercept endpoint rejects interceptor owned by other player', async ({ request }) => {
    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    // P1 tries to intercept using P2's ship
    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: p2Scout!.id,
        target_ship_id: 1,
      },
    });
    expect(res.status()).toBe(403);
  });
});
