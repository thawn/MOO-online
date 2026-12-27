import { TECH_CATEGORIES } from '@mooo/shared';
import type { TechCategory } from '@mooo/shared';

/** Deep-partial utility for nested AI configuration overrides. */
export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export interface AiEconomyConfig {
  /** Multiplier on industry slider scoring and boost. 1 = current behavior. */
  industryPriority: number;
  /** Minimum research slider percentage on normal planets. */
  minResearchPct: number;
  /** Minimum research slider percentage on inspiring planets. */
  inspiringMinResearchPct: number;
  /** Multiplier on research slider scoring. */
  researchWeight: number;
  /** Eco weight while an inspiring planet is still growing (popRatio < 0.8). */
  ecoGrowthWeight: number;
  /** Eco weight on an inspiring planet at near-max population. */
  ecoSteadyWeight: number;
  /** Multiplier on defense slider scoring. */
  defenseWeight: number;
  /** Ship slider weight early game (turn < earlyGameTurns). */
  shipWeightEarly: number;
  /** Ship slider weight while colonizable planets are reachable. */
  shipWeightColonize: number;
  /** Ship slider weight after expansion completes, under hostile contact, or while rearming. */
  shipWeightMilitary: number;
  /** Minimum ship slider percentage while military production is needed. */
  minMilitaryShipPct: number;
  /** Turn cutoff for early-game ship slider weighting. */
  earlyGameTurns: number;
  /** Owned star count below which defense sliders are skipped. */
  expansionMinStarsForDefense: number;
  /** Eco percentage forced when pollution cuts effective max pop below half. */
  pollutionEcoForcePct: number;
}

export interface AiResearchConfig {
  /** Base research allocation percentages per category. */
  baseAllocation: Record<TechCategory, number>;
  /** Allocation override used when no reachable colonizable planets exist. */
  noColonizableAllocation: Record<TechCategory, number>;
  /** Allocation override used during expansion when colonizable planets exist. */
  expansionColonizingAllocation: Record<TechCategory, number>;
  /** Defense allocation during expansion phase (no opponents detected yet). */
  expansionDefenseAllocation: number;
  /** Minimum defense allocation once opponents are detected (outside expansion). */
  warDefenseMinAllocation: number;
  /** Minimum propulsion allocation when ship range is limited. */
  propulsionRangeMinAllocation: number;
  /** Minimum planetology allocation when harsh planets are detected. */
  planetologyHarshMinAllocation: number;
  /** Research allocation used to rush Sociology level 1 after first contact. */
  sociologyContactAllocation: number;
  sociologyGovernorBonus: number;
  /** Ordered categories used to pick research focus. */
  focusPriority: TechCategory[];
  /** Additive score bonus per category (default derived from category order). */
  categoryPriority: Record<TechCategory, number>;
  /** Score bonus for a range tech when range is limited. */
  rangeTechBonus: number;
  /** Score bonus for an FTL speed tech when range is limited. */
  ftlTechBonus: number;
  /** Score bonus for a habitable-environment tech when harsh planets exist. */
  habitableTechBonus: number;
  /** Score bonus for propulsion technologies. */
  propulsionBonus: number;
  /** Fraction of galaxy stars reachable before range is considered limited. */
  rangeStarFraction: number;
  /** Weight applied to tech cost in category scoring. */
  costWeight: number;
  /** Weight applied to lower-level recency in category scoring. */
  levelRecencyWeight: number;
}

export interface AiMilitaryConfig {
  /** Maximum build queue items per owned star. */
  maxQueueItems: number;
  /** Wait for all owned planets to max industry before building most ships. */
  requireMaxIndustry: boolean;
  /** Minimum desired warship count. */
  minWarships: number;
  /** Extra warships added on top of the enemy-based target. */
  warshipBuffer: number;
  /** Desired friendly military strength relative to visible enemy strength. 0 disables. */
  militaryRatioToOpponent: number;
  /** Required own/visible-enemy military ratio before going on offense. */
  offensiveMilitaryRatio: number;
  /** Score bonus for invading planets of visibly weaker opponents. */
  weakerOpponentBonus: number;
  /** Warship target multiplier while at war. */
  warWarshipMultiplier: number;
  /** Minimum desired troop transport count. */
  minTroopShips: number;
  /** Desired troop transport count while at war. */
  warTroopShips: number;
  /** Maximum colony ships maintained while at war. */
  warColonyShipCap: number;
  /** Extra colony ships built on top of known targets. */
  colonyShipBuffer: number;
  /** Minimum desired colony ships when expansion targets exist. */
  minColonyShips: number;
  /** Maximum active scouts early game. */
  maxScouts: number;
  /** Turn cutoff for building scouts. */
  scoutTurnLimit: number;
  /** Multiplier on invasion target desirability. */
  aggression: number;
  /** Multiplier on non-viable invasion score penalty. */
  invasionRiskAversion: number;
  /** Maximum invasion targets assigned per turn. 0 = unlimited. */
  maxInvasionTargets: number;
  /** Turns of lost trade income counted as an attack cost. */
  attackTradeHorizonTurns: number;
  /** Required fractional net margin: gain must exceed cost * (1 + margin). */
  attackProfitMargin: number;
  /** Consecutive turns a campaign must be unwinnable before abandoning it. */
  campaignAbandonHysteresisTurns: number;
  /** Allow the AI to spend credits to instant-buy ships. */
  creditBuyEnabled: boolean;
  /** Credits kept unspent as a reserve for upkeep and diplomacy. */
  creditBuyMinReserve: number;
  /** Fraction of credits above the reserve spendable on ships per turn (0-1). */
  creditBuyMaxFraction: number;
}

