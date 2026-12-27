import type { StartingShipSpec } from './startingFleets.js';

export const GALAXY_MODES = ['standard', 'combat_arena', 'advanced_empire'] as const;
export type GalaxyMode = (typeof GALAXY_MODES)[number];

export function isGalaxyMode(value: string): value is GalaxyMode {
  return (GALAXY_MODES as readonly string[]).includes(value);
}

export interface AdvancedCruiserDesign {
  name: string;
  hullSize: string;
  components: readonly string[];
}

export interface AdvancedEmpireConfig {
  systemsPerPlayer: number;
  planetSize: string;
  planetEnvironment: string;
  systems: readonly { specials: readonly string[] }[];
  startingStarTypes: readonly string[];
  researchLevel: number;
  startingFleet: readonly StartingShipSpec[];
  cruiserDesign: AdvancedCruiserDesign;
}

export const ADVANCED_CRUISER_DESIGN: AdvancedCruiserDesign = {
  name: 'Advanced Cruiser',
  hullSize: 'large',
  components: [
    'ftl_drive',
    'weapon_plasma',
    'weapon_plasma',
    'weapon_plasma',
    'weapon_plasma',
    'armor_improved',
    'armor_improved',
    'shield_deflector',
  ],
};

export const ADVANCED_STARTING_FLEET: readonly StartingShipSpec[] = [
  { designName: 'Scout', count: 3 },
  { designName: 'Colony Ship', count: 1 },
  { designName: ADVANCED_CRUISER_DESIGN.name, count: 1 },
];

export const ADVANCED_EMPIRE: AdvancedEmpireConfig = {
  systemsPerPlayer: 3,
  planetSize: 'medium',
  planetEnvironment: 'terran',
  systems: [
    { specials: ['none', 'ultra-rich'] },
    { specials: ['inspiring', 'none'] },
    { specials: ['none'] },
  ],
  startingStarTypes: ['yellow', 'orange', 'white'],
  researchLevel: 3,
  startingFleet: ADVANCED_STARTING_FLEET,
  cruiserDesign: ADVANCED_CRUISER_DESIGN,
};
