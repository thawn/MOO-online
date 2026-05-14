/**
 * Calculate population after one turn of growth.
 *
 * Population grows exponentially until ~90% of max, then slows logistically.
 * If population exceeds max (e.g. planet became less hospitable) it declines.
 * Minimum population is always 0.1.
 *
 * Ported from PHP Planets::calculate_population_growth().
 */
export function calculatePopulationGrowth(
  pop: number,
  growth: number,
  max_pop: number,
): number {
  if (pop < max_pop) {
    const new_pop = pop + pop * growth;
    if (new_pop < 0.8 * max_pop) {
      pop = new_pop;
    } else {
      pop += (max_pop - pop) * growth * 3 + (growth * max_pop) / 10;
    }
    if (pop > max_pop) {
      pop = max_pop;
    }
  } else if (pop > max_pop) {
    pop -= 0.05 + (pop - max_pop) / 2;
    if (pop < max_pop) {
      pop = max_pop;
    }
  }

  if (pop < 0.1) {
    pop = 0.1;
  }
  return pop;
}