export interface AiExpansionConfig {
  /** Colonization score per point of max population. */
  colonizePopWeight: number;
  /** Colonization bonus for optimal environment. */
  optimalEnvBonus: number;
  /** Colonization bonus per planetary special. */
  specialBonus: number;
  /** Invasion score per point of max population. */
  invadePopWeight: number;
  /** Invasion score per point of current population. */
  invadePopulationWeight: number;
  /** Invasion score penalty per point of planetary defense. */
  invadeDefensePenalty: number;
  /** Invasion score multiplier while at war. */
  warInvasionMultiplier: number;
  /** Minimum colonization score for a reachable unowned planet to keep initial expansion active. */
  attractiveColonizeScore: number;
  /** Minimum propulsion level required before initial expansion can complete. */
  requiredRangeTechLevel: number;
}

export interface AiDiplomacyConfig {
  /** Standing offset subtracted when evaluating treaty proposals. */
  proposalStandingOffset: number;
  /** Standing offset added when evaluating treaty breaks. */
  breakStandingOffset: number;
  /** Minimum acceptance probability to propose a new treaty. */
  proposeProbabilityThreshold: number;
  /** Minimum acceptance probability to propose a treaty upgrade. */
  upgradeProbabilityThreshold: number;
  /** Minimum acceptance probability to offer trade. */
  tradeProbabilityThreshold: number;
  /** Standing drop required (delta < -N) before breaking a treaty. */
  breakStandingDelta: number;
  /** Minimum treaty hierarchy downgrade before breaking. */
  minTreatyDowngrade: number;
  /** Positive values make treaties harder to form and easier to break. */
  treatyAggressiveness: number;
  /** Standing at or above which the AI wants a friendly posture. */
  postureFriendlyStanding: number;
  /** Standing at or below which the AI wants a hostile posture (requires military advantage). */
  postureHostileStanding: number;
  /** Consecutive turns a posture change must persist before taking effect. */
  postureHysteresisTurns: number;
  /** Minimum turns after a war starts before the AI will seek peace. */
  minWarTurns: number;
  /** Maximum war length before the AI seeks peace regardless of standing. */
  maxWarTurns: number;
  /** Extra standing above the ceasefire threshold required to seek peace early. */
  warPeaceStandingMargin: number;
  /** Turns the AI waits after any proposal (including a rejected one). */
  aiProposalCooldownTurns: number;
  /** Turns after a treaty change before the AI will change that treaty again. */
  treatyChangeGraceTurns: number;
  /** Military-advantage multipliers required before attacking treaty partners. */
  treatyThresholdMultiplier: {
    ceasefire: number;
    peace: number;
    non_aggression: number;
    mutual_defense: number;
    alliance: number;
  };
}

export interface AiConfig {
  economy: AiEconomyConfig;
  research: AiResearchConfig;
  military: AiMilitaryConfig;
  expansion: AiExpansionConfig;
  diplomacy: AiDiplomacyConfig;
}

const categoryPriority = Object.fromEntries(
  TECH_CATEGORIES.map((cat, index) => [cat, index * 5])
) as Record<TechCategory, number>;

