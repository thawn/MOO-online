import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { computeShipHP, designTroopShipTroopDeduction } from '@mooo/shared';
import type { Player, ShipComponent, ShipDesign, ShipHullSize } from '@mooo/shared';

export type PlanetContribution = {
  id: number;
  population: number;
  troops: number;
  contribution: number;
};

export type ResourceRule = {
  resource: 'population' | 'troops';
  reserve: number;
  required: (design: ShipDesign) => number;
};

export async function deductShipResource(
  planets: PlanetContribution[],
  resource: 'population' | 'troops',
  amount: number,
  boughtFraction: number,
  reserve: number = 0
): Promise<void> {
  if (amount <= 0) return;
  const totalProduction = planets.reduce((sum, p) => sum + Math.max(0, p.contribution), 0);
  const productionWeights = planets.map((p) => Math.max(0, p.contribution));
  const equalWeights = planets.map(() => 1);
  for (const [portion, weights] of [
    [amount * (1 - boughtFraction), totalProduction > 0 ? productionWeights : equalWeights],
    [amount * boughtFraction, equalWeights],
  ] as const) {
    let remaining = portion;
    while (remaining > Number.EPSILON) {
      const active = planets
        .map((p, i) => (p[resource] - reserve > Number.EPSILON ? i : -1))
        .filter((i) => i >= 0);
      if (active.length === 0) break;
      const totalWeight = active.reduce((sum, i) => sum + weights[i], 0);
      const roundAmount = remaining;
      let deductedThisRound = 0;
      for (const i of active) {
        const share =
          roundAmount * (totalWeight > 0 ? weights[i] / totalWeight : 1 / active.length);
        const available = Math.max(0, planets[i][resource] - reserve);
        const deducted = Math.min(share, available);
        if (deducted < Number.EPSILON) continue;
        planets[i][resource] = Math.max(reserve, planets[i][resource] - deducted);
        deductedThisRound += deducted;
        await PlanetsRepo.updateColumn(planets[i].id, resource, planets[i][resource]);
      }
      if (deductedThisRound < Number.EPSILON) break;
      remaining = Math.max(0, remaining - deductedThisRound);
    }
  }
}

/** Create a ship for a completed design and deduct its ship resources. */
export async function createCompletedShip(
  design: ShipDesign,
  player: Player,
  star: { id: number },
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  resourceRules: ResourceRule[],
  dispatchTarget: number | null,
  attackTargets: string | null,
  planetContributions: PlanetContribution[],
  boughtFraction: number
): Promise<void> {
  const hp = computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs);
  await ShipsRepo.insert({
    name: design.name,
    owner_id: player.id,
    design_id: design.id,
    location_type: dispatchTarget == null ? 'star' : 'transit',
    location_id: star.id,
    dest_star_id: dispatchTarget,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp,
    max_hp: hp,
    is_retreating: false,
    dispatched_this_turn: dispatchTarget == null ? 0 : 1,
    is_blockading: false,
    fleet_id: null,
    attack_targets: attackTargets,
    troops: designTroopShipTroopDeduction(design, componentConfigs),
  });

  for (const rule of resourceRules) {
    await deductShipResource(
      planetContributions,
      rule.resource,
      rule.required(design),
      boughtFraction,
      rule.reserve
    );
  }
}
