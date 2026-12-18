import type { TechCategory, Tech } from '@mooo/shared';
import { TECH_CATEGORIES, isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState, SetResearchAction } from './types.js';
import { getReachableStarIds, getOwnedStarIds, isExpansionPhase } from './scoring.js';
import { normalizeAllocation } from './allocation.js';

const CATEGORY_ORDER: readonly TechCategory[] = TECH_CATEGORIES;

interface ResearchContext {
  reachableStarIds: Set<number>;
  ownedStarIds: Set<number>;
  expansionPhase: boolean;
  hasHarshPlanets: boolean;
  needsExtendedRange: boolean;
  hasReachableColonizable: boolean;
}

function computeResearchContext(state: AiGameState): ResearchContext {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);
  const expansionPhase = isExpansionPhase(state);

  let hasHarshPlanets = false;
  let hasReachableColonizable = false;
  let needsExtendedRange = reachableStarIds.size < state.stars.length * 0.3;

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.owner_id !== null) continue;

    if (!reachableStarIds.has(planet.star_id)) {
      needsExtendedRange = true;
      continue;
    }

    if (ownedStarIds.has(planet.star_id)) continue;

    if (isEnvironmentColonizable(planet.environment, state.player)) {
      hasReachableColonizable = true;
    } else {
      hasHarshPlanets = true;
    }
  }

  return {
    reachableStarIds,
    ownedStarIds,
    expansionPhase,
    hasHarshPlanets,
    needsExtendedRange,
    hasReachableColonizable,
  };
}

/**
 * Score a category for researching the next level. Higher = more desirable.
 */
function scoreCategory(
  state: AiGameState,
  category: TechCategory,
  catTechs: Array<{ level: number; cost: number; techs: Tech[] }>,
  ctx: ResearchContext
): number {
  const maxLevel = state.research.maxLevels[category];
  const targetLevel = maxLevel + 1;

  const levelEntry = catTechs.find((e) => e.level === targetLevel);
  if (!levelEntry) return -Infinity;

  // Derive base ordering from generated TECH_CATEGORIES order.
  let score = Math.max(0, CATEGORY_ORDER.indexOf(category)) * 5;

  // Prefer lower cost levels
  score += Math.max(0, 100 - levelEntry.cost) * 0.2;

  // Prefer earlier levels (more foundational)
  score += (10 - targetLevel) * 2;

  // Check if any tech in the level boosts key stats
  for (const tech of levelEntry.techs) {
    if (tech.target_column === 'max_ship_range' && ctx.needsExtendedRange) {
      score += 60;
    }
    if (tech.target_column === 'ftl_speed' && ctx.needsExtendedRange) {
      score += 30;
    }
    if (
      category === 'planetology' &&
      tech.target_column === 'colonizable_env' &&
      ctx.hasHarshPlanets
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

function buildAllocation(state: AiGameState, ctx: ResearchContext): Record<string, number> {
  const allocation: Record<string, number> = {
    industry: 20,
    research: 20,
    defense: 20,
    planetology: 20,
    propulsion: 20,
  };

  if (!ctx.hasReachableColonizable) {
    allocation.propulsion = 35;
    allocation.industry = 15;
    allocation.research = 15;
    allocation.defense = 10;
    allocation.planetology = 10;
  }

  if (ctx.expansionPhase) {
    allocation.defense = 5;
  } else {
    allocation.defense = Math.max(allocation.defense, 30);
  }

  // Boost propulsion when range is needed
  if (ctx.needsExtendedRange) {
    allocation.propulsion = Math.max(allocation.propulsion, 35);
  }

  // Boost planetology when harsh planets are detected
  if (ctx.hasHarshPlanets) {
    allocation.planetology = Math.max(allocation.planetology, 30);
  }

  if (ctx.hasReachableColonizable && ctx.expansionPhase) {
    allocation.defense = 0;
    allocation.research = 20;
    allocation.planetology = 20;
    allocation.propulsion = 40;
    allocation.industry = 20;
    return allocation;
  }

  return normalizeAllocation(allocation);
}

function determineResearchFocus(state: AiGameState, ctx: ResearchContext): TechCategory {
  const threatLevel = state.detectedEnemyShips.length > 0;

  if (threatLevel) {
    return 'defense';
  }

  if (ctx.hasHarshPlanets) {
    return 'planetology';
  }

  return 'propulsion';
}

export function getResearchActions(state: AiGameState): SetResearchAction[] {
  const actions: SetResearchAction[] = [];
  const ctx = computeResearchContext(state);

  const allocation = buildAllocation(state, ctx);
  const focus = determineResearchFocus(state, ctx);

  actions.push({
    type: 'setResearch',
    techId: null,
    allocation,
    researchFocus: focus,
  });

  // Select best category to advance next
  let bestScore = -Infinity;
  let bestCat: TechCategory | null = null;

  for (const cat of CATEGORY_ORDER) {
    const catTechs = state.research.categoryTechs[cat] ?? [];
    const s = scoreCategory(state, cat, catTechs, ctx);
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
