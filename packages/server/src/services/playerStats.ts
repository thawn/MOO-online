import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import {
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeMaxTechLevels,
} from '@mooo/shared';
import type { Player, PlayerMaxTechLevels, Tech } from '@mooo/shared';
import type { ConfigSnapshot } from './configSnapshot.js';

export async function computeOpponentIncome(
  opponentId: number,
  opponent: Player,
  config?: Pick<ConfigSnapshot, 'planetSpecials' | 'allTechs'>
): Promise<number> {
  const [planets, planetSpecials, opponentTechIds, allTechs] = await Promise.all([
    PlanetsRepo.getByOwner(opponentId),
    config ? Promise.resolve(config.planetSpecials) : GameConfigRepo.getPlanetSpecialBonuses(),
    PlayerTechsRepo.getPlayerTechs(opponentId),
    config ? Promise.resolve(config.allTechs) : TechRepo.getAll(),
  ]);
  if (planets.length === 0) return 0;
  const opponentTechs = allTechs.filter((t) => opponentTechIds.includes(t.id));
  const techBonuses = computeTechBonuses(opponentTechs);
  return computeTotalCreditGeneration(planets, opponent, planetSpecials, techBonuses);
}

export async function computeOpponentMaxLevels(
  opponentId: number,
  allTechs?: Tech[]
): Promise<PlayerMaxTechLevels> {
  const [opponentTechIds, techs] = await Promise.all([
    PlayerTechsRepo.getPlayerTechs(opponentId),
    allTechs ? Promise.resolve(allTechs) : TechRepo.getAll(),
  ]);
  return computeMaxTechLevels(techs, opponentTechIds);
}
