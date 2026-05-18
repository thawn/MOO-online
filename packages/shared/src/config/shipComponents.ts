/**
 * Static configuration for ship hulls, components, and design validation.
 *
 * These values mirror the seed data in schema.sql and are the single source
 * of truth for constraint checking on both server and client.
 */

import type { HullSizeName, ShipDesign, ComponentEffects } from '../types/ship.js';

// ── Hull sizes ────────────────────────────────────────────────────────────────

export interface HullConfig {
  name: HullSizeName;
  slots: number;
  base_cost: number;
  base_hp: number;
}

export const HULL_CONFIGS: Record<HullSizeName, HullConfig> = {
  tiny:     { name: 'tiny',     slots: 2,  base_cost: 50,   base_hp: 10  },
  small:    { name: 'small',    slots: 4,  base_cost: 100,  base_hp: 20  },
  medium:   { name: 'medium',   slots: 8,  base_cost: 200,  base_hp: 40  },
  large:    { name: 'large',    slots: 16, base_cost: 400,  base_hp: 80  },
  huge:     { name: 'huge',     slots: 32, base_cost: 800,  base_hp: 160 },
  gigantic: { name: 'gigantic', slots: 64, base_cost: 1600, base_hp: 320 },
};

export const HULL_ORDER: HullSizeName[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gigantic'];

/** Returns a numeric rank for a hull size (0 = tiny, 5 = gigantic) */
export function hullRank(hull: string): number {
  return HULL_ORDER.indexOf(hull as HullSizeName);
}

/** Returns true if `actual` hull is at least `minimum` hull size */
export function hullAtLeast(actual: string, minimum: string): boolean {
  return hullRank(actual) >= hullRank(minimum);
}

// ── Components ────────────────────────────────────────────────────────────────

export interface ComponentConfig {
  name: string;
  slot_cost: number;
  production_cost: number;
  min_hull_size: HullSizeName | null;
  effects: ComponentEffects;
}

export const COMPONENT_CONFIGS: Record<string, ComponentConfig> = {
  ftl_drive:     { name: 'ftl_drive',     slot_cost: 2, production_cost: 50,  min_hull_size: 'small',  effects: { ftl: true } },
  colony_base:   { name: 'colony_base',   slot_cost: 6, production_cost: 150, min_hull_size: 'medium', effects: { colonize: true, pop: 0.1, factories: 0.2 } },
  colony_pod:    { name: 'colony_pod',    slot_cost: 2, production_cost: 30,  min_hull_size: 'tiny',   effects: { transport_pop: 0.1 } },
  weapon_laser:  { name: 'weapon_laser',  slot_cost: 2, production_cost: 40,  min_hull_size: null,     effects: { attack: 2 } },
  armor_plating: { name: 'armor_plating', slot_cost: 2, production_cost: 40,  min_hull_size: null,     effects: { hp_bonus: 20 } },
};

// ── Design validation ─────────────────────────────────────────────────────────

export interface DesignValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate a ship design's hull + component combination.
 * Enforces slot limits, min hull size per component, colony_base constraints,
 * and the colony_pod "fills tiny hull" rule.
 */
export function validateShipDesign(hull_size: string, components: string[]): DesignValidationResult {
  const errors: string[] = [];

  const hull = HULL_CONFIGS[hull_size as HullSizeName];
  if (!hull) {
    return { valid: false, errors: [`Unknown hull size: ${hull_size}`] };
  }

  // Check all components exist and meet min hull size
  for (const comp of components) {
    const config = COMPONENT_CONFIGS[comp];
    if (!config) {
      errors.push(`Unknown component: ${comp}`);
      continue;
    }
    if (config.min_hull_size && !hullAtLeast(hull_size, config.min_hull_size)) {
      errors.push(`${comp} requires at least ${config.min_hull_size} hull (got ${hull_size})`);
    }
  }

  // Check total slot usage
  const usedSlots = components.reduce((sum, c) => sum + (COMPONENT_CONFIGS[c]?.slot_cost ?? 0), 0);
  if (usedSlots > hull.slots) {
    errors.push(`Components use ${usedSlots} slots but ${hull_size} hull only has ${hull.slots} slots`);
  }

  // colony_pod on tiny hull: must be the ONLY component (colony_pod fills the hull)
  if (hull_size === 'tiny' && components.includes('colony_pod') && components.length > 1) {
    errors.push('colony_pod fills the entire tiny hull — no other components allowed');
  }

  // colony_base requires FTL drive
  if (components.includes('colony_base') && !components.includes('ftl_drive')) {
    errors.push('colony_base requires ftl_drive');
  }

  return { valid: errors.length === 0, errors };
}

// ── Cost & HP calculation ─────────────────────────────────────────────────────

/**
 * Compute total production cost for a design (hull base_cost + component costs).
 */
export function computeShipCost(hull_size: string, components: string[]): number {
  const hull = HULL_CONFIGS[hull_size as HullSizeName];
  if (!hull) return 0;
  const componentCost = components.reduce((sum, c) => sum + (COMPONENT_CONFIGS[c]?.production_cost ?? 0), 0);
  return hull.base_cost + componentCost;
}

/**
 * Compute max HP for a design (hull base_hp + armor bonuses).
 */
export function computeShipHP(hull_size: string, components: string[]): number {
  const hull = HULL_CONFIGS[hull_size as HullSizeName];
  if (!hull) return 0;
  const armorBonus = components.reduce((sum, c) => sum + (COMPONENT_CONFIGS[c]?.effects.hp_bonus ?? 0), 0);
  return hull.base_hp + armorBonus;
}

/**
 * Compute total attack power for a set of components.
 */
export function computeShipAttack(components: string[]): number {
  return components.reduce((sum, c) => sum + (COMPONENT_CONFIGS[c]?.effects.attack ?? 0), 0);
}

/** Returns true if the design has an FTL drive */
export function designHasFTL(design: ShipDesign): boolean {
  return design.components.includes('ftl_drive');
}

/** Returns true if the design has a colony base */
export function designHasColonyBase(design: ShipDesign): boolean {
  return design.components.includes('colony_base');
}

/** Returns total colony pod population capacity */
export function designColonyPodPop(design: ShipDesign): number {
  const count = design.components.filter((c) => c === 'colony_pod').length;
  return count * (COMPONENT_CONFIGS.colony_pod.effects.transport_pop ?? 0);
}
