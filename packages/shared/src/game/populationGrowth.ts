import {
  MIN_POPULATION,
  POPULATION_GROWTH_LOGISTIC_FLAT_FACTOR,
  POPULATION_GROWTH_LOGISTIC_FACTOR,
  POPULATION_GROWTH_LOGISTIC_THRESHOLD,
  POPULATION_GROWTH_OVER_MAX_DECAY_FLAT,
  POPULATION_GROWTH_OVER_MAX_DECAY_FRACTION,
} from '../config/generatedConstants.js';

/**
 * Calculate population after one turn of growth.
 *
 * Population grows exponentially until the configured logistic threshold,
 * then slows logistically. It is possible to exceed max population by pushing
 * ecology, but growth slows dramatically and population declines back to max.
 * Minimum population is derived from game_config.
 *
 * Ported from PHP Planets::calculate_population_growth().
 */
export function calculatePopulationGrowth(pop: number, growth: number, max_pop: number): number {
  if (pop < max_pop) {
    const new_pop = pop + pop * growth;
    if (new_pop < POPULATION_GROWTH_LOGISTIC_THRESHOLD * max_pop) {
      pop = new_pop;
    } else {
      pop +=
        (max_pop - pop) * growth * POPULATION_GROWTH_LOGISTIC_FACTOR +
        growth * max_pop * POPULATION_GROWTH_LOGISTIC_FLAT_FACTOR;
    }
    if (pop > max_pop) {
      pop = max_pop;
    }
  } else if (pop > max_pop) {
    pop -=
      POPULATION_GROWTH_OVER_MAX_DECAY_FLAT +
      (pop - max_pop) * POPULATION_GROWTH_OVER_MAX_DECAY_FRACTION;
    if (pop < max_pop) {
      pop = max_pop;
    }
  }

  if (pop < MIN_POPULATION) {
    pop = MIN_POPULATION;
  }
  return pop;
}
