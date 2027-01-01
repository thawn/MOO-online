import { computeFTLDriveSlots, getWeaponComponentNames, hullAtLeast } from '@mooo/shared';
import type { ShipDesign } from '@mooo/shared';
import type { AiGameState, CreateShipDesignAction } from '../types.js';
import { isAiStateView, type AiStateView } from '../stateView.js';
import { isOffenseUnlocked } from '../treaties.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';

interface AiShipDesign {
  baseName: string;
  hullSize: string;
  components: string[];
}

/** Default non-combat ship designs the AI should create */
const AI_DESIGNS: AiShipDesign[] = [
  { baseName: 'AI Scout', hullSize: 'small', components: ['ftl_drive'] },
  { baseName: 'AI Colony Ship', hullSize: 'large', components: ['ftl_drive', 'colony_base'] },
  { baseName: 'AI Transport', hullSize: 'small', components: ['ftl_drive', 'colony_pod'] },
  { baseName: 'AI Troop Transport', hullSize: 'small', components: ['ftl_drive', 'troop_pod'] },
];

const WARSHIP_BASE_NAME = 'AI Fighter';

export interface AvailableWeapon {
  name: string;
  attack: number;
  slotCost: number;
  minHullSize: string | null;
  productionCost: number;
}

/** Fallback used when component configs are absent from a minimal state. */
const FALLBACK_WEAPON: AvailableWeapon = {
  name: 'weapon_laser',
  attack: 2,
  slotCost: 2,
  minHullSize: null,
  productionCost: 40,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Check if a component requires a tech that the player hasn't researched */
type DesignInput = AiGameState | AiStateView;

function stateOf(input: DesignInput): AiGameState {
  return isAiStateView(input) ? input.state : input;
}

function canBuildDesign(state: AiGameState, design: AiShipDesign): boolean {
  const compMap = new Map(state.shipComponents.map((c) => [c.name, c]));
  for (const comp of design.components) {
    const compConfig = compMap.get(comp);
    if (!compConfig) continue;
    if (
      compConfig.tech_name &&
      !state.research.researchedTechNames.includes(compConfig.tech_name)
    ) {
      return false;
    }
  }
  return true;
}

/** Pick the highest-attack weapon among researched components. */
export function getBestAvailableWeapon(input: DesignInput): AvailableWeapon {
  const state = stateOf(input);
  const researched = new Set(state.research.researchedTechNames);
  const weapons = state.shipComponents
    .filter((c) => (c.effects?.attack ?? 0) > 0)
    .filter((c) => !c.tech_name || researched.has(c.tech_name))
    .map((c) => ({
      name: c.name,
      attack: c.effects.attack ?? 0,
      slotCost: c.slot_cost,
      minHullSize: c.min_hull_size,
      productionCost: c.production_cost,
    }))
    .sort(
      (a, b) =>
        b.attack - a.attack || a.productionCost - b.productionCost || a.name.localeCompare(b.name)
    );
  return weapons[0] ?? FALLBACK_WEAPON;
}

/** Check whether a design's weapons are all the given weapon. */
export function designUsesOnlyWeapon(
  input: DesignInput,
  design: { components: string[] },
  weaponName: string
): boolean {
  const state = stateOf(input);
  const weapons = getWeaponComponentNames(design.components, state.shipComponents);
  return weapons.length > 0 && weapons.every((w) => w === weaponName);
}

/** Score a design's weapon loadout for build selection. */
export function getDesignWeaponStrength(
  input: DesignInput,
  design: { components: string[] }
): { bestAttack: number; totalAttack: number; weaponCount: number } {
  const state = stateOf(input);
  const compMap = new Map(state.shipComponents.map((c) => [c.name, c]));
  let bestAttack = 0;
  let totalAttack = 0;
  let weaponCount = 0;
  for (const name of getWeaponComponentNames(design.components, state.shipComponents)) {
    const attack = compMap.get(name)?.effects?.attack ?? 0;
    weaponCount++;
    totalAttack += attack;
    bestAttack = Math.max(bestAttack, attack);
  }
  if (weaponCount > 0 && totalAttack === 0) {
    // Minimal test states omit component configs; still rank designs by weapon count.
    totalAttack = weaponCount;
    bestAttack = 1;
  }
  return { bestAttack, totalAttack, weaponCount };
}

function pickWarshipDesign(
  state: AiGameState,
  weapon: AvailableWeapon
): { hullSize: string; components: string[] } {
  const hulls = [...state.hullSizes].sort((a, b) => a.slots - b.slots);
  for (const hull of hulls) {
    if (!hullAtLeast(hull.name, 'small')) continue;
    if (weapon.minHullSize && !hullAtLeast(hull.name, weapon.minHullSize)) continue;
    const ftlSlots = computeFTLDriveSlots(hull.name, state.hullSizes);
    if (hull.slots - ftlSlots < weapon.slotCost) continue;

    let remaining = hull.slots - ftlSlots;
    const components = ['ftl_drive'];
    while (remaining >= weapon.slotCost) {
      components.push(weapon.name);
      remaining -= weapon.slotCost;
    }
    return { hullSize: hull.name, components };
  }

  const hullSize = weapon.minHullSize ?? 'small';
  return { hullSize, components: ['ftl_drive', weapon.name] };
}

function getTakenDesignNames(state: AiGameState): Set<string> {
  const names = new Set<string>();
  for (const design of state.shipDesigns) names.add(design.name.toLowerCase());
  for (const design of state.defaultShipDesigns ?? []) names.add(design.name.toLowerCase());
  for (const name of state.galaxyShipDesignNames ?? []) names.add(name.toLowerCase());
  return names;
}

function getUniqueDesignName(state: AiGameState, baseName: string, taken: Set<string>): string {
  if (!taken.has(baseName.toLowerCase())) {
    taken.add(baseName.toLowerCase());
    return baseName;
  }
  let suffix = 2;
  while (taken.has(`${baseName} ${suffix}`.toLowerCase())) suffix++;
  const name = `${baseName} ${suffix}`;
  taken.add(name.toLowerCase());
  return name;
}

function hasOwnDesignNamedLike(state: AiGameState, baseName: string): boolean {
  const pattern = new RegExp(`^${escapeRegExp(baseName)}(?: \\d+)?$`, 'i');
  return state.shipDesigns.some((d) => pattern.test(d.name.trim()));
}

function hasWarshipWithWeapon(state: AiGameState, weaponName: string): boolean {
  return state.shipDesigns.some((design: ShipDesign) =>
    designUsesOnlyWeapon(state, design, weaponName)
  );
}

/**
 * Create ship designs that the AI needs but doesn't have yet.
 */
export function getCreateDesignActions(
  input: DesignInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): CreateShipDesignAction[] {
  const state = stateOf(input);
  const actions: CreateShipDesignAction[] = [];
  const offenseUnlocked = isOffenseUnlocked(input, config);
  const taken = getTakenDesignNames(state);

  for (const design of AI_DESIGNS) {
    if (hasOwnDesignNamedLike(state, design.baseName)) continue;
    if (!canBuildDesign(state, design)) continue;
    actions.push({
      type: 'createShipDesign',
      name: getUniqueDesignName(state, design.baseName, taken),
      hullSize: design.hullSize,
      components: design.components,
    });
  }

  if (offenseUnlocked) {
    const weapon = getBestAvailableWeapon(state);
    if (!hasWarshipWithWeapon(state, weapon.name)) {
      const warship = pickWarshipDesign(state, weapon);
      actions.push({
        type: 'createShipDesign',
        name: getUniqueDesignName(state, WARSHIP_BASE_NAME, taken),
        hullSize: warship.hullSize,
        components: warship.components,
      });
    }
  }

  return actions;
}
