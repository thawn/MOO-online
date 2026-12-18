import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import type { Planet, Ship, ShipDesign, Star } from '@mooo/shared';

export interface EnrichedShip extends Ship {
  design?: ShipDesign;
  star_id?: number | null;
}

export interface ShipViewContext {
  ships: Ship[];
  designs: ShipDesign[];
  designsById: Map<number, ShipDesign>;
  planetsById: Map<number, Planet>;
  starsById: Map<number, Star>;
}

export function resolveShipStarId(ship: Ship, planetsById: Map<number, Planet>): number | null {
  if (ship.location_type === 'planet') {
    return planetsById.get(ship.location_id)?.star_id ?? null;
  }
  if (ship.location_type === 'star') return ship.location_id;
  return null;
}

export function enrichShips(
  ships: Ship[],
  designsById: Map<number, ShipDesign>,
  planetsById: Map<number, Planet>,
  options: { starsById?: Map<number, Star>; playerId?: number } = {}
): EnrichedShip[] {
  return ships.map((ship) => {
    const starId = resolveShipStarId(ship, planetsById);
    const shipWithDesign: EnrichedShip = {
      ...ship,
      design: designsById.get(ship.design_id),
      star_id: starId,
      is_stand_down: false,
    };

    if (options.playerId != null && options.starsById && starId != null) {
      const star = options.starsById.get(starId);
      if (star?.defend_only_owners) {
        const defendOnlySet = new Set(
          star.defend_only_owners.split(',').filter(Boolean).map(Number)
        );
        shipWithDesign.is_stand_down = defendOnlySet.has(options.playerId);
      }
    }
    return shipWithDesign;
  });
}

export async function loadShipViewContext(): Promise<ShipViewContext> {
  const [ships, designs, planets, stars] = await Promise.all([
    ShipsRepo.getAll(),
    ShipDesignsRepo.getAll(),
    PlanetsRepo.getAll(),
    StarsRepo.getAll(),
  ]);

  return {
    ships,
    designs,
    designsById: new Map(designs.map((d) => [d.id, d])),
    planetsById: new Map(planets.map((p) => [p.id, p])),
    starsById: new Map(stars.map((s) => [s.id, s])),
  };
}

export async function loadShipsWithDesigns(playerId?: number): Promise<{
  ships: EnrichedShip[];
  designsById: Map<number, ShipDesign>;
  planetsById: Map<number, Planet>;
  starsById: Map<number, Star>;
}> {
  const context = await loadShipViewContext();
  return {
    ships: enrichShips(context.ships, context.designsById, context.planetsById, {
      starsById: context.starsById,
      playerId,
    }),
    designsById: context.designsById,
    planetsById: context.planetsById,
    starsById: context.starsById,
  };
}
