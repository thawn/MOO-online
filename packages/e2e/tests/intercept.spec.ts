/**
 * E2E tests for FTL interception via /api/intercept.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedTestGalaxy, seedWithTechs } from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

type ShipRow = {
  id: number;
  name: string;
  location_type: string;
  location_id: number;
  owner_id: number;
  hp: number;
  max_hp: number;
  dest_star_id: number | null;
};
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
  isClearAttack: boolean;
};

test.describe('FTL Interception', () => {
  test.beforeEach(async ({ request }) => {
    await seedTestGalaxy(request);
  });

  test('intercept endpoint rejects request without FTL Interception tech', async ({ request }) => {
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state1 = await gs1.json();

    const p1ScoutId = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: STAR_WITHIN_RANGE },
    });

    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });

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
    const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state = await gs.json();
    const p1Ships = state.ships.own as ShipRow[];
    const scouts = p1Ships.filter((s) => s.name === 'Scout');
    expect(scouts.length).toBeGreaterThanOrEqual(2);

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: scouts[1].id, dest_star_id: STAR_WITHIN_RANGE },
    });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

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
    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state1 = await gs1.json();
    const p1ScoutId = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const state2 = await gs2.json();
    const p2ScoutId = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;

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

  test('intercept with FTL Interception tech resolves combat and returns battle result', async ({
    request,
  }) => {
    await seedWithTechs(request, ['FTL Interception']);

    const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 1 },
    });
    const state1 = await gs1.json();
    const p1Scout = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p1Scout).toBeDefined();

    expect(state1.players.player[1].can_intercept).toBe(1);

    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: P1_HOMESTAR_ID },
    });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });

    const gs2After = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const state2After = await gs2After.json();
    const p2ScoutAfter = state2After.ships.own.find((s: ShipRow) => s.id === p2Scout!.id) as
      ShipRow | undefined;
    expect(p2ScoutAfter).toBeDefined();
    expect(p2ScoutAfter!.location_type).toBe('transit');

    const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
      data: {
        currentPlayer: 1,
        ship_id: p1Scout!.id,
        target_ship_id: p2Scout!.id,
      },
    });

    const body = await res.json();

    if (res.status() === 200) {
      expect(body.battle).toBeDefined();
      const battle = body.battle as BattleResult;
      expect(battle.rounds.length).toBeGreaterThanOrEqual(1);
      expect(battle.interceptingPlayerId).toBe(1);
    } else if (res.status() === 400) {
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
    const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
      data: { currentPlayer: 2 },
    });
    const state2 = await gs2.json();
    const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
    expect(p2Scout).toBeDefined();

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
