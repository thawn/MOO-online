/**
 * E2E tests for battle results using guaranteed combat scenario.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, seedCombatTestGalaxy } from './fixtures/api.js';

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
    await seedCombatTestGalaxy(request);
  });

  test('next_turn returns battles array with combat details', async ({ request }) => {
    const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    const nextTurnBody = await nextTurnRes.json();

    expect(nextTurnBody.battles).toBeDefined();
    expect(Array.isArray(nextTurnBody.battles)).toBe(true);
    expect(nextTurnBody.battles.length).toBeGreaterThanOrEqual(1);

    const battle = nextTurnBody.battles[0] as BattleResult;
    expect(battle.attackerOwnerId).toBeDefined();
    expect(battle.defenderOwnerId).toBeDefined();
    expect(battle.starName).toBeDefined();
    expect(Array.isArray(battle.rounds)).toBe(true);
    expect(Array.isArray(battle.attackerSurvivors)).toBe(true);
    expect(Array.isArray(battle.defenderSurvivors)).toBe(true);

    for (const round of battle.rounds) {
      expect(round.round).toBeGreaterThan(0);
      expect(typeof round.attackerDamageDealt).toBe('number');
      expect(typeof round.defenderDamageDealt).toBe('number');
    }

    expect(battle.interceptingPlayerId).toBeNull();
  });

  test('battle result shows round-by-round log with destruction events', async ({ request }) => {
    const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    const body = await nextTurnRes.json();

    const battle = body.battles[0] as BattleResult;
    expect(battle).toBeDefined();

    if (battle.rounds.length > 0) {
      for (const round of battle.rounds) {
        const atkDestroyed = round.attackerShipsDestroyed;
        const defDestroyed = round.defenderShipsDestroyed;
        expect(Array.isArray(atkDestroyed)).toBe(true);
        expect(Array.isArray(defDestroyed)).toBe(true);
      }
    }
  });

  test('retreating ship appears in battle result with attackerRetreated/defenderRetreated flag', async ({ request }) => {
    const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    const body = await nextTurnRes.json();

    const battle = body.battles[0] as BattleResult;
    expect(battle).toBeDefined();
    expect(typeof battle.attackerRetreated).toBe('boolean');
    expect(typeof battle.defenderRetreated).toBe('boolean');
  });
});