import type {
  ApiResearchState,
  DiplomaticState,
  EffectivePlanetAllocation,
  Fleet,
  GameStateResponse,
  PlanetWithStats,
  Player,
  PlayerPublic,
  Ship,
  SliderKey,
  Star,
} from '@mooo/shared';
import {
  calculatePlanetStats,
  createTechCategoryNumberMap,
  createTechCategoryRecord,
} from '@mooo/shared';
import {
  buildEffectivePlanetAllocations,
  governedPlanetIdsFromAllocations,
  slidersMapFromAllocations,
} from '../effectiveAllocations.js';

export const EMPTY_GAME_CONFIG: GameStateResponse['config'] = {
  species: [],
  speciesFtlSpeeds: {},
  planetSpecials: [],
  starTypes: [],
  shipDesigns: [],
  shipBuildQueues: {},
  hullSizes: [],
  shipComponents: [],
  allShipComponents: [],
  planetEnvironments: [],
  planetSizes: [],
  techBonuses: {},
  fleets: [],
  galaxyScale: 100,
};

export const EMPTY_RESEARCH_STATE: ApiResearchState = {
  points: 0,
  researchPerTurn: 0,
  allocation: {
    ...createTechCategoryNumberMap(20),
    sociology: 0,
    focus: 'industry',
    lockedCategories: '',
  },
  progress: createTechCategoryNumberMap(),
  currentLevels: createTechCategoryNumberMap(),
  maxLevels: createTechCategoryNumberMap(),
  researchedTechIds: [],
  researchedTechNames: [],
  visibleTechs: [],
  categoryTechs: createTechCategoryRecord(() => []),
  completedTechs: [],
};

export interface GameViewContextInput {
  game: GameStateResponse | null;
  playerId: number;
  livePlanetSliders: Record<number, Record<SliderKey, number>>;
  pendingPlanetUpdates: Record<string, Record<string, string | number>>;
}

export interface GameViewContext {
  game: GameStateResponse | null;
  playerId: number;
  player: Player | null;
  config: GameStateResponse['config'];
  stars: Star[];
  ownedPlanets: PlanetWithStats[];
  exploredPlanets: PlanetWithStats[];
  allPlanetsForEconomy: PlanetWithStats[];
  ownShips: Ship[];
  detectedShips: Ship[];
  spottedShips: GameStateResponse['ships']['spotted'];
  opponents: PlayerPublic[];
  diplomaticStates: DiplomaticState[];
  fleets: Fleet[];
  research: ApiResearchState;
  tradeIncomeByPlanet: Record<string, number>;
  techBonuses: Record<string, number>;
  allocations: Record<number, EffectivePlanetAllocation>;
  effectiveSliders: Record<number, Record<SliderKey, number>>;
  governedPlanetIds: Set<number>;
  effectiveOwnedPlanets: PlanetWithStats[];
}

function projectPlanetWithAllocation(
  planet: PlanetWithStats,
  allocation: EffectivePlanetAllocation | undefined,
  player: Player,
  config: GameStateResponse['config'],
  techBonuses: Record<string, number>
): PlanetWithStats {
  const projected: PlanetWithStats = allocation
    ? { ...planet, ...allocation.sliders, focus: allocation.focus }
    : planet;
  return {
    ...projected,
    stats: calculatePlanetStats(projected, player, config.planetSpecials, techBonuses),
  };
}

export function buildGameViewContext(input: GameViewContextInput): GameViewContext {
  const game = input.game;
  const config = game?.config ?? EMPTY_GAME_CONFIG;
  const stars = game?.stars ?? [];
  const ownedPlanets = Object.values(game?.planets.owned ?? {});
  const exploredPlanets = Object.values(game?.planets.explored ?? {});
  const playerValues = Object.values(game?.players.player ?? {});
  const player = playerValues[0] ?? null;
  const ownShips = game?.ships.own ?? [];
  const detectedShips = game?.ships.detected ?? [];
  const spottedShips = game?.ships.spotted ?? [];
  const opponents = Object.values(game?.players.opponents ?? {});
  const diplomaticStates = game?.diplomaticStates ?? [];
  const fleets = config.fleets ?? [];
  const research = game?.research ?? EMPTY_RESEARCH_STATE;
  const tradeIncomeByPlanet = game?.tradeIncomeByPlanet ?? {};
  const techBonuses = config.techBonuses ?? {};

  const allocations = player
    ? buildEffectivePlanetAllocations({
        planets: ownedPlanets,
        stars,
        player,
        planetSpecials: config.planetSpecials,
        planetEnvironments: config.planetEnvironments,
        planetSizes: config.planetSizes,
        techBonuses,
        livePlanetSliders: input.livePlanetSliders,
        pendingPlanetUpdates: input.pendingPlanetUpdates,
      })
    : {};

  const effectiveOwnedPlanets = player
    ? ownedPlanets.map((planet) =>
        projectPlanetWithAllocation(planet, allocations[planet.id], player, config, techBonuses)
      )
    : [];

  return {
    game,
    playerId: input.playerId,
    player,
    config,
    stars,
    ownedPlanets,
    exploredPlanets,
    allPlanetsForEconomy: [...effectiveOwnedPlanets, ...exploredPlanets],
    ownShips,
    detectedShips,
    spottedShips,
    opponents,
    diplomaticStates,
    fleets,
    research,
    tradeIncomeByPlanet,
    techBonuses,
    allocations,
    effectiveSliders: slidersMapFromAllocations(allocations),
    governedPlanetIds: governedPlanetIdsFromAllocations(allocations),
    effectiveOwnedPlanets,
  };
}
