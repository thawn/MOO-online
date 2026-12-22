import {
  mergeAiConfigPartials,
  resolveAiConfig,
  type AiConfig,
  type DeepPartial,
} from './config.js';

export const AI_DIFFICULTIES = ['easy', 'medium', 'hard', 'impossible'] as const;
export type AiDifficulty = (typeof AI_DIFFICULTIES)[number];

/** Type guard for difficulty names. */
export function isAiDifficulty(value: string): value is AiDifficulty {
  return (AI_DIFFICULTIES as readonly string[]).includes(value);
}

/**
 * Difficulty presets. `medium` matches the default AI behavior; easy is
 * deliberately less efficient and more cautious, while hard and impossible
 * are more efficient, aggressive, and willing to break treaties.
 */
export const AI_DIFFICULTY_PRESETS: Record<AiDifficulty, DeepPartial<AiConfig>> = {
  easy: {
    economy: {
      industryPriority: 0.5,
      minResearchPct: 5,
      researchWeight: 0.4,
      defenseWeight: 0.5,
      shipWeightEarly: 0.5,
      shipWeightColonize: 1.5,
      earlyGameTurns: 10,
      expansionMinStarsForDefense: 6,
      pollutionEcoForcePct: 45,
    },
    research: {
      baseAllocation: {
        industry: 20,
        research: 15,
        defense: 25,
        planetology: 20,
        propulsion: 20,
      },
      expansionDefenseAllocation: 10,
      warDefenseMinAllocation: 20,
      rangeTechBonus: 10,
      ftlTechBonus: 5,
      habitableTechBonus: 10,
      propulsionBonus: 5,
      costWeight: 0,
      levelRecencyWeight: 1,
    },
    military: {
      maxQueueItems: 1,
      minWarships: 1,
      warshipBuffer: 0,
      offensiveMilitaryRatio: 2,
      weakerOpponentBonus: 20,
      warWarshipMultiplier: 0.8,
      minTroopShips: 1,
      warTroopShips: 2,
      warColonyShipCap: 1,
      colonyShipBuffer: 0,
      minColonyShips: 1,
      maxScouts: 1,
      scoutTurnLimit: 5,
      aggression: 0.4,
      invasionRiskAversion: 3,
    },
    expansion: {
      colonizePopWeight: 1,
      optimalEnvBonus: 20,
      specialBonus: 3,
      invadePopWeight: 1.5,
      invadePopulationWeight: 1,
      invadeDefensePenalty: 40,
      warInvasionMultiplier: 1,
    },
    diplomacy: {
      proposeProbabilityThreshold: 0.8,
      upgradeProbabilityThreshold: 0.85,
      tradeProbabilityThreshold: 0.8,
      breakStandingOffset: 10,
      treatyAggressiveness: -0.3,
      treatyThresholdMultiplier: {
        non_aggression: 2.5,
        mutual_defense: 4,
        alliance: 6,
      },
    },
  },
  medium: {},
  hard: {
    economy: {
      industryPriority: 1.2,
      minResearchPct: 22,
      researchWeight: 1.15,
      defenseWeight: 1.2,
      shipWeightColonize: 4.5,
      earlyGameTurns: 18,
      expansionMinStarsForDefense: 2,
    },
    research: {
      warDefenseMinAllocation: 35,
      propulsionRangeMinAllocation: 40,
      rangeTechBonus: 85,
      ftlTechBonus: 45,
      habitableTechBonus: 70,
      propulsionBonus: 20,
      costWeight: 0.15,
      levelRecencyWeight: 2.5,
    },
    military: {
      maxQueueItems: 4,
      requireMaxIndustry: false,
      minWarships: 4,
      warshipBuffer: 3,
      militaryRatioToOpponent: 1.3,
      offensiveMilitaryRatio: 0.8,
      weakerOpponentBonus: 150,
      warWarshipMultiplier: 1.3,
      minTroopShips: 3,
      warTroopShips: 6,
      warColonyShipCap: 3,
      colonyShipBuffer: 3,
      minColonyShips: 4,
      maxScouts: 3,
      scoutTurnLimit: 14,
      aggression: 1.3,
      invasionRiskAversion: 0.7,
    },
    expansion: {
      colonizePopWeight: 2.5,
      optimalEnvBonus: 60,
      specialBonus: 15,
      invadePopWeight: 4,
      invadePopulationWeight: 2.5,
      invadeDefensePenalty: 18,
      warInvasionMultiplier: 1.8,
    },
    diplomacy: {
      proposalStandingOffset: 4,
      proposeProbabilityThreshold: 0.45,
      upgradeProbabilityThreshold: 0.55,
      tradeProbabilityThreshold: 0.55,
      breakStandingOffset: 4,
      minTreatyDowngrade: 1,
      treatyAggressiveness: 0.15,
      treatyThresholdMultiplier: {
        non_aggression: 1.2,
        mutual_defense: 1.6,
        alliance: 2.2,
      },
    },
  },
  impossible: {
    economy: {
      industryPriority: 1.5,
      minResearchPct: 20,
      researchWeight: 1.2,
      defenseWeight: 1.2,
      shipWeightColonize: 5.5,
      earlyGameTurns: 20,
      expansionMinStarsForDefense: 2,
    },
    research: {
      warDefenseMinAllocation: 35,
      propulsionRangeMinAllocation: 40,
      planetologyHarshMinAllocation: 35,
      rangeTechBonus: 120,
      ftlTechBonus: 60,
      habitableTechBonus: 90,
      propulsionBonus: 30,
      costWeight: 0.1,
      levelRecencyWeight: 3,
    },
    military: {
      maxQueueItems: 4,
      requireMaxIndustry: false,
      minWarships: 4,
      warshipBuffer: 3,
      militaryRatioToOpponent: 1.3,
      offensiveMilitaryRatio: 0.8,
      weakerOpponentBonus: 150,
      warWarshipMultiplier: 1.3,
      minTroopShips: 3,
      warTroopShips: 6,
      warColonyShipCap: 3,
      colonyShipBuffer: 3,
      minColonyShips: 4,
      maxScouts: 3,
      scoutTurnLimit: 14,
      aggression: 1.3,
      invasionRiskAversion: 0.7,
    },
    expansion: {
      colonizePopWeight: 3,
      optimalEnvBonus: 80,
      specialBonus: 25,
      invadePopWeight: 5,
      invadePopulationWeight: 3,
      invadeDefensePenalty: 10,
      warInvasionMultiplier: 2.2,
    },
    diplomacy: {
      proposalStandingOffset: 4,
      proposeProbabilityThreshold: 0.45,
      upgradeProbabilityThreshold: 0.55,
      tradeProbabilityThreshold: 0.55,
      breakStandingOffset: 4,
      minTreatyDowngrade: 1,
      treatyAggressiveness: 0.15,
      treatyThresholdMultiplier: {
        non_aggression: 1.2,
        mutual_defense: 1.6,
        alliance: 2.2,
      },
    },
  },
};

/** Resolve a difficulty preset with optional config overrides. */
export function resolveDifficultyConfig(
  difficulty: AiDifficulty,
  overrides?: DeepPartial<AiConfig>
): AiConfig {
  return resolveAiConfig(mergeAiConfigPartials(AI_DIFFICULTY_PRESETS[difficulty], overrides));
}
