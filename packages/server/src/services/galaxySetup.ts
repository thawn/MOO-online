import {
  COMBAT_ARENA_STARTING_FLEET,
  STANDARD_STARTING_FLEET,
  computeShipHP,
  designTroopShipTroopDeduction,
  TECH_CATEGORIES,
  type Player,
  type Ship,
  type ShipDesign,
  type TechCategory,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadConfigSnapshot } from './configSnapshot.js';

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

export async function initializePlayerSetup(
  player: Player,
  options: {
    combatArena?: boolean;
    startingTechLevel?: number;
    skipResearchCategories?: Set<TechCategory>;
  } = {}
): Promise<void> {
  await PlayerResearchAllocationRepo.ensureExists(player.id);
  const categories = (TECH_CATEGORIES as readonly TechCategory[]).filter(
    (category) => !options.skipResearchCategories?.has(category)
  );
  if (options.startingTechLevel != null && categories.length > 0) {
    await setStartingResearchLevels(player.id, categories, options.startingTechLevel);
  }

  await ShipDesignsRepo.copyDefaultsForPlayer(player.id);
  const playerDesigns = await ShipDesignsRepo.getForPlayer(player.id);
  const homePlanets = await PlanetsRepo.getByOwner(player.id);
  if (homePlanets.length === 0) return;
  const starId = homePlanets[0].star_id;
  await ExploredStarsRepo.markExplored(player.id, [starId]);
  const specs = options.combatArena ? COMBAT_ARENA_STARTING_FLEET : STANDARD_STARTING_FLEET;
  const config = await loadConfigSnapshot();

  for (const spec of specs) {
    const design = playerDesigns.find((d) => d.name === spec.designName);
    if (!design) continue;
    for (let i = 0; i < spec.count; i++) {
      await spawnShip({
        playerId: player.id,
        design,
        locationType: 'star',
        locationId: starId,
        name: spec.displayName ?? design.name,
        hullConfigs: config.hullConfigs,
        componentConfigs: config.componentConfigs,
      });
    }
  }
}

export async function initializeGalaxyPlayers(
  players: Player[],
  options: { combatArena?: boolean; grantDefense?: boolean } = {}
): Promise<void> {
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    if (options.grantDefense) {
      await PlanetsRepo.setDefenseForAllOwned(1);
    }
    for (const player of players) {
      await initializePlayerSetup(player, {
        combatArena: options.combatArena,
        startingTechLevel: 1,
      });
    }
  });
}

export async function resetRuntimeBeforeSeed(): Promise<void> {
  const { clearRuntimeTables } = await import('../db/resetRuntime.js');
  await clearRuntimeTables();
}
