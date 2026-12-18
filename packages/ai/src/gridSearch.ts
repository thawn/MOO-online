/** Slider percentages for one candidate planet allocation. */
export interface SliderAllocation {
  ship: number;
  defense: number;
  industry: number;
  eco: number;
  research: number;
}

export interface SliderGridOptions {
  ecoBase: number;
  ecoMax: number;
  /** When true, distributes remaining points across industry too. */
  includeIndustry: boolean;
}

/**
 * Iterate over candidate slider allocations that sum to 100 using the AI's
 * coarse 5-step grid search.
 */
export function forEachSliderAllocation(
  { ecoBase, ecoMax, includeIndustry }: SliderGridOptions,
  visit: (allocation: SliderAllocation) => void
): void {
  const steps = 10;

  for (let eco = ecoBase; eco <= ecoMax; eco += 5) {
    const remaining = 100 - eco;

    if (includeIndustry) {
      for (
        let industry = 0;
        industry <= remaining;
        industry += Math.max(5, Math.floor(remaining / steps))
      ) {
        const afterIndustry = remaining - industry;
        for (
          let defense = 0;
          defense <= afterIndustry;
          defense += Math.max(5, Math.floor(afterIndustry / steps))
        ) {
          const afterDefense = afterIndustry - defense;
          for (
            let ship = 0;
            ship <= afterDefense;
            ship += Math.max(5, Math.floor(afterDefense / steps))
          ) {
            const research = afterDefense - ship;
            visit({ ship, defense, industry, eco, research });
          }
        }
      }
    } else {
      for (
        let defense = 0;
        defense <= remaining;
        defense += Math.max(5, Math.floor(remaining / steps))
      ) {
        const afterDefense = remaining - defense;
        for (
          let ship = 0;
          ship <= afterDefense;
          ship += Math.max(5, Math.floor(afterDefense / steps))
        ) {
          const research = afterDefense - ship;
          visit({ ship, defense, industry: 0, eco, research });
        }
      }
    }
  }
}
