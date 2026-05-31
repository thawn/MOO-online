import type { AiAction } from '@mooo/ai';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import {
  validateShipDesign,
  designHasColonyBase,
  designColonyBasePop,
  designColonyPodPop,
  isEnvironmentColonizable,
  isPlayerBlockadedAtStar,
  startFTLTransit,
  computeReachableStars,
  arePrerequisitesMet,
  computeTechBonuses,
  ensureSliderSum,
  TECH_CATEGORIES,
  effectiveMaxPop,
} from '@mooo/shared';
import type { TechCategory } from '@mooo/shared';

/**
 * Apply a single AI action to the database.
 * Silently skips actions that can't be applied (e.g., already exists, not valid).
 */
export async function applyAiAction(playerId: number, action: AiAction): Promise<void> {
  switch (action.type) {
    case 'setPlanetSliders':
      await applySetPlanetSliders(action);
      break;
    case 'setEmpireFocus':
      await PlayersRepo.updateColumnForOwner(playerId, playerId, 'empire_focus', action.empireFocus);
      break;
    case 'setResearch':
      await applySetResearch(playerId, action);
      break;
    case 'createShipDesign':
      await applyCreateShipDesign(playerId, action);
      break;
    case 'buildShip':
      await applyBuildShip(playerId, action);
      break;
    case 'moveShip':
      await applyMoveShip(playerId, action);
      break;
    case 'colonize':
      await applyColonize(playerId, action);
      break;
    case 'landColonists':
      await applyLandColonists(playerId, action);
      break;
  }
}

/** Apply a batch of AI actions for a single player. */
export async function applyAiActions(playerId: number, actions: AiAction[]): Promise<void> {
  for (const action of actions) {
    await applyAiAction(playerId, action);
  }
}

async function applySetPlanetSliders(action: Extract<AiAction, { type: 'setPlanetSliders' }>): Promise<void> {
  // Validate slider sum matches 100
  const sliderValues = {
    shipResources: action.shipResources,
    defenseResources: action.defenseResources,
    industryResources: action.industryResources,
    ecoResources: action.ecoResources,
    researchResources: action.researchResources,
  };
  ensureSliderSum(sliderValues);
  await PlanetsRepo.updateColumn(action.planetId, 'shipResources', sliderValues.shipResources);
  await PlanetsRepo.updateColumn(action.planetId, 'defenseResources', sliderValues.defenseResources);
  await PlanetsRepo.updateColumn(action.planetId, 'industryResources', sliderValues.industryResources);
  await PlanetsRepo.updateColumn(action.planetId, 'ecoResources', sliderValues.ecoResources);
  await PlanetsRepo.updateColumn(action.planetId, 'researchResources', sliderValues.researchResources);
  if (action.focus) {
    await PlanetsRepo.updateColumn(action.planetId, 'focus', action.focus);
  }
}

async function applySetResearch(playerId: number, action: Extract<AiAction, { type: 'setResearch' }>): Promise<void> {
  await PlayerResearchAllocationRepo.ensureExists(playerId);

  if (action.allocation) {
    const categories = TECH_CATEGORIES as TechCategory[];
    for (const cat of categories) {
      const val = action.allocation[cat];
      if (typeof val === 'number') {
        await PlayerResearchAllocationRepo.updatePct(playerId, cat as TechCategory, val);
      }
    }
  }

  if (action.researchFocus) {
    await PlayerResearchAllocationRepo.updateResearchFocus(playerId, action.researchFocus as TechCategory);
  }

  if (action.category && action.techId != null) {
    const cat = action.category as TechCategory;
    if (action.techId === null) {
      await PlayerResearchAllocationRepo.setCurrentTech(playerId, cat, null);
    } else {
      const tech = await TechRepo.getById(action.techId);
      if (!tech) return;
      const researchedIds = await PlayerTechsRepo.getPlayerTechs(playerId);
      if (researchedIds.includes(action.techId)) return;
      const prereqMap = await TechRepo.getPrerequisites();
      if (!arePrerequisitesMet(action.techId, researchedIds, prereqMap)) return;
      await PlayerResearchAllocationRepo.setCurrentTech(playerId, cat, action.techId);
    }
  }
}

async function applyCreateShipDesign(playerId: number, action: Extract<AiAction, { type: 'createShipDesign' }>): Promise<void> {
  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);
  const validation = validateShipDesign(action.hullSize, action.components, hullConfigs, componentConfigs);
  if (!validation.valid) return;
  try {
    await ShipDesignsRepo.create(action.name, action.hullSize, action.components, playerId);
  } catch {
    // Design with this name already exists (possibly created by another player)
  }
}

async function applyBuildShip(playerId: number, action: Extract<AiAction, { type: 'buildShip' }>): Promise<void> {
  const planetsAtStar = await PlanetsRepo.getByStarId(action.starId);
  const ownedPlanet = planetsAtStar.find((p) => p.owner_id === playerId);
  if (!ownedPlanet) return;
  const design = await ShipDesignsRepo.getById(action.designId);
  if (!design) return;
  if (design.owner_id !== playerId) return;
  const [hullConfigs, componentConfigs] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
  ]);
  const validation = validateShipDesign(design.hull_size, design.components, hullConfigs, componentConfigs);
  if (!validation.valid) return;
  await ShipBuildQueueRepo.enqueue(ownedPlanet.id, action.designId);
}

