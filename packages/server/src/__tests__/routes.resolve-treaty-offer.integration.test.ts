import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getTestPool } from './testDb.js';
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
import { AiDiplomaticIntentsRepo } from '../db/repositories/AiDiplomaticIntentsRepo.js';
import { AiAttackCampaignsRepo } from '../db/repositories/AiAttackCampaignsRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { computeOpponentIncome } from '../services/playerStats.js';
import {
  applyTreatyAgreement,
  buildSweetenerBundle,
  computeSweetenerValue,
} from '../services/treatyNegotiation.js';
import { counterOfferAcceptanceProbability, creditsForStandingDelta } from '@mooo/shared';
import {
  counterPendingTreatyOffer,
  listPendingTreatyOffersForPlayer,
} from '../services/pendingTreatyOffers.js';

function setupApp() {
  return buildApp();
}

async function seedWarship(ownerId: number, starId: number) {
  const designs = await ShipDesignsRepo.getForPlayer(ownerId);
  const destroyer = designs.find((d) => d.name === 'Destroyer') ?? designs[0];
  return ShipsRepo.insert({
    name: `Warship ${ownerId}`,
    owner_id: ownerId,
    design_id: destroyer.id,
    location_type: 'star',
    location_id: starId,
    dest_star_id: null,
    transit_progress: 0,
    hp: 10,
    max_hp: 10,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });
}

