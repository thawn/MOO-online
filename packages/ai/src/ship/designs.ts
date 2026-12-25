import type { AiGameState, CreateShipDesignAction } from '../types.js';
import { designExists } from '../scoring.js';
import { isOffenseUnlocked } from '../treaties.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';

interface AiShipDesign {
  name: string;
  hullSize: string;
  components: string[];
}

/** Default ship designs the AI should create */
const AI_DESIGNS: AiShipDesign[] = [
  { name: 'AI Scout', hullSize: 'small', components: ['ftl_drive'] },
  { name: 'AI Colony Ship', hullSize: 'large', components: ['ftl_drive', 'colony_base'] },
  { name: 'AI Fighter', hullSize: 'small', components: ['ftl_drive', 'weapon_laser'] },
  { name: 'AI Transport', hullSize: 'small', components: ['ftl_drive', 'colony_pod'] },
  { name: 'AI Troop Transport', hullSize: 'small', components: ['ftl_drive', 'troop_pod'] },
];

/** Check if a component requires a tech that the player hasn't researched */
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

/**
 * Create ship designs that the AI needs but doesn't have yet.
 */
export function getCreateDesignActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): CreateShipDesignAction[] {
  const actions: CreateShipDesignAction[] = [];
  const offenseUnlocked = isOffenseUnlocked(state, config);

  for (const design of AI_DESIGNS) {
    if (designExists(state, design.name)) continue;
    if (!canBuildDesign(state, design)) continue;
    if (!offenseUnlocked && design.components.some((c) => c.includes('weapon'))) continue;
    actions.push({
      type: 'createShipDesign',
      name: design.name,
      hullSize: design.hullSize,
      components: design.components,
    });
  }

  return actions;
}
