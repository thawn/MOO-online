import { computeEmpireResearchBreakdown } from '@mooo/shared';
import type { GameViewContext } from './gameContext.js';
import type { Planet, Player, PlanetSpecialBonus, JointResearchFactorLookup } from '@mooo/shared';

export interface ResearchView {
  base: number;
  joint: number;
  total: number;
}

export function selectResearchBreakdown(
  planets: ReadonlyArray<Planet>,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses: Record<string, number>,
  jointResearchFactorsByPlanet?: JointResearchFactorLookup
): ResearchView {
  return computeEmpireResearchBreakdown(
    planets,
    player,
    planetSpecials,
    techBonuses,
    jointResearchFactorsByPlanet
  );
}

export function selectResearchView(ctx: GameViewContext): ResearchView {
  if (!ctx.player) return { base: 0, joint: 0, total: 0 };
  return selectResearchBreakdown(
    ctx.effectiveOwnedPlanets,
    ctx.player,
    ctx.config.planetSpecials,
    ctx.techBonuses,
    ctx.research.jointResearchFactorsByPlanet
  );
}
