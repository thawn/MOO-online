import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import type { PlanetEnvironmentData, PlanetSizeData } from '../galaxy/galaxyHelpers.js';
import type {
  PlanetSpecialBonus,
  ShipComponent,
  ShipHullSize,
  StarTypeConfig,
  Tech,
} from '@mooo/shared';

export interface ConfigSnapshot {
  planetSpecials: PlanetSpecialBonus[];
  planetEnvironments: PlanetEnvironmentData[];
  planetSizes: PlanetSizeData[];
  allTechs: Tech[];
  hullConfigs: ShipHullSize[];
  componentConfigs: ShipComponent[];
  starTypes: StarTypeConfig[];
  species: string[];
  speciesFtlSpeeds: Record<string, number>;
  galaxyScale: number;
}

export async function loadConfigSnapshot(): Promise<ConfigSnapshot> {
  const [
    planetSpecials,
    planetEnvironments,
    planetSizes,
    allTechs,
    hullConfigs,
    componentConfigs,
    starTypes,
    species,
    speciesFtlSpeeds,
    galaxyScale,
  ] = await Promise.all([
    GameConfigRepo.getPlanetSpecialBonuses(),
    GameConfigRepo.getPlanetEnvironments(),
    GameConfigRepo.getPlanetSizes(),
    TechRepo.getAll(),
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
    GameConfigRepo.getStarTypeConfigs(),
    GameConfigRepo.listSpeciesNames(),
    GameConfigRepo.getSpeciesFtlSpeeds(),
    GameConfigRepo.getGameConfig('galaxy_scale'),
  ]);

  return {
    planetSpecials,
    planetEnvironments,
    planetSizes,
    allTechs,
    hullConfigs,
    componentConfigs,
    starTypes,
    species,
    speciesFtlSpeeds,
    galaxyScale: galaxyScale ?? 100,
  };
}

export function invalidateConfigSnapshot(): void {}