export const DEFAULT_AI_CONFIG: AiConfig = {
  economy: {
    industryPriority: 1,
    minResearchPct: 20,
    inspiringMinResearchPct: 15,
    researchWeight: 1,
    ecoGrowthWeight: 0.5,
    ecoSteadyWeight: 0.2,
    defenseWeight: 1,
    shipWeightEarly: 2,
    shipWeightColonize: 4,
    shipWeightMilitary: 3,
    minMilitaryShipPct: 15,
    earlyGameTurns: 15,
    expansionMinStarsForDefense: 3,
    pollutionEcoForcePct: 60,
  },
  research: {
    baseAllocation: {
      industry: 17,
      research: 17,
      defense: 17,
      planetology: 16,
      propulsion: 16,
      sociology: 17,
    },
    noColonizableAllocation: {
      industry: 15,
      research: 15,
      defense: 10,
      planetology: 10,
      propulsion: 30,
      sociology: 20,
    },
    expansionColonizingAllocation: {
      industry: 20,
      research: 20,
      defense: 0,
      planetology: 20,
      propulsion: 35,
      sociology: 5,
    },
    expansionDefenseAllocation: 5,
    warDefenseMinAllocation: 30,
    propulsionRangeMinAllocation: 35,
    planetologyHarshMinAllocation: 30,
    sociologyContactAllocation: 100,
    sociologyGovernorBonus: 80,
    focusPriority: ['defense', 'planetology', 'propulsion'],
    categoryPriority,
    rangeTechBonus: 60,
    ftlTechBonus: 30,
    habitableTechBonus: 50,
    propulsionBonus: 15,
    rangeStarFraction: 0.3,
    costWeight: 0.2,
    levelRecencyWeight: 2,
  },
  military: {
    maxQueueItems: 3,
    requireMaxIndustry: true,
    minWarships: 4,
    warshipBuffer: 2,
    militaryRatioToOpponent: 1,
    offensiveMilitaryRatio: 1,
    weakerOpponentBonus: 100,
    warWarshipMultiplier: 1,
    minTroopShips: 2,
    warTroopShips: 5,
    warColonyShipCap: 2,
    colonyShipBuffer: 2,
    minColonyShips: 3,
    maxScouts: 2,
    scoutTurnLimit: 10,
    aggression: 1,
    invasionRiskAversion: 1,
    maxInvasionTargets: 0,
    attackTradeHorizonTurns: 10,
    attackProfitMargin: 0.1,
    campaignAbandonHysteresisTurns: 3,
    creditBuyEnabled: true,
    creditBuyMinReserve: 200,
    creditBuyMaxFraction: 0.5,
  },
  expansion: {
    colonizePopWeight: 2,
    optimalEnvBonus: 50,
    specialBonus: 10,
    invadePopWeight: 3,
    invadePopulationWeight: 2,
    invadeDefensePenalty: 25,
    warInvasionMultiplier: 1.5,
    attractiveColonizeScore: 20,
    requiredRangeTechLevel: 4,
  },
  diplomacy: {
    proposalStandingOffset: 5,
    breakStandingOffset: 5,
    proposeProbabilityThreshold: 0.5,
    upgradeProbabilityThreshold: 0.6,
    tradeProbabilityThreshold: 0.6,
    breakStandingDelta: 2,
    minTreatyDowngrade: 2,
    treatyAggressiveness: 0,
    postureFriendlyStanding: 0,
    postureHostileStanding: -30,
    postureHysteresisTurns: 3,
    minWarTurns: 8,
    maxWarTurns: 20,
    warPeaceStandingMargin: 10,
    aiProposalCooldownTurns: 5,
    treatyChangeGraceTurns: 3,
    treatyThresholdMultiplier: {
      ceasefire: 1.25,
      peace: 1.5,
      non_aggression: 1.5,
      mutual_defense: 2,
      alliance: 3,
    },
  },
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMerge<T>(base: T, override: unknown): T {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return (override as T) ?? base;
  }
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const baseValue = (base as Record<string, unknown>)[key];
    result[key] =
      isPlainObject(baseValue) && isPlainObject(value) ? deepMerge(baseValue, value) : value;
  }
  return result as T;
}

/** Deep-merge multiple partial AI configurations (later entries win). */
export function mergeAiConfigPartials(
  ...partials: Array<DeepPartial<AiConfig> | Partial<AiConfig> | undefined>
): DeepPartial<AiConfig> {
  let result: Record<string, unknown> = {};
  for (const partial of partials) {
    if (partial) result = deepMerge(result, partial);
  }
  return result as DeepPartial<AiConfig>;
}

/** Resolve a partial AI configuration against defaults. */
export function resolveAiConfig(partial?: DeepPartial<AiConfig> | Partial<AiConfig>): AiConfig {
  if (!partial) {
    return structuredClone(DEFAULT_AI_CONFIG);
  }
  return deepMerge(structuredClone(DEFAULT_AI_CONFIG), partial);
}
