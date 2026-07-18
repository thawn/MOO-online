import { DiplomaticStatesRepo } from '../../db/repositories/DiplomaticStatesRepo.js';
import { ShipDesignsRepo } from '../../db/repositories/ShipDesignsRepo.js';
import { TributesRepo } from '../../db/repositories/TributesRepo.js';
import { PlayersRepo } from '../../db/repositories/PlayersRepo.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import {
  combatStandingPenalty,
  computePlayerPpLost,
  jointAttackBonus,
  passiveDecay,
  computeVisibleShips,
  attackerLossStandingBonus,
} from '@mooo/shared';
import type {
  Player,
  Planet,
  Ship,
  BattleResult,
  GroundBattleResult,
  Star as StarType,
  TreatyType,
} from '@mooo/shared';
import type { SharedConfig } from './types.js';

/**
 * Update diplomatic states after the turn's combat:
 * - Passive decay for all player pairs
 * - Combat penalties for combat pairs (per-side, based on own losses)
 * - Reduced penalties during active war treaty
 * - Joint attack bonuses for third parties at war with defender
 * - Detection-based diplomatic contact for non-combat pairs
 */
export async function processDiplomacy(
  allBattles: (BattleResult | GroundBattleResult)[],
  players: Player[],
  allPlanets: Planet[],
  shipsAfterMovement: Ship[],
  sharedConfig: SharedConfig,
  currentPlayer: number
): Promise<void> {
  // Find all player pairs that had combat this turn
  const combatPairsByPlayer = new Map<number, Set<number>>();
  for (const battle of allBattles) {
    const atkId = battle.attackerOwnerId;
    const defId = battle.defenderOwnerId;
    if (atkId === 0 || defId === 0) continue;

    if (!combatPairsByPlayer.has(atkId)) combatPairsByPlayer.set(atkId, new Set());
    if (!combatPairsByPlayer.has(defId)) combatPairsByPlayer.set(defId, new Set());
    combatPairsByPlayer.get(atkId)!.add(defId);
    combatPairsByPlayer.get(defId)!.add(atkId);
  }

  // Get turn number early (needed for tribute standing tracking and treaty creation)
  const currentPlayerObj = players.find((p) => p.id === currentPlayer);
  const turnNumber = (currentPlayerObj?.turn ?? 1) + 1;

  // Process tribute agreements: transfer credits, apply standing, advance turns
  for (const player of players) {
    const tributes = await TributesRepo.getForPlayer(player.id);
    for (const [_oppId, tribute] of tributes) {
      // Only process from payer's side (skip if this player is the recipient)
      if (tribute.payerId !== player.id) continue;

      // Transfer credits from payer to recipient
      await PlayersRepo.updateColumnForOwner(
        tribute.payerId,
        tribute.payerId,
        'credits',
        (player.credits ?? 0) - tribute.amountPerTurn
      );
      const recipient = players.find((p) => p.id === tribute.recipientId);
      if (recipient) {
        await PlayersRepo.updateColumnForOwner(
          tribute.recipientId,
          tribute.recipientId,
          'credits',
          (recipient.credits ?? 0) + tribute.amountPerTurn
        );
      }

      // Apply per-turn standing delta (standingTurnShare from the record)
      const isLastTurn = tribute.turnsRemaining === 1;
      const remainder =
        tribute.totalStandingDelta -
        Math.round(tribute.totalStandingDelta * 0.3) -
        tribute.standingTurnShare * tribute.duration;
      const thisTurnDelta = isLastTurn
        ? tribute.standingTurnShare + remainder
        : tribute.standingTurnShare;

      if (thisTurnDelta !== 0) {
        await DiplomaticStatesRepo.modifyStanding(
          tribute.recipientId,
          tribute.payerId,
          thisTurnDelta
        );
        await TributesRepo.addAppliedStanding(tribute.payerId, tribute.recipientId, thisTurnDelta);
        await TreatiesRepo.setStandingImprovedTurn(
          tribute.payerId,
          tribute.recipientId,
          turnNumber
        );
      }

      // Decrement turns
      await TributesRepo.decrementTurns(tribute.payerId, tribute.recipientId);
    }
  }

  // Delete expired tribute agreements
  await TributesRepo.deleteExpired();

  // Passive decay for all players
  for (const player of players) {
    const diploEntries = await DiplomaticStatesRepo.getAllEntries(player.id);
    for (const [oppId, entry] of diploEntries) {
      const decayed = passiveDecay(entry.standing);
      if (decayed !== entry.standing) {
        await DiplomaticStatesRepo.modifyStanding(player.id, oppId, decayed - entry.standing);
      }
    }
  }

  // Combat penalties — per-side, based on own losses
  for (const battle of allBattles) {
    const atkId = battle.attackerOwnerId;
    const defId = battle.defenderOwnerId;
    if (atkId === 0 || defId === 0) continue;

    const atkPpLost = computePlayerPpLost(battle, atkId);
    const defPpLost = computePlayerPpLost(battle, defId);

    const atkPenalty = combatStandingPenalty(atkPpLost);
    const defPenalty = combatStandingPenalty(defPpLost) + battlePlanetLossExtra(battle, defId);

    // Check if there's a war treaty — if so, halve the standing penalty
    const treaty = await TreatiesRepo.getPlayerTreaty(atkId, defId);
    const warPenaltyMultiplier = treaty?.treatyType === 'war' ? 0.5 : 1;

    if (atkPenalty > 0) {
      await DiplomaticStatesRepo.modifyStanding(
        atkId,
        defId,
        -Math.round(atkPenalty * warPenaltyMultiplier)
      );
    }
    if (defPenalty > 0) {
      await DiplomaticStatesRepo.modifyStanding(
        defId,
        atkId,
        -Math.round(defPenalty * warPenaltyMultiplier)
      );
    }

    // Attacker loss bonus: when attacker loses a clear-attack battle,
    // the defender's standing toward the attacker increases.
    const isGround = 'battleType' in battle && battle.battleType === 'ground';
    const isClearAttack =
      isGround ||
      ('isClearAttack' in battle && battle.isClearAttack) ||
      ('interceptingPlayerId' in battle && battle.interceptingPlayerId != null);
    const attackerLost = isGround
      ? !battle.attackerWon
      : ((battle as BattleResult).winnerOwnerId ?? atkId) !== atkId;
    if (isClearAttack && attackerLost) {
      const bonus = attackerLossStandingBonus(atkPpLost);
      if (bonus > 0) {
        await DiplomaticStatesRepo.modifyStanding(
          defId,
          atkId,
          Math.round(bonus * warPenaltyMultiplier)
        );
      }
    }

    // Joint attack bonus
    for (const thirdParty of players) {
      if (thirdParty.id === atkId || thirdParty.id === defId) continue;
      // Check both directions for war (treaties are symmetric)
      const [thirdToDef, defToThird] = await Promise.all([
        DiplomaticStatesRepo.getStanding(thirdParty.id, defId),
        DiplomaticStatesRepo.getStanding(defId, thirdParty.id),
      ]);
      if (thirdToDef < -30 || defToThird < -30) {
        await DiplomaticStatesRepo.modifyStanding(atkId, thirdParty.id, jointAttackBonus());
      }
    }
  }

  // Detection-based diplomatic contact
  const allShipDesigns = await ShipDesignsRepo.getAll();
  const designsById = new Map(allShipDesigns.map((d) => [d.id, d]));
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const shipsWithDesign = shipsAfterMovement.map((ship) => ({
    ...ship,
    design: designsById.get(ship.design_id),
    star_id:
      ship.location_type === 'planet'
        ? (planetsById.get(ship.location_id)?.star_id ?? null)
        : ship.location_type === 'star'
          ? ship.location_id
          : null,
  }));

  for (const player of players) {
    const ownedPlanets = allPlanets.filter((p) => p.owner_id === player.id);
    const vis = computeVisibleShips(
      player.id,
      shipsWithDesign,
      ownedPlanets,
      allPlanets,
      sharedConfig.stars,
      player.detection_range,
      player.ship_detection_range
    );
    const detectedOpponentIds = new Set<number>();
    for (const ship of vis.detected) {
      if (ship.owner_id !== player.id) detectedOpponentIds.add(ship.owner_id);
    }
    for (const ship of vis.spotted) {
      if (ship.owner_id !== player.id) detectedOpponentIds.add(ship.owner_id);
    }

    const combatPairs = combatPairsByPlayer.get(player.id);
    for (const opponentId of detectedOpponentIds) {
      if (combatPairs?.has(opponentId)) continue;
      await DiplomaticStatesRepo.ensureExists(player.id, opponentId);
    }
  }
}

/**
 * Extra standing penalty when the defender loses a planet in a ground battle.
 * Scales with planet population: 5 standing per population point.
 */
function battlePlanetLossExtra(
  battle: BattleResult | GroundBattleResult,
  playerId: number
): number {
  if (!('battleType' in battle && battle.battleType === 'ground')) return 0;
  if (battle.attackerOwnerId === playerId) return 0;
  if (!battle.attackerWon) return 0;
  return 5 * (battle.planetPopulation ?? 0);
}
