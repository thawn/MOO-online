import type { TechCategory } from '@mooo/shared';
import { TECH_CATEGORIES, isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState, SetResearchAction } from './types.js';
import { getReachableStarIds, getOwnedStarIds, isExpansionPhase } from './scoring.js';

const CATEGORY_PRIORITY: Record<TechCategory, number> = {
  propulsion: 3,
  industry: 2,
  research: 2,
  defense: 1,
  planetology: 0,
};

/**
 * Check if there are colonizable planets at reachable stars that are not yet owned.
 */
function hasReachableColonizablePlanets(state: AiGameState): boolean {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.owner_id === null &&
        reachableStarIds.has(planet.star_id) &&
        !ownedStarIds.has(planet.star_id)) {
      if (isEnvironmentColonizable(planet.environment, state.player)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Check if there are uncolonizable planets at reachable stars (harsh environments detected).
 */
function hasHarshEnvironmentPlanets(state: AiGameState): boolean {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.owner_id === null &&
        reachableStarIds.has(planet.star_id) &&
        !ownedStarIds.has(planet.star_id)) {
      if (!isEnvironmentColonizable(planet.environment, state.player)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Check if the player needs extended fuel range to reach more planets.
 */
function needsExtendedRange(state: AiGameState): boolean {
  // If there are explored but unreachable stars with planets, we need more range
  const reachableStarIds = getReachableStarIds(state);
  const exploredStarIds = new Set<number>();
  for (const [, p] of Object.entries(state.planets)) exploredStarIds.add(p.star_id);
  for (const [, p] of Object.entries(state.exploredPlanets)) exploredStarIds.add(p.star_id);

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.owner_id === null && !reachableStarIds.has(planet.star_id)) {
      return true;
    }
  }
  // Also check if there are any stars we can't reach at all (all stars - reachable)
  if (reachableStarIds.size < state.stars.length * 0.3) {
    return true;
  }
  return false;
}

/**
 * Score a tech for the AI. Higher = more desirable.
 */
function scoreTech(
  state: AiGameState,
  techId: number,
  tech: {
    name: string;
    category: TechCategory;
    level: number;
    cost: number;
    prerequisiteIds: number[];
    target_column?: string;
  },
): number {
  if (state.research.researchedTechIds.includes(techId)) {
    return -Infinity;
  }

  const catPriority = CATEGORY_PRIORITY[tech.category] ?? 0;
  let score = catPriority * 10;

  // Lower level techs are more foundational
  score += (5 - tech.level) * 2;

  // Lower cost = easier to complete
  score += Math.max(0, 50 - tech.cost) * 0.1;

  // Prefer tech whose prerequisites are all researched
  const prereqsMet = tech.prerequisiteIds.every(
    (pid) => state.research.researchedTechIds.includes(pid),
  );
  if (!prereqsMet) {
    score -= 50;
  }

  // Massive bonus for fuel range techs when we need extended range
  if (tech.target_column === 'max_ship_range' && needsExtendedRange(state)) {
    score += 60;
  }

  // Bonus for propulsion techs to enable expansion
  if (tech.category === 'propulsion' && prereqsMet) {
    score += 15;
  }

  // Heavy bonus for colony env techs when harsh planets are detected
  if (tech.category === 'planetology' &&
      tech.target_column === 'colonizable_env' &&
      hasHarshEnvironmentPlanets(state)) {
    score += 50;
  }

  return score;
}

/**
 * Select the best available tech for a given category.
 */
function selectBestTechForCategory(
  state: AiGameState,
  category: TechCategory,
): number | null {
  const visibleTechs = state.research.visibleTechs;
  const catTechs = visibleTechs.filter((t) => t.category === category);

  if (catTechs.length === 0) return null;

  let bestScore = -Infinity;
  let bestId: number | null = null;

  for (const tech of catTechs) {
    const s = scoreTech(state, tech.id, tech);
    if (s > bestScore) {
      bestScore = s;
      bestId = tech.id;
    }
  }

  return bestId;
}

/**
 * Build research allocation that prioritizes expansion-critical categories.
 */
function buildAllocation(state: AiGameState): Record<string, number> {
  const catTechCounts: Record<TechCategory, number> = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
  };

  // Count available (non-researched, visible, prerequisites met) techs per category
  for (const tech of state.research.visibleTechs) {
    if (state.research.researchedTechIds.includes(tech.id)) continue;
    const prereqsMet = tech.prerequisiteIds.every(
      (pid) => state.research.researchedTechIds.includes(pid),
    );
    if (prereqsMet) {
      catTechCounts[tech.category]++;
    }
  }

  // Start with base allocation
  const allocation: Record<string, number> = {
    industry: 20,
    research: 20,
    defense: 20,
    planetology: 20,
    propulsion: 20,
  };

  // Boost categories with work to do
  const totalAvailable = Object.values(catTechCounts).reduce((a, b) => a + b, 0);
  if (totalAvailable > 0) {
    for (const cat of TECH_CATEGORIES as TechCategory[]) {
      if (catTechCounts[cat] > 0) {
        const boost = (catTechCounts[cat] / totalAvailable) * 40;
        let prio = CATEGORY_PRIORITY[cat];

        // Boost propulsion when range is needed
        if (cat === 'propulsion' && needsExtendedRange(state)) {
          prio += 4;
        }

        // Boost planetology when harsh planets are detected
        if (cat === 'planetology' && hasHarshEnvironmentPlanets(state)) {
          prio += 3;
        }

        allocation[cat] = 10 + boost + prio * 3;
      } else {
        allocation[cat] = 5;
      }
    }
  }

  // If no targets in range, heavily prioritize propulsion for fuel range
  if (!hasReachableColonizablePlanets(state)) {
    allocation.propulsion = 35;
    allocation.industry = 15;
    allocation.research = 15;
    allocation.defense = 10;
    allocation.planetology = 10;
  }

  // During expansion phase or with < 3 stars, cap defense to minimum
  const ownedStarCount = getOwnedStarIds(state).size;
  if (isExpansionPhase(state) || ownedStarCount < 3) {
    allocation.defense = 5;
  }

  // Normalize sum to 100
  const sum = Object.values(allocation).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 100) > 0.01) {
    for (const cat of Object.keys(allocation)) {
      allocation[cat] = (allocation[cat] / sum) * 100;
    }
  }

  // When reachable colonizable planets exist, stop research — redistribute to industry
  // so planet GDP goes into ship production, not research output
  if (hasReachableColonizablePlanets(state)) {
    allocation.defense = 0;
    allocation.planetology = 0;
    allocation.propulsion = 0;
    allocation.research = 0;
    allocation.industry = 100;
    return allocation;
  }

  return allocation;
}

