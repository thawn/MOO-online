import { DiplomaticStatesRepo } from '../../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../../db/repositories/TreatiesRepo.js';
import {
  attackerLossStandingBonus,
  combatStandingPenalty,
  computePlayerPpLost,
  jointAttackBonus,
  passiveDecay,
  standingDeltaFromCredits,
} from '@mooo/shared';
import type {
  BattleResult,
  GroundBattleResult,
  Player,
  TradeIncome,
  TreatyType,
} from '@mooo/shared';
import { treatyKey } from '../../treaties.js';

export async function applyTradeStanding(
  tradeIncome: TradeIncome,
  creditIncomeByPlayer: Map<number, number>,
  turnNumber: number
): Promise<void> {
  for (const [recipientId, partnerIncomes] of tradeIncome.byPartner) {
    for (const [partnerId, amount] of partnerIncomes) {
      const delta = standingDeltaFromCredits(amount, creditIncomeByPlayer.get(recipientId) ?? 0);
      if (delta <= 0) continue;
      await DiplomaticStatesRepo.modifyStanding(recipientId, partnerId, delta);
      await TreatiesRepo.setStandingImprovedTurn(partnerId, recipientId, turnNumber);
    }
  }
}

export async function applyPassiveDecay(
  players: Player[],
  entriesByPlayer: Map<number, Awaited<ReturnType<typeof DiplomaticStatesRepo.getAllEntries>>>
): Promise<void> {
  for (const player of players) {
    const diploEntries = entriesByPlayer.get(player.id) ?? new Map();
    for (const [oppId, entry] of diploEntries) {
      const decayed = passiveDecay(entry.standing);
      if (decayed !== entry.standing) {
        await DiplomaticStatesRepo.modifyStanding(player.id, oppId, decayed - entry.standing);
      }
    }
  }
}

function battlePlanetLossExtra(
  battle: BattleResult | GroundBattleResult,
  playerId: number
): number {
  if (!('battleType' in battle && battle.battleType === 'ground')) return 0;
  if (battle.attackerOwnerId === playerId) return 0;
  if (!battle.attackerWon) return 0;
  return 5 * (battle.planetPopulation ?? 0);
}

export async function applyCombatPenalties(
  allBattles: (BattleResult | GroundBattleResult)[],
  players: Player[],
  treatyMap: Map<string, TreatyType>
): Promise<void> {
  for (const battle of allBattles) {
    const atkId = battle.attackerOwnerId;
    const defId = battle.defenderOwnerId;
    if (atkId === 0 || defId === 0) continue;

    const atkPpLost = computePlayerPpLost(battle, atkId);
    const defPpLost = computePlayerPpLost(battle, defId);
    const atkPenalty = combatStandingPenalty(atkPpLost);
    const defPenalty = combatStandingPenalty(defPpLost) + battlePlanetLossExtra(battle, defId);
    const warPenaltyMultiplier = treatyMap.get(treatyKey(atkId, defId)) === 'war' ? 0.5 : 1;

    if (atkPenalty > 0) {
      await DiplomaticStatesRepo.modifyStanding(atkId, defId, -(atkPenalty * warPenaltyMultiplier));
    }
    if (defPenalty > 0) {
      await DiplomaticStatesRepo.modifyStanding(defId, atkId, -(defPenalty * warPenaltyMultiplier));
    }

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
        await DiplomaticStatesRepo.modifyStanding(defId, atkId, bonus * warPenaltyMultiplier);
      }
    }

    for (const thirdParty of players) {
      if (thirdParty.id === atkId || thirdParty.id === defId) continue;
      const [thirdToDef, defToThird] = await Promise.all([
        DiplomaticStatesRepo.getStanding(thirdParty.id, defId),
        DiplomaticStatesRepo.getStanding(defId, thirdParty.id),
      ]);
      if (thirdToDef < -30 || defToThird < -30) {
        await DiplomaticStatesRepo.modifyStanding(atkId, thirdParty.id, jointAttackBonus());
      }
    }
  }
}
