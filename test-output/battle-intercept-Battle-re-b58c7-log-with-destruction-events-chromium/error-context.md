# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: battle-intercept.spec.ts >> Battle results in next_turn response >> battle result shows round-by-round log with destruction events
- Location: packages/e2e/tests/battle-intercept.spec.ts:83:3

# Error details

```
Error: expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 1
Received:    0
```

# Test source

```ts
  7   | import { P1_HOMESTAR_ID, P2_HOMESTAR_ID, P1_HOMEPLANET_ID, STAR_WITHIN_RANGE, FAR_STAR_ID } from './fixtures/galaxy.fixture.js';
  8   | 
  9   | type ShipRow = { id: number; name: string; location_type: string; location_id: number; owner_id: number; hp: number; max_hp: number; dest_star_id: number | null };
  10  | type BattleResult = {
  11  |   star_id: number | null;
  12  |   starName: string;
  13  |   attackerOwnerId: number;
  14  |   defenderOwnerId: number;
  15  |   rounds: {
  16  |     round: number;
  17  |     attackerDamageDealt: number;
  18  |     defenderDamageDealt: number;
  19  |     attackerShipsDestroyed: { shipId: number; shipName: string }[];
  20  |     defenderShipsDestroyed: { shipId: number; shipName: string }[];
  21  |   }[];
  22  |   attackerSurvivors: { shipId: number; shipName: string; hp: number; maxHp: number }[];
  23  |   defenderSurvivors: { shipId: number; shipName: string; hp: number; maxHp: number }[];
  24  |   attackerRetreated: boolean;
  25  |   defenderRetreated: boolean;
  26  |   winnerOwnerId: number | null;
  27  |   interceptingPlayerId: number | null;
  28  | };
  29  | 
  30  | test.describe('Battle results in next_turn response', () => {
  31  |   test.beforeEach(async ({ request }) => {
  32  |     await seedTestGalaxy(request);
  33  |   });
  34  | 
  35  |   test('next_turn returns battles array with combat details', async ({ request }) => {
  36  |     const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
  37  |     const state2 = await gs2.json();
  38  |     const p2Destroyer = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Destroyer');
  39  |     expect(p2Destroyer).toBeDefined();
  40  | 
  41  |     // Move P2 Destroyer to P1's star so it converges with P1's Destroyer (armed vs armed).
  42  |     // Distance = 0.082, FTL speed = 0.01/turn, so ~9 turns to arrive.
  43  |     await request.post(`${apiBaseUrl()}/api/move_ship`, {
  44  |       data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
  45  |     });
  46  | 
  47  |     // Advance enough turns for P2 Destroyer to arrive at star 1 where P1 Destroyer sits.
  48  |     let nextTurnBody;
  49  |     for (let i = 0; i < 12; i++) {
  50  |       await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  51  |       const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
  52  |       nextTurnBody = await nextTurnRes.json();
  53  | 
  54  |       // Check if combat occurred (battles array populated)
  55  |       if (nextTurnBody.battles && nextTurnBody.battles.length >= 1) {
  56  |         break;
  57  |       }
  58  |     }
  59  | 
  60  |     // Verify battles array is present and non-empty
  61  |     expect(nextTurnBody!.battles).toBeDefined();
  62  |     expect(Array.isArray(nextTurnBody!.battles)).toBe(true);
  63  |     expect(nextTurnBody!.battles.length).toBeGreaterThanOrEqual(1);
  64  | 
  65  |     const battle = nextTurnBody!.battles[0] as BattleResult;
  66  |     expect(battle.attackerOwnerId).toBeDefined();
  67  |     expect(battle.defenderOwnerId).toBeDefined();
  68  |     expect(battle.starName).toBeDefined();
  69  |     expect(battle.rounds.length).toBeGreaterThanOrEqual(1);
  70  |     expect(battle.attackerSurvivors.length + battle.defenderSurvivors.length).toBeGreaterThanOrEqual(0);
  71  | 
  72  |     // Each round must have damage dealt values
  73  |     for (const round of battle.rounds) {
  74  |       expect(round.round).toBeGreaterThan(0);
  75  |       expect(typeof round.attackerDamageDealt).toBe('number');
  76  |       expect(typeof round.defenderDamageDealt).toBe('number');
  77  |     }
  78  | 
  79  |     // Interception was not the trigger for this combat
  80  |     expect(battle.interceptingPlayerId).toBeNull();
  81  |    });
  82  | 
  83  |   test('battle result shows round-by-round log with destruction events', async ({ request }) => {
  84  |     const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
  85  |     const state2 = await gs2.json();
  86  |     const p2Destroyer = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Destroyer');
  87  |     expect(p2Destroyer).toBeDefined();
  88  | 
  89  |     // Move P2 Destroyer to P1's star so it converges with P1's Destroyer (armed vs armed).
  90  |     await request.post(`${apiBaseUrl()}/api/move_ship`, {
  91  |       data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
  92  |     });
  93  | 
  94  |     let battle: BattleResult | undefined;
  95  |     for (let i = 0; i < 12; i++) {
  96  |       await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  97  |       const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
  98  |       const body = await nextTurnRes.json();
  99  |       if (body.battles && body.battles.length >= 1) {
  100 |         battle = body.battles[0];
  101 |         break;
  102 |       }
  103 |     }
  104 |     expect(battle).toBeDefined();
  105 | 
  106 |     // Verify round log entries reference ships
> 107 |     expect(battle!.rounds.length).toBeGreaterThanOrEqual(1);
      |                                   ^ Error: expect(received).toBeGreaterThanOrEqual(expected)
  108 | 
  109 |     // Round-level ship destruction should be arrays with shape
  110 |     for (const round of battle!.rounds) {
  111 |       const atkDestroyed = round.attackerShipsDestroyed;
  112 |       const defDestroyed = round.defenderShipsDestroyed;
  113 |       expect(Array.isArray(atkDestroyed)).toBe(true);
  114 |       expect(Array.isArray(defDestroyed)).toBe(true);
  115 |     }
  116 |   });
  117 | 
  118 |   test('retreating ship appears in battle result with attackerRetreated/defenderRetreated flag', async ({ request }) => {
  119 |     // Use the resolveCombatDetailed shared function behavior: when a ship has
  120 |     // is_retreating=true it exits combat before the first round.
  121 |     // This is verified by the shared unit test (shipCombat.test.ts).
  122 |     // The E2E integration verifies that the battle result fields are populated.
  123 | 
  124 |     const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
  125 |     const state2 = await gs2.json();
  126 |     const p2Destroyer = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Destroyer');
  127 |     expect(p2Destroyer).toBeDefined();
  128 | 
  129 |     // Move P2 Destroyer to P1's star (armed vs armed → battle with retreat flags)
  130 |     await request.post(`${apiBaseUrl()}/api/move_ship`, {
  131 |       data: { currentPlayer: 2, ship_id: p2Destroyer!.id, dest_star_id: P1_HOMESTAR_ID },
  132 |     });
  133 | 
  134 |     let battle: BattleResult | undefined;
  135 |     for (let i = 0; i < 12; i++) {
  136 |       const nextTurnRes = await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  137 |       const body = await nextTurnRes.json();
  138 |       if (body.battles && body.battles.length >= 1) {
  139 |         battle = body.battles[0];
  140 |         break;
  141 |       }
  142 |     }
  143 | 
  144 |     expect(battle).toBeDefined();
  145 |     // Verify battle result has the retreat flags (they default to false when no ships retreat)
  146 |     expect(typeof battle!.attackerRetreated).toBe('boolean');
  147 |     expect(typeof battle!.defenderRetreated).toBe('boolean');
  148 |   });
  149 | });
  150 | 
  151 | test.describe('FTL Interception', () => {
  152 |   /**
  153 |    * FTL Interception tech is id 62. We need to grant it to the player via seed.
  154 |    * However, the intercept route checks for the tech by name 'FTL Interception'.
  155 |    * We also need prerequisite techs (Remote Redirect=19, Subpropulsion Comms=13).
  156 |    */
  157 |   test.beforeEach(async ({ request }) => {
  158 |     await seedTestGalaxy(request);
  159 |   });
  160 | 
  161 |   test('intercept endpoint rejects request without FTL Interception tech', async ({ request }) => {
  162 |     const gs1 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  163 |     const state1 = await gs1.json();
  164 | 
  165 |     const p1ScoutId = (state1.ships.own as ShipRow[]).find((s) => s.name === 'Scout')!.id;
  166 | 
  167 |     const gs2 = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } });
  168 |     const state2 = await gs2.json();
  169 |     const p2Scout = (state2.ships.own as ShipRow[]).find((s) => s.name === 'Scout');
  170 |     expect(p2Scout).toBeDefined();
  171 | 
  172 |     // Move P2 scout to a nearby star so it's in transit
  173 |     await request.post(`${apiBaseUrl()}/api/move_ship`, {
  174 |       data: { currentPlayer: 2, ship_id: p2Scout!.id, dest_star_id: STAR_WITHIN_RANGE },
  175 |     });
  176 | 
  177 |     // End turn to advance transit
  178 |     await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
  179 | 
  180 |     // Try intercept without the tech
  181 |     const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
  182 |       data: {
  183 |         currentPlayer: 1,
  184 |         ship_id: p1ScoutId,
  185 |         target_ship_id: p2Scout!.id,
  186 |       },
  187 |     });
  188 |     expect(res.status()).toBe(403);
  189 |   });
  190 | 
  191 |   test('intercept endpoint rejects own ships as target', async ({ request }) => {
  192 |     const gs = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } });
  193 |     const state = await gs.json();
  194 |     const p1Ships = state.ships.own as ShipRow[];
  195 |     const scouts = p1Ships.filter((s) => s.name === 'Scout');
  196 |     expect(scouts.length).toBeGreaterThanOrEqual(2);
  197 | 
  198 |     // Move one scout so it's in transit
  199 |     await request.post(`${apiBaseUrl()}/api/move_ship`, {
  200 |       data: { currentPlayer: 1, ship_id: scouts[1].id, dest_star_id: STAR_WITHIN_RANGE },
  201 |     });
  202 |     await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
  203 | 
  204 |     // Try to intercept own ship
  205 |     const res = await request.post(`${apiBaseUrl()}/api/intercept`, {
  206 |       data: {
  207 |         currentPlayer: 1,
```