async function applyMoveShip(playerId: number, action: Extract<AiAction, { type: 'moveShip' }>): Promise<void> {
  const ship = await ShipsRepo.getById(action.shipId);
  if (!ship || ship.owner_id !== playerId) return;
  const design = await ShipDesignsRepo.getById(ship.design_id);
  if (!design) return;

  if (action.destStarId != null) {
    if (!design.components.some((c) => c === 'ftl_drive')) return;
    const allStars = await StarsRepo.getAll();
    const destStar = allStars.find((s) => s.id === action.destStarId);
    if (!destStar) return;
    const player = await PlayersRepo.getById(playerId);
    if (!player) return;
    const ownedPlanets = await PlanetsRepo.getByOwner(playerId);
    const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];
    const reachableStarIds = computeReachableStars(allStars, ownedStarIds, player.max_ship_range);
    if (!reachableStarIds.has(destStar.id)) return;

    let updated;
    if (ship.location_type === 'transit') {
      if (player.can_redirect_ships !== 1) return;
      updated = { ...ship, dest_star_id: action.destStarId, transit_progress: 0 };
    } else if (ship.location_type === 'star') {
      updated = startFTLTransit(ship, action.destStarId);
      updated = { ...updated, dispatched_this_turn: 1 };
    } else {
      return;
    }
    await ShipsRepo.update(updated);
  } else if (action.destPlanetId != null) {
    if (ship.location_type === 'transit') return;
    await ShipsRepo.updateColumnForOwner(action.shipId, playerId, 'location_type', 'planet');
    await ShipsRepo.updateColumnForOwner(action.shipId, playerId, 'location_id', action.destPlanetId);
    await ShipsRepo.updateColumnForOwner(action.shipId, playerId, 'dest_star_id', 0);
    await ShipsRepo.updateColumnForOwner(action.shipId, playerId, 'transit_progress', 0);
  }
}

async function applyColonize(playerId: number, action: Extract<AiAction, { type: 'colonize' }>): Promise<void> {
  const ship = await ShipsRepo.getById(action.shipId);
  if (!ship || ship.owner_id !== playerId) return;
  if (ship.location_type === 'transit') return;
  const design = await ShipDesignsRepo.getById(ship.design_id);
  if (!design || !designHasColonyBase(design)) return;
  const player = await PlayersRepo.getById(playerId);
  if (!player) return;
  const playerTechs = await PlayerTechsRepo.getPlayerTechs(playerId);
  const allTechs = await TechRepo.getAll();
  const techBonuses = computeTechBonuses(allTechs.filter((t) => playerTechs.includes(t.id)));
  const effectiveColonyMult = (player.colony_multiplier ?? 1) * (techBonuses['colony_multiplier'] ?? 1);
  const componentConfigs = await GameConfigRepo.getShipComponents();
  const { pop: colonizePop, factories: colonizeFactories } = designColonyBasePop(componentConfigs, effectiveColonyMult);
  const planet = await PlanetsRepo.getById(action.planetId);
  if (!planet || planet.owner_id !== null) return;
  if (!isEnvironmentColonizable(planet.environment, player)) return;
  const shipAtStar =
    (ship.location_type === 'star' && ship.location_id === planet.star_id) ||
    (ship.location_type === 'planet' && ship.location_id === action.planetId);
  if (!shipAtStar) return;
  // Respect blockades: don't colonize if an opponent is blockading the star
  const allShips = await ShipsRepo.getAll();
  const allDesigns = await ShipDesignsRepo.getAll();
  const designsById = new Map(allDesigns.map((d) => [d.id, d]));
  const enrichedShips = allShips.map((s) => ({ ...s, design: designsById.get(s.design_id) }));
  if (isPlayerBlockadedAtStar(enrichedShips, planet.star_id, playerId, componentConfigs)) return;
  await PlanetsRepo.updateColumn(action.planetId, 'owner_id', playerId);
  await PlanetsRepo.updateColumn(action.planetId, 'population', colonizePop);
  await PlanetsRepo.updateColumn(action.planetId, 'industry', colonizeFactories);
  await ShipsRepo.deleteById(action.shipId);
}

async function applyLandColonists(playerId: number, action: Extract<AiAction, { type: 'landColonists' }>): Promise<void> {
  const planet = await PlanetsRepo.getById(action.planetId);
  if (!planet || planet.owner_id !== playerId) return;
  let popToAdd = 0;
  const shipsToDelete: number[] = [];
  const componentConfigs = await GameConfigRepo.getShipComponents();
  const aiPlayer = await PlayersRepo.getById(playerId);
  const aiTechs = await PlayerTechsRepo.getPlayerTechs(playerId);
  const aiAllTechs = await TechRepo.getAll();
  const aiTechBonuses = computeTechBonuses(aiAllTechs.filter((t) => aiTechs.includes(t.id)));
  const colonyMult = (aiPlayer?.colony_multiplier ?? 1) * (aiTechBonuses['colony_multiplier'] ?? 1);
  for (const shipId of action.shipIds) {
    const ship = await ShipsRepo.getById(shipId);
    if (!ship || ship.owner_id !== playerId) continue;
    if (ship.location_type === 'transit') continue;
    const shipAtStar =
      (ship.location_type === 'star' && ship.location_id === planet.star_id) ||
      (ship.location_type === 'planet' && ship.location_id === action.planetId);
    if (!shipAtStar) continue;
    const design = await ShipDesignsRepo.getById(ship.design_id);
    if (!design) continue;
    const podPop = designColonyPodPop(design, componentConfigs, colonyMult);
    if (podPop <= 0) continue;
    popToAdd += podPop;
    shipsToDelete.push(shipId);
  }
  if (popToAdd <= 0 || shipsToDelete.length === 0) return;
  const newPop = (planet.population ?? 0) + popToAdd;
  const effMaxPop = effectiveMaxPop(planet);
  const clampedPop = Math.min(newPop, effMaxPop);
  await PlanetsRepo.updateColumn(action.planetId, 'population', clampedPop);
  await ShipsRepo.deleteMany(shipsToDelete);
}
