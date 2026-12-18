import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { computeTechBonuses, computeTotalCreditGeneration } from '@mooo/shared';
import type { Player, PlayerMaxTechLevels, Tech } from '@mooo/shared';
import type { ConfigSnapshot } from './configSnapshot.js';

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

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
  const maxLevels: PlayerMaxTechLevels = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
  };
  for (const tech of techs) {
    if (opponentTechIds.includes(tech.id)) {
      maxLevels[tech.category] = Math.max(maxLevels[tech.category], tech.level);
    }
  }
  return maxLevels;
}
