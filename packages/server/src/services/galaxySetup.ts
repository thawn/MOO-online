import {
  ADVANCED_EMPIRE,
  COMBAT_ARENA_STARTING_FLEET,
  STANDARD_STARTING_FLEET,
  calculatePlanetStats,
  computeMinEcoPct,
  computeShipHP,
  computeTechBonuses,
  designTroopShipTroopDeduction,
  TECH_CATEGORIES,
  type Player,
  type Ship,
  type ShipDesign,
  type SliderKey,
  type StartingShipSpec,
  type TechCategory,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { grantTechsThroughLevel } from './techEffects.js';

export interface SpawnShipOptions {
  playerId: number;
  design: ShipDesign;
  locationType: 'star' | 'planet';
  locationId: number;
  name?: string;
  hullConfigs?: Awaited<ReturnType<typeof loadConfigSnapshot>>['hullConfigs'];
  componentConfigs?: Awaited<ReturnType<typeof loadConfigSnapshot>>['componentConfigs'];
}

export async function spawnShip(options: SpawnShipOptions): Promise<Ship> {
  const config = await loadConfigSnapshot();
  const hullConfigs = options.hullConfigs ?? config.hullConfigs;
  const componentConfigs = options.componentConfigs ?? config.componentConfigs;
  const maxHp = computeShipHP(
    options.design.hull_size,
    options.design.components,
    hullConfigs,
    componentConfigs
  );
  return ShipsRepo.insert({
    name: options.name ?? options.design.name,
    owner_id: options.playerId,
    design_id: options.design.id,
    location_type: options.locationType,
    location_id: options.locationId,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp: maxHp,
    max_hp: maxHp,
    is_retreating: false,
    fleet_id: null,
    troops: designTroopShipTroopDeduction(options.design, componentConfigs),
  });
}

export async function setStartingResearchLevels(
  playerId: number,
  categories: readonly TechCategory[] = TECH_CATEGORIES as readonly TechCategory[],
  level = 1
): Promise<void> {
  await PlayerResearchAllocationRepo.ensureExists(playerId);
  for (const category of categories) {
    await PlayerResearchAllocationRepo.setCurrentTechLevel(playerId, category, level);
  }
}

async function spawnStartingFleet(
  playerId: number,
  designs: ShipDesign[],
  specs: readonly StartingShipSpec[],
  starId: number,
  hullConfigs: Awaited<ReturnType<typeof loadConfigSnapshot>>['hullConfigs'],
  componentConfigs: Awaited<ReturnType<typeof loadConfigSnapshot>>['componentConfigs']
): Promise<void> {
  for (const spec of specs) {
    const design = designs.find((d) => d.name === spec.designName);
    if (!design) continue;
    for (let i = 0; i < spec.count; i++) {
      await spawnShip({
        playerId,
        design,
        locationType: 'star',
        locationId: starId,
        name: spec.displayName ?? design.name,
        hullConfigs,
        componentConfigs,
      });
    }
  }
}

export async function initializePlayerSetup(
  player: Player,
  options: {
    combatArena?: boolean;
    advancedEmpire?: boolean;
    startingTechLevel?: number;
    skipResearchCategories?: Set<TechCategory>;
  } = {}
): Promise<void> {
  await PlayerResearchAllocationRepo.ensureExists(player.id);
  const categories = (TECH_CATEGORIES as readonly TechCategory[]).filter(
    (category) => !options.skipResearchCategories?.has(category)
  );
  if (options.advancedEmpire) {
    await grantTechsThroughLevel(
      player.id,
      ADVANCED_EMPIRE.researchLevel,
      (TECH_CATEGORIES as readonly TechCategory[]).filter(
        (category) => !options.skipResearchCategories?.has(category)
      )
    );
  } else if (options.startingTechLevel != null && categories.length > 0) {
    await setStartingResearchLevels(player.id, categories, options.startingTechLevel);
  }

  await ShipDesignsRepo.copyDefaultsForPlayer(player.id);
  const config = await loadConfigSnapshot();

  if (options.advancedEmpire) {
    await ShipDesignsRepo.create(
      ADVANCED_EMPIRE.cruiserDesign.name,
      ADVANCED_EMPIRE.cruiserDesign.hullSize,
      [...ADVANCED_EMPIRE.cruiserDesign.components],
      player.id
    );
    const refreshedPlayer = (await PlayersRepo.getById(player.id)) ?? player;
    const [techIds, ownedPlanets] = await Promise.all([
      PlayerTechsRepo.getPlayerTechs(player.id),
      PlanetsRepo.getByOwner(player.id),
    ]);
    const techBonuses = computeTechBonuses(
      config.allTechs.filter((tech) => techIds.includes(tech.id))
    );
    const effectiveIndustryPerCapita =
      refreshedPlayer.industry_per_capita * (techBonuses['industry_per_capita'] ?? 1);
    for (const planet of ownedPlanets) {
      const updatedPlanet = {
        ...planet,
        population: planet.max_pop,
        industry: planet.max_pop * effectiveIndustryPerCapita,
      };
      const stats = calculatePlanetStats(
        updatedPlanet,
        refreshedPlayer,
        config.planetSpecials,
        techBonuses
      );
      const minEco = Math.min(100, Math.max(0, computeMinEcoPct(stats)));
      const inspired = updatedPlanet.special
        .split(',')
        .map((special) => special.trim())
        .includes('inspiring');
      const productionSlider: SliderKey = inspired ? 'researchResources' : 'shipResources';
      await PlanetsRepo.update({
        ...updatedPlanet,
        focus: productionSlider,
        shipResources: productionSlider === 'shipResources' ? 100 - minEco : 0,
        defenseResources: 0,
        industryResources: 0,
        ecoResources: minEco,
        researchResources: productionSlider === 'researchResources' ? 100 - minEco : 0,
      });
    }
  }

  const playerDesigns = await ShipDesignsRepo.getForPlayer(player.id);
  const homePlanets = await PlanetsRepo.getByOwner(player.id);
  if (homePlanets.length === 0) return;
  const ownedStarIds = [...new Set(homePlanets.map((planet) => planet.star_id))];
  await ExploredStarsRepo.markExplored(player.id, ownedStarIds);
  const homePlanet =
    (options.advancedEmpire
      ? homePlanets.find((planet) => planet.name === player.homeworld_name)
      : undefined) ?? homePlanets[0];
  const starId = homePlanet.star_id;
  const specs = options.advancedEmpire
    ? ADVANCED_EMPIRE.startingFleet
    : options.combatArena
      ? COMBAT_ARENA_STARTING_FLEET
      : STANDARD_STARTING_FLEET;

  await spawnStartingFleet(
    player.id,
    playerDesigns,
    specs,
    starId,
    config.hullConfigs,
    config.componentConfigs
  );
}

export async function initializeGalaxyPlayers(
  players: Player[],
  options: { combatArena?: boolean; advancedEmpire?: boolean; grantDefense?: boolean } = {}
): Promise<void> {
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    if (options.grantDefense) {
      await PlanetsRepo.setDefenseForAllOwned(1);
    }
    for (const player of players) {
      await initializePlayerSetup(player, {
        combatArena: options.combatArena,
        advancedEmpire: options.advancedEmpire,
        startingTechLevel: options.advancedEmpire ? undefined : 1,
      });
    }
  });
}

export async function resetRuntimeBeforeSeed(): Promise<void> {
  const { clearRuntimeTables } = await import('../db/resetRuntime.js');
  await clearRuntimeTables();
}
