import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  buildApp,
  seedMinimalGame,
  ShipsRepo,
  ShipDesignsRepo,
  StarsRepo,
  PlayersRepo,
} from './integrationFixtures.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { PendingTreatyOffersRepo } from '../db/repositories/PendingTreatyOffersRepo.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

function setupApp() {
  return buildApp();
}

async function seedTransitShip(
  ownerId: number,
  starId: number,
  destStarId: number,
  attackTargets: string
) {
  const designs = await ShipDesignsRepo.getForPlayer(ownerId);
  const ship = await ShipsRepo.insert({
    name: `Ship ${ownerId}`,
    owner_id: ownerId,
    design_id: designs[0].id,
    location_type: 'transit',
    location_id: starId,
    dest_star_id: destStarId,
    transit_progress: 0.1,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    fleet_id: null,
    origin_x: 0.1,
    origin_y: 0.1,
  });
  await ShipsRepo.setAttackTargets([ship.id], attackTargets);
  return ship;
}

describe('POST /api/resolve_treaty_offer', () => {
  let app: Awaited<ReturnType<typeof setupApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await setupApp();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('pauses next_turn on an AI offer and continues after declining', async () => {
    const { star1, star2 } = await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    const ship = await seedTransitShip(1, star1.id, star2.id, '2');
    await StarsRepo.updateColumn(star1.id, 'deployment_attack_targets', '2');

    const pausedRes = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(pausedRes.statusCode).toBe(200);
    const paused = pausedRes.json();
    expect(paused.turn).toBe(initialTurn);
    expect(paused.pendingTreatyOffers).toHaveLength(1);
    const offer = paused.pendingTreatyOffers[0];
    expect(offer).toMatchObject({
      proposerId: 2,
      treatyType: 'non_aggression',
      cancelsAttacks: true,
      attackOrdersToCancel: 2,
    });
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    expect((await ShipsRepo.getById(ship.id))?.attack_targets).toBe('2');

    const reload = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(reload.json().pendingTreatyOffers).toHaveLength(1);

    // A second next_turn while paused must not advance the game.
    const pausedAgain = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(pausedAgain.json().turn).toBe(initialTurn);
    expect(pausedAgain.json().pendingTreatyOffers).toHaveLength(1);

    const resolveRes = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId: offer.id, accept: false },
    });
    expect(resolveRes.statusCode).toBe(200);
    const resolved = resolveRes.json();
    expect(resolved.turn).toBe(initialTurn + 1);
    expect(resolved.pendingTreatyOffers).toEqual([]);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    // Declining leaves attacks untouched (the transit order survives the turn).
    expect((await ShipsRepo.getById(ship.id))?.attack_targets).toBe('2');
    // The declined offer is not re-proposed in the same turn.
    expect(resolved.pendingTreatyOffers).toHaveLength(0);
  });

  it('accepts an offer, cancels attacks, ramps standing over 5 turns, and locks the AI', async () => {
    const { star1, star2 } = await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    const shipMixed = await seedTransitShip(1, star1.id, star2.id, '2,3');
    const shipOnly = await seedTransitShip(1, star1.id, star2.id, '2');
    await StarsRepo.updateColumn(star1.id, 'deployment_attack_targets', '2');
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'non_aggression', initialTurn);

    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, accept: true },
    });
    expect(acceptRes.statusCode).toBe(200);
    const accepted = acceptRes.json();
    expect(accepted.turn).toBe(initialTurn + 1);
    expect(accepted.pendingTreatyOffers).toEqual([]);

    expect((await ShipsRepo.getById(shipMixed.id))?.attack_targets).toBe('3');
    expect((await ShipsRepo.getById(shipOnly.id))?.attack_targets).toBe('');
    expect(
      (await StarsRepo.getAll()).find((s) => s.id === star1.id)?.deployment_attack_targets
    ).toBe('');

    let treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty).toMatchObject({
      treatyType: 'non_aggression',
      goodwillTarget: 17,
      goodwillTurnsRemaining: 4,
    });
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(3.4);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(3.4);

    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().pendingTreatyOffers).toEqual([]);
    }

    treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty?.treatyType).toBe('non_aggression');
    expect(treaty?.goodwillTurnsRemaining).toBe(0);
    expect(treaty?.goodwillTarget).toBe(0);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(17);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(17);
  });

  it('prevents the AI from breaking a treaty during its goodwill lock', async () => {
    const { star1, star2 } = await seedMinimalGame();
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 0, 0);
    await TreatiesRepo.setGoodwill(1, 2, 17, 5);

    // P1's standing toward P2 is what the AI reads. Make it a steep drop that
    // would normally trigger a break, but the lock must suppress it.
    await DiplomaticStatesRepo.modifyStanding(1, 2, -50);
    await DiplomaticStatesRepo.modifyStanding(2, 1, -50);
    await currentPool.execute(
      'UPDATE player_diplomatic_states SET previous_standing_score = -40 WHERE player_id = 1 AND opponent_id = 2'
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().pendingTreatyOffers).toEqual([]);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'non_aggression',
      goodwillTurnsRemaining: 4,
    });

    // Player attack violates the treaty and clears the lock with the treaty.
    const attacker = await seedTransitShip(1, star1.id, star2.id, '2');
    await ShipsRepo.update({
      ...(await ShipsRepo.getById(attacker.id))!,
      location_type: 'star',
      location_id: star2.id,
      dest_star_id: null,
      transit_progress: 0,
    });
    const attackRes = await app.inject({
      method: 'POST',
      url: '/api/set_attack_targets',
      payload: { currentPlayer: 1, star_id: star2.id, opponent_ids: [2] },
    });
    expect(attackRes.statusCode).toBe(200);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
  });

  it('rejects resolving an offer twice or for another player', async () => {
    await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'non_aggression', initialTurn);

    const wrongPlayer = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 2, offerId, accept: true },
    });
    expect(wrongPlayer.statusCode).toBe(403);

    const first = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, accept: true },
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, accept: false },
    });
    expect(second.statusCode).toBe(404);
    expect(await PlayersRepo.getById(1)).not.toBeNull();
  });
});
