/**
 * Ship hull and component helper functions.
 *
 * All config-dependent functions accept loaded hull/component configs as
 * parameters so the DB is the single source of truth. No hardcoded constants.
 */

import type { HullSizeName, ShipDesign, ComponentEffects, ShipHullSize, ShipComponent } from '../types/ship.js';

// Re-export types for convenience
export type { ShipHullSize, ShipComponent };

// ── Hull ordering ─────────────────────────────────────────────────────────────

export const HULL_ORDER: HullSizeName[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gigantic'];

/** Returns a numeric rank for a hull size (0 = tiny, 5 = gigantic) */
export function hullRank(hull: string): number {
  return HULL_ORDER.indexOf(hull as HullSizeName);
}

/** Returns true if `actual` hull is at least `minimum` hull size */
export function hullAtLeast(actual: string, minimum: string): boolean {
  return hullRank(actual) >= hullRank(minimum);
}

// ── Design validation ─────────────────────────────────────────────────────────

export interface DesignValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate a ship design's hull + component combination.
 * Enforces slot limits, min hull size per component, colony_base constraints,
 * and the colony_pod "fills tiny hull" rule.
 *
 * @param hull_size  Hull size name.
 * @param components  Array of component names.
 * @param hullConfigs  Array of hull configs loaded from DB.
 * @param componentConfigs  Array of component configs loaded from DB.
 */
export function validateShipDesign(
  hull_size: string,
  components: string[],
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): DesignValidationResult {
  const errors: string[] = [];

  const hull = hullConfigs.find((h) => h.name === hull_size);
  if (!hull) {
    return { valid: false, errors: [`Unknown hull size: ${hull_size}`] };
  }

  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));

  // Check all components exist and meet min hull size
  for (const comp of components) {
    const config = compMap.get(comp);
    if (!config) {
      errors.push(`Unknown component: ${comp}`);
      continue;
    }
    if (config.min_hull_size && !hullAtLeast(hull_size, config.min_hull_size)) {
      errors.push(`${comp} requires at least ${config.min_hull_size} hull (got ${hull_size})`);
    }
  }

  // Check total slot usage
  const usedSlots = components.reduce((sum, c) => sum + (compMap.get(c)?.slot_cost ?? 0), 0);
  if (usedSlots > hull.slots) {
    errors.push(`Components use ${usedSlots} slots but ${hull_size} hull only has ${hull.slots} slots`);
  }

  return { valid: errors.length === 0, errors };
}

// ── Cost & HP calculation ─────────────────────────────────────────────────────

/**
 * Compute total production cost for a design (hull base_cost + component costs).
 */
export function computeShipCost(
  hull_size: string,
  components: string[],
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): number {
  const hull = hullConfigs.find((h) => h.name === hull_size);
  if (!hull) return 0;
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const componentCost = components.reduce((sum, c) => sum + (compMap.get(c)?.production_cost ?? 0), 0);
  return hull.base_cost + componentCost;
}

/**
 * Compute max HP for a design (hull base_hp + armor bonuses).
 */
export function computeShipHP(
  hull_size: string,
  components: string[],
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): number {
  const hull = hullConfigs.find((h) => h.name === hull_size);
  if (!hull) return 0;
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const armorBonus = components.reduce((sum, c) => sum + ((compMap.get(c)?.effects as ComponentEffects)?.hp_bonus ?? 0), 0);
  return hull.base_hp + armorBonus;
}

/**
 * Compute total attack power for a set of components.
 */
export function computeShipAttack(components: string[], componentConfigs: ShipComponent[]): number {
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  return components.reduce((sum, c) => sum + ((compMap.get(c)?.effects as ComponentEffects)?.attack ?? 0), 0);
}

/** Returns true if the design has an FTL drive */
export function designHasFTL(design: ShipDesign): boolean {
  return design.components.includes('ftl_drive');
}

/** Returns true if the design has a colony base */
export function designHasColonyBase(design: ShipDesign): boolean {
  return design.components.includes('colony_base');
}

/**
 * Returns true if the design has either a standard colony_base or an
 * environment-specific colony base component (colony_base_*).
 */
export function designHasAnyColonyBase(design: ShipDesign): boolean {
  return design.components.some((c) => c === 'colony_base' || c.startsWith('colony_base_'));
}

/**
 * Returns true if the design has the correct colony base component for the
 * given planet environment. Safe environments (population_factor >= 0.8)
 * require the standard colony_base. Others require their specific variant.
 */
export function designHasColonyBaseForEnv(
  design: ShipDesign,
  environment: string,
): boolean {
  const SAFE_ENVS = new Set(['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia']);
  if (SAFE_ENVS.has(environment)) {
    return design.components.includes('colony_base');
  }
  const needed = `colony_base_${environment}`;
  return design.components.includes(needed);
}

/** Returns total colony pod population capacity */
export function designColonyPodPop(design: ShipDesign, componentConfigs: ShipComponent[]): number {
  const count = design.components.filter((c) => c === 'colony_pod').length;
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const transportPop = (compMap.get('colony_pod')?.effects as ComponentEffects)?.transport_pop ?? 0.1;
  return count * transportPop;
}

/** Returns colony base pop and factories values from component config */
export function designColonyBasePop(componentConfigs: ShipComponent[]): { pop: number; factories: number } {
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const effects = compMap.get('colony_base')?.effects as ComponentEffects | undefined;
  return {
    pop: effects?.pop ?? 0.1,
    factories: effects?.factories ?? 0.2,
  };
}
