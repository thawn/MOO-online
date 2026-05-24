import type { TechCategory } from '@mooo/shared';
import { TECH_CATEGORIES } from '@mooo/shared';
import type { AiGameState, SetResearchAction } from './types.js';

const CATEGORY_PRIORITY: Record<TechCategory, number> = {
  propulsion: 3,
  industry: 2,
  research: 2,
  defense: 1,
  planetology: 0,
};

/**
 * Score a tech for the AI. Higher = more desirable.
 * Prioritizes by: priority of category, low cost (accessible), low level (foundational),
 * and prerequisites met.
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

  // Bonus for propulsion techs to enable expansion
  if (tech.category === 'propulsion' && prereqsMet) {
    score += 15;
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

  // Already have a current tech for this category, keep it if still best
  const currentTechId = state.research.allocation[category]
    ? null
    : null;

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
 * Build research allocation that prioritizes categories with available techs.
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
    for (const cat of ['industry', 'research', 'defense', 'planetology', 'propulsion'] as TechCategory[]) {
      if (catTechCounts[cat] > 0) {
        const boost = (catTechCounts[cat] / totalAvailable) * 40;
        allocation[cat] = 10 + boost + CATEGORY_PRIORITY[cat] * 3;
      } else {
        allocation[cat] = 5;
      }
    }
  }

  // Normalize sum to 100
  const sum = Object.values(allocation).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 100) > 0.01) {
    for (const cat of Object.keys(allocation)) {
      allocation[cat] = (allocation[cat] / sum) * 100;
    }
  }

  return allocation;
}

/**
 * Determine research focus category — the one we want to prioritize.
 */
function determineResearchFocus(state: AiGameState): TechCategory {
  const threatLevel = state.detectedEnemyShips.length > 0;

  // If threats detected, focus on defense
  if (threatLevel) {
    return 'defense';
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

  // Set allocation once
  const allocation = buildAllocation(state);
  const focus = determineResearchFocus(state);

  actions.push({
    type: 'setResearch',
    techId: null,
    allocation,
    researchFocus: focus,
  });

  // Select best tech for each category
  const cats = ['industry', 'research', 'defense', 'planetology', 'propulsion'] as TechCategory[];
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
