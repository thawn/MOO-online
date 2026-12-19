import type {
  PlanetSizeConfig,
  ShipComponent,
  ShipHullSize,
  ShipDesign,
  Tech,
  Star as StarType,
  PlanetSpecialBonus,
  PlanetEnvironmentConfig,
  StarTypeConfig,
} from '@mooo/shared';

/** Data loaded once from game config, shared across all phases. */
export interface SharedConfig {
  planetSpecials: PlanetSpecialBonus[];
  planetEnvironments: PlanetEnvironmentConfig[];
  planetSizes: PlanetSizeConfig[];
  allTechs: Tech[];
  hullConfigs: ShipHullSize[];
  componentConfigs: ShipComponent[];
  starTypes: StarTypeConfig[];
  stars: StarType[];
  starsById: Map<number, StarType>;
  allDesigns: ShipDesign[];
  allDesignsById: Map<number, ShipDesign>;
}

/** Per-player tech data precomputed before phases. */
export interface PlayerTechData {
  techBonuses: Record<string, number>;
  techIds: number[];
  techNames: string[];
}
