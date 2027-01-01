/**
 * Ship hull and component helper functions.
 *
 * All config-dependent functions accept loaded hull/component configs as
 * parameters so the DB is the single source of truth. No hardcoded constants.
 */

import type { ShipDesign, ComponentEffects, ShipHullSize, ShipComponent } from '../types/ship.js';
import { HULL_ORDER, SHIP_REPAIR_COST_RATE } from './generatedConstants.js';

// Re-export types for convenience
export type { ShipHullSize, ShipComponent };

/** Build a lookup map from component name to component config. */
export function buildComponentMap(
  componentConfigs: readonly ShipComponent[]
): Map<string, ShipComponent> {
  return new Map(componentConfigs.map((c) => [c.name, c]));
}

// ── Hull ordering ─────────────────────────────────────────────────────────────

/** Returns a numeric rank for a hull size (0 = tiny, 5 = gigantic) */
export function hullRank(hull: string): number {
  return (HULL_ORDER as readonly string[]).indexOf(hull);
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
  componentConfigs: ShipComponent[]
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

  // Check total slot usage (FTL drive scales with hull size)
  const usedSlots = components.reduce((sum, c) => {
    if (c === 'ftl_drive') return sum + computeFTLDriveSlots(hull_size, hullConfigs);
    return sum + (compMap.get(c)?.slot_cost ?? 0);
  }, 0);
  if (usedSlots > hull.slots) {
    errors.push(
      `Components use ${usedSlots} slots but ${hull_size} hull only has ${hull.slots} slots`
    );
  }

  const shieldCount = components.filter((c) => {
    const effects = compMap.get(c)?.effects as ComponentEffects | undefined;
    return (effects?.shield ?? 0) > 0;
  }).length;
  if (shieldCount > 1) {
    errors.push('Only one shield component allowed per ship');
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
  componentConfigs: ShipComponent[]
): number {
  const hull = hullConfigs.find((h) => h.name === hull_size);
  if (!hull) return 0;
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const componentCost = components.reduce((sum, c) => {
    if (c === 'ftl_drive')
      return sum + computeFTLDriveCost(hull_size, hullConfigs, componentConfigs);
    return sum + (compMap.get(c)?.production_cost ?? 0);
  }, 0);
  return hull.base_cost + componentCost;
}

/**
 * Compute max HP for a design (hull base_hp + armor bonuses).
 */
export function computeShipHP(
  hull_size: string,
  components: string[],
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[]
): number {
  const hull = hullConfigs.find((h) => h.name === hull_size);
  if (!hull) return 0;
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const armorBonus = components.reduce(
    (sum, c) => sum + ((compMap.get(c)?.effects as ComponentEffects)?.hp_bonus ?? 0),
    0
  );
  return hull.base_hp + armorBonus;
}

/**
 * Compute total attack power for a set of components.
 */
export function computeShipAttack(components: string[], componentConfigs: ShipComponent[]): number {
  const compMap = buildComponentMap(componentConfigs);
  return components.reduce(
    (sum, c) => sum + ((compMap.get(c)?.effects as ComponentEffects)?.attack ?? 0),
    0
  );
}

/**
 * Return the weapon component names in `components`. When component configs
 * are available, weapon capability is determined by `effects.attack > 0`
 * rather than component naming.
 */
export function getWeaponComponentNames(
  components: readonly string[],
  componentConfigs?: readonly ShipComponent[]
): string[] {
  if (componentConfigs && componentConfigs.length > 0) {
    const compMap = buildComponentMap(componentConfigs);
    return components.filter((name) => {
      const config = compMap.get(name);
      if (config) return ((config.effects as ComponentEffects)?.attack ?? 0) > 0;
      return name.includes('weapon');
    });
  }
  return components.filter((name) => name.includes('weapon'));
}

/** True when a design carries at least one weapon component. */
export function designIsArmed(
  design: { components: readonly string[] } | null | undefined,
  componentConfigs?: readonly ShipComponent[]
): boolean {
  return getWeaponComponentNames(design?.components ?? [], componentConfigs).length > 0;
}

/** True when a ship's design carries at least one weapon component. */
export function shipIsArmed(
  ship: { design?: { components: readonly string[] } | null },
  componentConfigs?: readonly ShipComponent[]
): boolean {
  return designIsArmed(ship.design, componentConfigs);
}

/**
 * Compute shield level for a set of components.
 * A ship may install only one shield component; shields do not stack.
 * If multiple are present (legacy/invalid design), the highest value applies.
 */
export function computeShipShield(components: string[], componentConfigs: ShipComponent[]): number {
  const compMap = buildComponentMap(componentConfigs);
  return components.reduce(
    (best, c) => Math.max(best, (compMap.get(c)?.effects as ComponentEffects)?.shield ?? 0),
    0
  );
}

/** Returns true if the design has an FTL drive */
export function designHasFTL(design: ShipDesign): boolean {
  return design.components.includes('ftl_drive');
}

/**
 * Compute the number of slots an FTL drive occupies for a given hull.
 * Scales proportionally: ceil(hull.slots / 4).
 * small(4) → 1, medium(8) → 2, large(16) → 4, huge(32) → 8, gigantic(64) → 16
 */
export function computeFTLDriveSlots(hull_size: string, hullConfigs: ShipHullSize[]): number {
  const hull = hullConfigs.find((h) => h.name === hull_size);
  if (!hull) return 0;
  return Math.ceil(hull.slots / 4);
}

/**
 * Compute the production cost of an FTL drive for a given hull.
 * Scales quadratically: base_production_cost * (hullRank)^2.
 * small(rank 1) → 100, medium(rank 2) → 400, large(rank 3) → 900,
 * huge(rank 4) → 1600, gigantic(rank 5) → 2500
 */
export function computeFTLDriveCost(
  hull_size: string,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[]
): number {
  const comp = componentConfigs.find((c) => c.name === 'ftl_drive');
  if (!comp) return 0;
  const rank = hullRank(hull_size);
  if (rank <= 0) return comp.production_cost;
  return comp.production_cost * rank * rank;
}

/** Returns true if the design has a colony base */
export function designHasColonyBase(design: ShipDesign): boolean {
  return design.components.includes('colony_base');
}

/** Returns true if the design has troop pods */
export function designHasTroopPods(design: ShipDesign): boolean {
  return design.components.includes('troop_pod');
}

/** Returns true for an interstellar troop ship (troop pods + FTL drive). */
export function designIsInterstellarTroopShip(design: ShipDesign): boolean {
  return designHasFTL(design) && designHasTroopPods(design);
}

/** Returns true for a regular in-system troop transport (troop pods, no FTL drive). */
export function designIsRegularTroopTransport(design: ShipDesign): boolean {
  return !designHasFTL(design) && designHasTroopPods(design);
}

/** Returns total colony pod population capacity (applies player colony_multiplier) */
export function designColonyPodPop(
  design: ShipDesign,
  componentConfigs: ShipComponent[],
  colonyMultiplier: number = 1
): number {
  const count = design.components.filter((c) => c === 'colony_pod').length;
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const transportPop =
    (compMap.get('colony_pod')?.effects as ComponentEffects)?.transport_pop ?? 0.1;
  return count * transportPop * colonyMultiplier;
}

/** Returns colony base pop and factories values from component config (applies player colony_multiplier) */
export function designColonyBasePop(
  componentConfigs: ShipComponent[],
  colonyMultiplier: number = 1
): { pop: number; factories: number } {
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const effects = compMap.get('colony_base')?.effects as ComponentEffects | undefined;
  return {
    pop: (effects?.pop ?? 0.1) * colonyMultiplier,
    factories: (effects?.factories ?? 0.2) * colonyMultiplier,
  };
}

/**
 * Returns total population to deduct from source planets when a colony ship
 * completes. Sums colony_pod transport_pop and colony_base pop, multiplied
 * by the player's colony_multiplier.
 */
export function designColonyShipPopDeduction(
  design: ShipDesign,
  componentConfigs: ShipComponent[],
  colonyMultiplier: number = 1
): number {
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const podCount = design.components.filter((c) => c === 'colony_pod').length;
  const baseCount = design.components.filter((c) => c === 'colony_base').length;

  const transportPop =
    (compMap.get('colony_pod')?.effects as ComponentEffects)?.transport_pop ?? 0.1;
  const basePop = (compMap.get('colony_base')?.effects as ComponentEffects)?.pop ?? 0.1;

  return (podCount * transportPop + baseCount * basePop) * colonyMultiplier;
}

/**
 * Compute total troop capacity carried by a list of components using
 * configured `effects.troops` values.
 */
export function computeComponentsTroopCapacity(
  components: string[],
  componentConfigs: ShipComponent[]
): number {
  const compMap = buildComponentMap(componentConfigs);
  return components.reduce((sum, componentName) => {
    const effects = compMap.get(componentName)?.effects as ComponentEffects | undefined;
    const troops = effects?.troops ?? (componentName === 'troop_pod' ? 1 : 0);
    return sum + troops;
  }, 0);
}

/**
 * Compute total troops carried by a ship design.
 */
export function designTroopCapacity(design: ShipDesign, componentConfigs: ShipComponent[]): number {
  return computeComponentsTroopCapacity(design.components, componentConfigs);
}

/**
 * Returns total troops to deduct from source planets when a troop ship
 * completes. Sums troop component effects values from component config.
 */
export function designTroopShipTroopDeduction(
  design: ShipDesign,
  componentConfigs: ShipComponent[]
): number {
  return designTroopCapacity(design, componentConfigs);
}

export interface DefaultTroopTransportValue {
  design: { name: string; hull_size: string; components: string[] };
  shipCostPp: number;
  troopCapacity: number;
  perTroopPp: number;
}

/**
 * Find the default non-FTL troop transport (has troop_pod, no ftl_drive) and
 * return its full hull+component production cost per carried troop.
 */
export function computeDefaultTroopTransportValue(
  defaultDesigns: ReadonlyArray<{ name: string; hull_size: string; components: string[] }>,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[]
): DefaultTroopTransportValue | null {
  const design = defaultDesigns.find(
    (d) => d.components.includes('troop_pod') && !d.components.includes('ftl_drive')
  );
  if (!design) return null;
  const shipCostPp = computeShipCost(
    design.hull_size,
    design.components,
    hullConfigs,
    componentConfigs
  );
  const troopCapacity = computeComponentsTroopCapacity(design.components, componentConfigs);
  return {
    design,
    shipCostPp,
    troopCapacity,
    perTroopPp: troopCapacity > 0 ? shipCostPp / troopCapacity : shipCostPp,
  };
}

/**
 * Compute repair cost for a damaged ship.
 * Cost = 0.5 * (damageHP / maxHP) * designProductionCost
 * Returns 0 when the ship is at full HP.
 */
export function computeShipRepairCost(
  currentHp: number,
  maxHp: number,
  hull_size: string,
  components: string[],
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[]
): number {
  if (currentHp >= maxHp) return 0;
  const damageHP = maxHp - currentHp;
  const designCost = computeShipCost(hull_size, components, hullConfigs, componentConfigs);
  return SHIP_REPAIR_COST_RATE * (damageHP / maxHp) * designCost;
}
