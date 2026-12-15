import type { TechCategory } from '@mooo/shared';
import { TECH_CATEGORIES, isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState, SetResearchAction } from './types.js';
import { getReachableStarIds, getOwnedStarIds, isExpansionPhase } from './scoring.js';
import { hasReachableColonizablePlanets, getExploredStarIds } from './helpers.js';

const CATEGORY_PRIORITY: Record<TechCategory, number> = {
  propulsion: 3,
  industry: 2,
  research: 2,
  defense: 1,
  planetology: 0,
};

function hasHarshEnvironmentPlanets(state: AiGameState): boolean {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (
      planet.owner_id === null &&
      reachableStarIds.has(planet.star_id) &&
      !ownedStarIds.has(planet.star_id)
    ) {
      if (!isEnvironmentColonizable(planet.environment, state.player)) {
        return true;
      }
    }
  }
  return false;
}

function needsExtendedRange(state: AiGameState): boolean {
  const reachableStarIds = getReachableStarIds(state);
  const _exploredStarIds = getExploredStarIds(state);

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.owner_id === null && !reachableStarIds.has(planet.star_id)) {
      return true;
    }
  }
  if (reachableStarIds.size < state.stars.length * 0.3) {
    return true;
  }
  return false;
}

/**
 * Score a category for researching the next level. Higher = more desirable.
 */
function scoreCategory(
  state: AiGameState,
  category: TechCategory,
  catTechs: Array<{ level: number; cost: number; techs: import('@mooo/shared').Tech[] }>
): number {
  const maxLevel = state.research.maxLevels[category];
  const targetLevel = maxLevel + 1;

  const levelEntry = catTechs.find((e) => e.level === targetLevel);
  if (!levelEntry) return -Infinity;

  let score = CATEGORY_PRIORITY[category] * 10;

  // Prefer lower cost levels
  score += Math.max(0, 100 - levelEntry.cost) * 0.2;

  // Prefer earlier levels (more foundational)
  score += (10 - targetLevel) * 2;

  // Check if any tech in the level boosts key stats
  for (const tech of levelEntry.techs) {
    if (tech.target_column === 'max_ship_range' && needsExtendedRange(state)) {
      score += 60;
    }
    if (tech.target_column === 'ftl_speed' && needsExtendedRange(state)) {
      score += 30;
    }
    if (
      category === 'planetology' &&
      tech.target_column === 'colonizable_env' &&
      hasHarshEnvironmentPlanets(state)
    ) {
      score += 50;
    }
  }

  // Propulsion bonus during expansion
  if (category === 'propulsion') {
    score += 15;
  }

  return score;
}

function buildAllocation(state: AiGameState): Record<string, number> {
  const allocation: Record<string, number> = {
    industry: 20,
    research: 20,
    defense: 20,
    planetology: 20,
    propulsion: 20,
  };

  if (!hasReachableColonizablePlanets(state)) {
    allocation.propulsion = 35;
    allocation.industry = 15;
    allocation.research = 15;
    allocation.defense = 10;
    allocation.planetology = 10;
  }

  if (isExpansionPhase(state)) {
    allocation.defense = 5;
  } else {
    allocation.defense = Math.max(allocation.defense, 30);
  }

  // Boost propulsion when range is needed
  if (needsExtendedRange(state)) {
    allocation.propulsion = Math.max(allocation.propulsion, 35);
  }

  // Boost planetology when harsh planets are detected
  if (hasHarshEnvironmentPlanets(state)) {
    allocation.planetology = Math.max(allocation.planetology, 30);
  }

  if (hasReachableColonizablePlanets(state) && isExpansionPhase(state)) {
    allocation.defense = 0;
    allocation.research = 20;
    allocation.planetology = 20;
    allocation.propulsion = 40;
    allocation.industry = 20;
    return allocation;
  }

  // Normalize
  const sum = Object.values(allocation).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 100) > 0.01) {
    for (const cat of Object.keys(allocation)) {
      allocation[cat] = (allocation[cat] / sum) * 100;
    }
  }

  return allocation;
}

function determineResearchFocus(state: AiGameState): TechCategory {
  const ownedStarCount = getOwnedStarIds(state).size;
  const _noDefense = isExpansionPhase(state) || ownedStarCount < 3;

  const threatLevel = state.detectedEnemyShips.length > 0;

  if (threatLevel) {
    return 'defense';
  }

  if (hasHarshEnvironmentPlanets(state)) {
    return 'planetology';
  }

  return 'propulsion';
}

export function getResearchActions(state: AiGameState): SetResearchAction[] {
  const actions: SetResearchAction[] = [];

  const allocation = buildAllocation(state);
  const focus = determineResearchFocus(state);

  actions.push({
    type: 'setResearch',
    techId: null,
    allocation,
    researchFocus: focus,
  });

  // Select best category to advance next
  const cats = TECH_CATEGORIES as TechCategory[];
  let bestScore = -Infinity;
  let bestCat: TechCategory | null = null;

  for (const cat of cats) {
    const catTechs = state.research.categoryTechs[cat] ?? [];
    const s = scoreCategory(state, cat, catTechs);
    if (s > bestScore) {
      bestScore = s;
      bestCat = cat;
    }
  }

  if (bestCat) {
    const maxLevel = state.research.maxLevels[bestCat];
    const targetLevel = maxLevel + 1;
    const currentLevel = state.research.currentLevels[bestCat] ?? 0;

    // Skip if already researching this level
    if (currentLevel === targetLevel) return actions;

    actions.push({
      type: 'setResearch',
      category: bestCat,
      techId: targetLevel,
    });
  }

  return actions;
}
