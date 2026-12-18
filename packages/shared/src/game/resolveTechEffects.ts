import type { Tech } from '../types/tech.js';
import { formatKpc } from '../config/galaxyScale.js';

export interface SpeciesBaseValues {
  detectionRange: number;
  shipDetectionRange: number;
}

/**
 * Resolve placeholder tokens in tech effect strings to kpc values.
 * Handles: {{range}}, {{speed}}, {{detection}}, {{ship_detection}}.
 */
export function resolveTechEffects(
  techs: Tech[],
  galaxyScale: number,
  speciesBase: SpeciesBaseValues
): Tech[] {
  return techs.map((tech) => {
    if (!tech.effect.includes('{{')) return tech;

    let resolved = tech.effect;
    const val = tech.target_value ? parseFloat(tech.target_value) : 0;

    if (tech.operation === 'set' && tech.target_column === 'max_ship_range') {
      resolved = resolved.replace(/\{\{range\}\}/g, formatKpc(val, galaxyScale));
    } else if (tech.operation === 'set' && tech.target_column === 'ftl_speed') {
      resolved = resolved.replace(/\{\{speed\}\}/g, formatKpc(val, galaxyScale));
    } else if (tech.operation === 'set' && tech.target_column === 'detection_range') {
      resolved = resolved.replace(/\{\{detection\}\}/g, formatKpc(val, galaxyScale));
    } else if (tech.operation === 'set' && tech.target_column === 'ship_detection_range') {
      resolved = resolved.replace(/\{\{ship_detection\}\}/g, formatKpc(val, galaxyScale));
    } else if (tech.operation === 'multiply' && tech.target_column === 'detection_range') {
      resolved = resolved.replace(
        /\{\{detection\}\}/g,
        formatKpc(speciesBase.detectionRange * val, galaxyScale)
      );
    } else if (tech.operation === 'multiply' && tech.target_column === 'ship_detection_range') {
      resolved = resolved.replace(
        /\{\{ship_detection\}\}/g,
        formatKpc(speciesBase.shipDetectionRange * val, galaxyScale)
      );
    }

    return { ...tech, effect: resolved };
  });
}