async function seedPosture(
  playerId: number,
  opponentId: number,
  posture: 'neutral' | 'friendly' | 'hostile' | 'war' | 'seeking_peace'
) {
  await AiDiplomaticIntentsRepo.upsert({
    playerId,
    opponentId,
    posture,
    pendingPostureTurns: 0,
    postureChangedTurn: 0,
  });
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
    app = await setupApp();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('pauses next_turn on an AI offer and continues after declining', async () => {
    const { star1, star2 } = await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    await seedPosture(2, 1, 'friendly');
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
      payload: { currentPlayer: 1, offerId: offer.id, action: 'decline' },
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

  it('applies AI-to-AI war declarations in-turn without pausing', async () => {
    const { star1, star2 } = await seedMinimalGame();
    await PlayersRepo.setAiDifficulty(1, 'medium');
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, -45);
    await seedPosture(2, 1, 'hostile');
    await seedTransitShip(1, star1.id, star2.id, '2');
    await seedWarship(2, star2.id);
    await seedWarship(2, star2.id);
    await StarsRepo.updateColumn(star1.id, 'deployment_attack_targets', '2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.turn).toBe(initialTurn + 1);
    expect(body.pendingTreatyOffers).toEqual([]);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('war');
  });

  it('persists posture hysteresis and only proposes after a friendly posture settles', async () => {
    await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);

    const first = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().pendingTreatyOffers).toEqual([]);
    expect(first.json().turn).toBe(initialTurn + 1);
    let intent = (await AiDiplomaticIntentsRepo.getForPlayer(2)).get(1);
    expect(intent).toMatchObject({
      posture: 'neutral',
      pendingPosture: 'friendly',
      pendingPostureTurns: 1,
    });

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    intent = (await AiDiplomaticIntentsRepo.getForPlayer(2)).get(1);
    expect(intent).toMatchObject({
      posture: 'neutral',
      pendingPosture: 'friendly',
      pendingPostureTurns: 2,
    });

    const third = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    const thirdBody = third.json();
    intent = (await AiDiplomaticIntentsRepo.getForPlayer(2)).get(1);
    expect(intent?.posture).toBe('friendly');
    expect(thirdBody.pendingTreatyOffers).toHaveLength(1);
    expect(thirdBody.pendingTreatyOffers[0]).toMatchObject({
      proposerId: 2,
      treatyType: 'non_aggression',
    });
  });

  it('accepts an AI-to-AI non-war offer in-turn when AI logic accepts', async () => {
    const { star1, star2 } = await seedMinimalGame();
    await PlayersRepo.setAiDifficulty(1, 'medium');
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 30);
    await seedPosture(2, 1, 'friendly');
    await seedTransitShip(1, star1.id, star2.id, '2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.turn).toBe(initialTurn + 1);
    expect(body.pendingTreatyOffers).toEqual([]);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
  });

  it('does not propose an AI-to-AI non-war offer when acceptance is unlikely', async () => {
    const { star1, star2 } = await seedMinimalGame();
    await PlayersRepo.setAiDifficulty(1, 'medium');
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, -20);
    await seedPosture(2, 1, 'friendly');
    await seedTransitShip(1, star1.id, star2.id, '2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.turn).toBe(initialTurn + 1);
    expect(body.pendingTreatyOffers).toEqual([]);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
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
      payload: { currentPlayer: 1, offerId, action: 'accept' },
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
    // The fixed 5-turn ramp adds 3.4 per turn; passive decay applies independently on top.
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBe(16.67);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(16.67);
  });

  it('prevents the AI from breaking a treaty during its goodwill lock', async () => {
    const { star1, star2 } = await seedMinimalGame();
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 0, 0);
    await TreatiesRepo.setGoodwill(1, 2, 17, 5, 17, 17);

    // P1's standing toward P2 is what the AI reads. Make it a steep drop that
    // would normally trigger a break, but the lock must suppress it.
    await DiplomaticStatesRepo.modifyStanding(1, 2, -50);
    await DiplomaticStatesRepo.modifyStanding(2, 1, -50);
    await getTestPool().execute(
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
      payload: { currentPlayer: 2, offerId, action: 'accept' },
    });
    expect(wrongPlayer.statusCode).toBe(403);

    const first = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, action: 'accept' },
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, action: 'decline' },
    });
    expect(second.statusCode).toBe(404);
    expect(await PlayersRepo.getById(1)).not.toBeNull();
  });

  it('shows war declarations as informational and applies them on acknowledge', async () => {
    const { star1, star2 } = await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, -45);
    await seedPosture(2, 1, 'hostile');
    await seedTransitShip(1, star1.id, star2.id, '2');
    await seedWarship(2, star2.id);
    await seedWarship(2, star2.id);
    await StarsRepo.updateColumn(star1.id, 'deployment_attack_targets', '2');

    const pausedRes = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    const paused = pausedRes.json();
    expect(paused.turn).toBe(initialTurn);
    expect(paused.pendingTreatyOffers).toHaveLength(1);
    const offer = paused.pendingTreatyOffers[0];
    expect(offer).toMatchObject({
      proposerId: 2,
      treatyType: 'war',
      informational: true,
      canCounter: false,
      cancelsAttacks: false,
      counterTreatyOptions: [],
    });

    for (const action of ['accept', 'decline', 'counter'] as const) {
      const rejected = await app.inject({
        method: 'POST',
        url: '/api/resolve_treaty_offer',
        payload:
          action === 'counter'
            ? {
                currentPlayer: 1,
                offerId: offer.id,
                action,
                counter: {
                  treatyType: 'peace',
                  sweeteners: { credits: 0, techIds: [], planetIds: [] },
                },
              }
            : { currentPlayer: 1, offerId: offer.id, action },
      });
      expect(rejected.statusCode).toBe(400);
    }

    const ackRes = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId: offer.id, action: 'acknowledge' },
    });
    expect(ackRes.statusCode).toBe(200);
    const ack = ackRes.json();
    expect(ack.turn).toBe(initialTurn + 1);
    expect(ack.treatyOfferResolution?.outcome).toBe('acknowledged');
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('war');
  });

  it('activates a pending attack campaign when a war declaration is acknowledged', async () => {
    const { star1, star2 } = await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await ExploredStarsRepo.markExplored(2, [star1.id, star2.id]);
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'war', initialTurn);
    await AiAttackCampaignsRepo.upsert({
      playerId: 2,
      opponentId: 1,
      targetPlanets: [{ planetId: 1, starId: 1, origin: 'initial', addedTurn: initialTurn }],
      status: 'pending',
      capturedInitialTargets: 0,
      unwinnableTurns: 0,
      createdTurn: initialTurn,
      updatedTurn: initialTurn,
      abandonedTurn: 0,
      abandonReason: '',
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, action: 'acknowledge' },
    });
    expect(res.statusCode).toBe(200);
    const campaign = await AiAttackCampaignsRepo.get(2, 1);
    expect(campaign?.status).toBe('active');
    expect(campaign?.targetPlanets).toEqual([
      { planetId: 1, starId: 1, origin: 'initial', addedTurn: initialTurn },
    ]);
  });

  it('accepting a ceasefire cancels attacks and starts the goodwill lock', async () => {
    const { star1, star2 } = await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await TreatiesRepo.createOrReplace(1, 2, 'war', 0, 0);
    const ship = await seedTransitShip(1, star1.id, star2.id, '2,3');
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'ceasefire', initialTurn);

    const res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, action: 'accept' },
    });
    expect(res.statusCode).toBe(200);
    expect((await ShipsRepo.getById(ship.id))?.attack_targets).toBe('3');
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'ceasefire',
      goodwillTarget: -25,
      goodwillTurnsRemaining: 4,
    });
  });

  it('includes compensation on an AI peace offer after war and recovers standing to neutral', async () => {
    await seedMinimalGame();
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    const empty = { credits: 0, techIds: [], planetIds: [] };
    await applyTreatyAgreement(2, 1, 'war', empty);
    const bundle = await buildSweetenerBundle(2, 1, 'peace');
    const offerId = await PendingTreatyOffersRepo.create(
      2,
      1,
      'peace',
      initialTurn,
      bundle.sweeteners
    );

    const stateRes = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    const offer = stateRes.json().pendingTreatyOffers[0];
    expect(offer.sweeteners.credits).toBeGreaterThan(0);
    expect(offer.sweetenerValue).toBeGreaterThan(0);
    expect(offer.recipientStanding).toBe(-25);
    expect(offer.proposerStanding).toBe(-25);
    expect(offer.standingGap).toBe(25);

    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: { currentPlayer: 1, offerId, action: 'accept' },
    });
    expect(acceptRes.statusCode).toBe(200);
    expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toMatchObject({
      treatyType: 'peace',
      goodwillTarget: 0,
      goodwillTurnsRemaining: 4,
    });

    for (let i = 0; i < 4; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(res.statusCode).toBe(200);
    }
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBe(0.73);
  });

  it.each([
    [-0.001, true],
    [0.001, false],
  ])('uses the previewed counter chance for a roll offset of %s', async (offset, accepted) => {
    await seedMinimalGame();
    await getTestPool().execute(
      'UPDATE players SET treaty_threshold_factor = ? WHERE id = ?',
      [0.5, 2]
    );
    await PlayersRepo.updateColumnForOwner(1, 1, 'credits', 100000);
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const playerIncome = await computeOpponentIncome(1, (await PlayersRepo.getById(1))!);
    const aiIncome = await computeOpponentIncome(2, (await PlayersRepo.getById(2))!);
    const original = {
      credits: creditsForStandingDelta(10, playerIncome)!,
      techIds: [],
      planetIds: [],
    };
    const requested = original;
    const offered = { credits: creditsForStandingDelta(9, aiIncome)!, techIds: [], planetIds: [] };
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'non_aggression', 1, original);
    const [offer] = await listPendingTreatyOffersForPlayer(1);
    const chance = counterOfferAcceptanceProbability(
      offer.treatyType,
      'trade',
      offer.sweetenerValue,
      computeSweetenerValue(offer.proposerAssets, requested),
      computeSweetenerValue(offer.playerAssets, offered),
      offer.proposerThresholdFactor
    );
    expect(offer.proposerThresholdFactor).toBe(0.5);
    expect(chance).toBeGreaterThan(0.01);
    expect(chance).toBeLessThan(0.99);
    vi.spyOn(Math, 'random').mockReturnValue(chance + offset);
    const result = await counterPendingTreatyOffer(1, offerId, {
      treatyType: 'trade',
      sweeteners: requested,
      playerSweeteners: offered,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.accepted).toBe(accepted);
  });

  it('accepts a counter-offer with higher treaty and player compensation in return', async () => {
    await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const p1 = (await PlayersRepo.getById(1))!;
    const p1Income = await computeOpponentIncome(1, p1);
    const aiCompCredits = creditsForStandingDelta(7, p1Income)!;
    const allTechs = await TechRepo.getAll();
    const [aiTech, playerTech] = [...allTechs].sort((a, b) => b.cost - a.cost);
    await PlayerTechsRepo.addTech(2, aiTech.id);
    await PlayerTechsRepo.addTech(1, playerTech.id);
    await TreatiesRepo.createOrReplace(1, 2, 'war', 0, 0);
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'peace', initialTurn, {
      credits: aiCompCredits,
      techIds: [],
      planetIds: [],
    });
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: {
        currentPlayer: 1,
        offerId,
        action: 'counter',
        counter: {
          treatyType: 'non_aggression',
          sweeteners: { credits: 0, techIds: [aiTech.id], planetIds: [] },
          playerSweeteners: { credits: 0, techIds: [playerTech.id], planetIds: [] },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.treatyOfferResolution?.outcome).toBe('counter_accepted');
    expect(body.pendingTreatyOffers).toEqual([]);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    expect(await PlayerTechsRepo.getPlayerTechs(1)).toContain(aiTech.id);
    expect(await PlayerTechsRepo.getPlayerTechs(2)).toContain(playerTech.id);
  });

  it('rejects a counter-offer with insufficient player compensation and keeps the offer', async () => {
    await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const p1 = (await PlayersRepo.getById(1))!;
    const p1Income = await computeOpponentIncome(1, p1);
    const aiCompCredits = creditsForStandingDelta(7, p1Income)!;
    const allTechs = await TechRepo.getAll();
    const aiTech = [...allTechs].sort((a, b) => b.cost - a.cost)[0];
    await PlayerTechsRepo.addTech(2, aiTech.id);
    await TreatiesRepo.createOrReplace(1, 2, 'war', 0, 0);
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'peace', initialTurn, {
      credits: aiCompCredits,
      techIds: [],
      planetIds: [],
    });
    vi.spyOn(Math, 'random').mockReturnValue(0.999);

    const res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: {
        currentPlayer: 1,
        offerId,
        action: 'counter',
        counter: {
          treatyType: 'non_aggression',
          sweeteners: { credits: 0, techIds: [aiTech.id], planetIds: [] },
          playerSweeteners: { credits: 0, techIds: [], planetIds: [] },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.treatyOfferResolution?.outcome).toBe('counter_rejected');
    expect(body.treatyOfferResolution?.message).toContain('acceptance chance');
    expect(body.pendingTreatyOffers).toHaveLength(1);
    expect(body.pendingTreatyOffers[0].counterAttempted).toBe(true);
    expect(body.pendingTreatyOffers[0].canCounter).toBe(false);
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('war');
    expect(await PlayerTechsRepo.getPlayerTechs(1)).not.toContain(aiTech.id);
  });

  it('accepts a same-treaty counter-offer with reduced requested compensation', async () => {
    await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    const p1 = (await PlayersRepo.getById(1))!;
    const p1Income = await computeOpponentIncome(1, p1);
    const aiCompCredits = creditsForStandingDelta(7, p1Income)!;
    await TreatiesRepo.createOrReplace(1, 2, 'war', 0, 0);
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'peace', initialTurn, {
      credits: aiCompCredits,
      techIds: [],
      planetIds: [],
    });
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: {
        currentPlayer: 1,
        offerId,
        action: 'counter',
        counter: {
          treatyType: 'peace',
          sweeteners: { credits: 0, techIds: [], planetIds: [] },
          playerSweeteners: { credits: 0, techIds: [], planetIds: [] },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.treatyOfferResolution?.outcome).toBe('counter_accepted');
    expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('peace');
  });

  it('rejects untransferable player compensation assets', async () => {
    await seedMinimalGame();
    const initialTurn = (await PlayersRepo.getById(1))!.turn;
    await TreatiesRepo.createOrReplace(1, 2, 'war', 0, 0);
    const offerId = await PendingTreatyOffersRepo.create(2, 1, 'peace', initialTurn);

    const res = await app.inject({
      method: 'POST',
      url: '/api/resolve_treaty_offer',
      payload: {
        currentPlayer: 1,
        offerId,
        action: 'counter',
        counter: {
          treatyType: 'non_aggression',
          sweeteners: { credits: 0, techIds: [], planetIds: [] },
          playerSweeteners: { credits: 0, techIds: [999999], planetIds: [] },
        },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('not transferable');
  });

  it('attaches a standing-gap sweetener bundle to AI offers', async () => {
    const { star1, star2 } = await seedMinimalGame();
    await DiplomaticStatesRepo.ensureExists(2, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, -10);
    await seedPosture(2, 1, 'friendly');
    await PlayersRepo.updateColumnForOwner(2, 2, 'credits', 100000);
    await seedTransitShip(1, star1.id, star2.id, '2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    const body = res.json();
    expect(body.pendingTreatyOffers).toHaveLength(1);
    const offer = body.pendingTreatyOffers[0];
    expect(offer.treatyType).toBe('trade');
    expect(offer.sweeteners.credits).toBeGreaterThan(0);
    expect(offer.sweetenerValue).toBeGreaterThanOrEqual(offer.standingGap);
    expect(offer.proposerAssets.credits).toBeGreaterThan(0);

    const assets = await buildSweetenerBundle(2, 1, 'trade');
    expect(assets.deficit).toBe(offer.standingGap);
  });
});