/**
 * Determine research focus category — the one we want to prioritize.
 */
function determineResearchFocus(state: AiGameState): TechCategory {
  const ownedStarCount = getOwnedStarIds(state).size;
  const noDefense = isExpansionPhase(state) || ownedStarCount < 3;

  // When reachable colonizable planets exist, nothing matters but colonization
  if (hasReachableColonizablePlanets(state)) {
    return 'propulsion';
  }

  const threatLevel = state.detectedEnemyShips.length > 0;

  // If threats detected and not in expansion phase, focus on defense
  if (!noDefense && threatLevel) {
    return 'defense';
  }

  // If harsh environment planets detected, focus on planetology
  if (hasHarshEnvironmentPlanets(state)) {
    return 'planetology';
  }

  // If no colonizable targets in range, focus on propulsion for fuel range
  if (!hasReachableColonizablePlanets(state)) {
    return 'propulsion';
  }

  // Check if propulsion has available techs (expansion priority)
  for (const tech of state.research.visibleTechs) {
    if (tech.category === 'propulsion' &&
        !state.research.researchedTechIds.includes(tech.id) &&
        tech.prerequisiteIds.every((pid) => state.research.researchedTechIds.includes(pid))) {
      return 'propulsion';
    }
  }

  // Default to propulsion for expansion
  return 'propulsion';
}

/**
 * Generate research actions for the AI.
 */
export function getResearchActions(state: AiGameState): SetResearchAction[] {
  const actions: SetResearchAction[] = [];

  // When reachable colonizable planets exist, stop research entirely —
  // all GDP and production should go into building and deploying colony ships.
  const reachableTargetsExist = hasReachableColonizablePlanets(state);

  const allocation = buildAllocation(state);
  const focus = determineResearchFocus(state);

  actions.push({
    type: 'setResearch',
    techId: null,
    allocation,
    researchFocus: focus,
  });

  if (reachableTargetsExist) return actions;

  // Select best tech for each category
  const cats = TECH_CATEGORIES as TechCategory[];
  for (const cat of cats) {
    const bestTechId = selectBestTechForCategory(state, cat);

    // Skip if already researching this tech
    const currentTechIds = state.research.currentTechs[cat]?.id ?? null;
    if (bestTechId === currentTechIds) continue;

    // Skip if no tech available
    if (bestTechId === null) continue;

    actions.push({
      type: 'setResearch',
      category: cat,
      techId: bestTechId,
    });
  }

  return actions;
}
