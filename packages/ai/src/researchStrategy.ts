import type { TechCategory, Tech } from '@mooo/shared';
import { TECH_CATEGORIES, isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState, SetResearchAction } from './types.js';
import {
  getReachableStarIds,
  getOwnedStarIds,
  getKnownOpponentIds,
  isExpansionPhase,
} from './scoring.js';
import { normalizeAllocation } from './allocation.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import { hasRequiredRangeTech } from './expansion.js';

const CATEGORY_ORDER: readonly TechCategory[] = TECH_CATEGORIES;

interface ResearchContext {
  reachableStarIds: Set<number>;
  ownedStarIds: Set<number>;
  expansionPhase: boolean;
  hasHarshPlanets: boolean;
  needsExtendedRange: boolean;
  hasReachableColonizable: boolean;
  hasEncounteredOpponent: boolean;
}

function computeResearchContext(state: AiGameState, config: AiConfig): ResearchContext {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);
  const expansionPhase = isExpansionPhase(state);

  let hasHarshPlanets = false;
  let hasReachableColonizable = false;
  let needsExtendedRange =
    !hasRequiredRangeTech(state, config) ||
    reachableStarIds.size < state.stars.length * config.research.rangeStarFraction;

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
    hasEncounteredOpponent:
      (state.diplomaticStates?.length ?? 0) > 0 || getKnownOpponentIds(state).size > 0,
  };
}

/**
 * Score a category for researching the next level. Higher = more desirable.
 */
function scoreCategory(
  state: AiGameState,
  category: TechCategory,
  catTechs: Array<{ level: number; cost: number; techs: Tech[] }>,
  ctx: ResearchContext,
  config: AiConfig
): number {
  const maxLevel = state.research.maxLevels[category] ?? 0;
  const targetLevel = maxLevel + 1;

  const levelEntry = catTechs.find((e) => e.level === targetLevel);
  if (!levelEntry) return -Infinity;

  // Additive per-category priority
  let score = config.research.categoryPriority[category] ?? 0;

  // Prefer lower cost levels
  score += Math.max(0, 100 - levelEntry.cost) * config.research.costWeight;

  // Prefer earlier levels (more foundational)
  score += (10 - targetLevel) * config.research.levelRecencyWeight;

  // Check if any tech in the level boosts key stats
  for (const tech of levelEntry.techs) {
    if (tech.target_column === 'max_ship_range' && ctx.needsExtendedRange) {
      score += config.research.rangeTechBonus;
    }
    if (tech.target_column === 'ftl_speed' && ctx.needsExtendedRange) {
      score += config.research.ftlTechBonus;
    }
    if (
      category === 'planetology' &&
      tech.target_column === 'colonizable_env' &&
      ctx.hasHarshPlanets
    ) {
      score += config.research.habitableTechBonus;
    }
  }

  // Propulsion bonus during expansion
  if (category === 'propulsion') {
    score += config.research.propulsionBonus;
  }

  if (category === 'sociology') {
    if (
      targetLevel === 1 &&
      (state.player.diplomacy_enabled ?? 0) <= 0 &&
      !ctx.hasEncounteredOpponent
    ) {
      return -Infinity;
    }
    if (targetLevel === 6 && (state.player.governors_enabled ?? 0) <= 0) {
      score += config.research.sociologyGovernorBonus;
    }
  }

  return score;
}

function needsDiplomaticProtocols(state: AiGameState): boolean {
  return (
    (state.player.diplomacy_enabled ?? 0) <= 0 && (state.research.maxLevels.sociology ?? 0) < 1
  );
}

function buildAllocation(
  state: AiGameState,
  ctx: ResearchContext,
  config: AiConfig
): Record<string, number> {
  let allocation: Record<string, number>;

  if (ctx.hasReachableColonizable && ctx.expansionPhase) {
    allocation = { ...config.research.expansionColonizingAllocation };
  } else {
    allocation = { ...config.research.baseAllocation };

    if (!ctx.hasReachableColonizable) {
      Object.assign(allocation, config.research.noColonizableAllocation);
    }

    if (ctx.expansionPhase) {
      allocation.defense = config.research.expansionDefenseAllocation;
    } else {
      allocation.defense = Math.max(allocation.defense, config.research.warDefenseMinAllocation);
    }

    // Boost propulsion when range is needed
    if (ctx.needsExtendedRange) {
      allocation.propulsion = Math.max(
        allocation.propulsion,
        config.research.propulsionRangeMinAllocation
      );
    }

    // Boost planetology when harsh planets are detected
    if (ctx.hasHarshPlanets) {
      allocation.planetology = Math.max(
        allocation.planetology,
        config.research.planetologyHarshMinAllocation
      );
    }
  }

  if (needsDiplomaticProtocols(state)) {
    if (ctx.hasEncounteredOpponent) {
      for (const key of Object.keys(allocation)) allocation[key] = 0;
      allocation.sociology = Math.max(0, Math.min(100, config.research.sociologyContactAllocation));
    } else {
      allocation.sociology = 0;
    }
  }

  return normalizeAllocation(allocation);
}

function determineResearchFocus(
  state: AiGameState,
  ctx: ResearchContext,
  config: AiConfig
): TechCategory {
  const threatLevel = state.detectedEnemyShips.length > 0;
  const conditions: Partial<Record<TechCategory, boolean>> = {
    defense: threatLevel,
    planetology: ctx.hasHarshPlanets,
    propulsion: true,
  };

  for (const category of config.research.focusPriority) {
    if (conditions[category]) return category;
  }
  return 'propulsion';
}

export function getResearchActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): SetResearchAction[] {
  const actions: SetResearchAction[] = [];
  const ctx = computeResearchContext(state, config);

  const allocation = buildAllocation(state, ctx, config);
  const focus = determineResearchFocus(state, ctx, config);

  actions.push({
    type: 'setResearch',
    techId: null,
    allocation,
    researchFocus: focus,
  });

  // First contact: rush Diplomatic Protocols before any other research.
  if (needsDiplomaticProtocols(state) && ctx.hasEncounteredOpponent) {
    if ((state.research.currentLevels.sociology ?? 0) !== 1) {
      actions.push({
        type: 'setResearch',
        category: 'sociology',
        techId: 1,
      });
    }
    return actions;
  }

  // Select best category to advance next
  let bestScore = -Infinity;
  let bestCat: TechCategory | null = null;

  for (const cat of CATEGORY_ORDER) {
    const catTechs = state.research.categoryTechs[cat] ?? [];
    const s = scoreCategory(state, cat, catTechs, ctx, config);
    if (s > bestScore) {
      bestScore = s;
      bestCat = cat;
    }
  }

  if (bestCat) {
    const maxLevel = state.research.maxLevels[bestCat] ?? 0;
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
