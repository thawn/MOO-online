import type { Ship, ShipBuildQueueItem } from '@mooo/shared';
import type { AiGameState, BuildShipAction } from '../types.js';
import { getShipStarId } from '../stateView.js';

export interface InventoryQueuedItem {
  starId: number;
  item: ShipBuildQueueItem;
}

export interface InventoryEmittedBuild {
  starId: number;
  designId: number;
}

type ShipPredicate = (ship: Ship, starId: number | null) => boolean;
type QueuePredicate = (item: ShipBuildQueueItem, starId: number) => boolean;

/**
 * Projected ship inventory for one planning turn. Tracks active ships,
 * inbound transit ships, queued build items, and ships already emitted as
 * build actions this turn so strategy categories do not double-count them.
 */
export class ShipInventory {
  readonly active: Ship[];
  readonly inbound: Ship[];
  readonly queued: InventoryQueuedItem[];
  private readonly emitted: InventoryEmittedBuild[] = [];
  private readonly consumedShipIds = new Set<number>();

  constructor(private readonly state: AiGameState) {
    this.active = state.ships.filter((ship) => ship.location_type !== 'transit');
    this.inbound = state.ships.filter((ship) => ship.location_type === 'transit');
    this.queued = [];
    for (const [starIdRaw, queue] of Object.entries(state.shipBuildQueues ?? {})) {
      const starId = Number(starIdRaw);
      for (const item of queue) this.queued.push({ starId, item });
    }
  }

  /** Count active ships matching a predicate, optionally excluding consumed/converted ships. */
  countActive(predicate: ShipPredicate = () => true): number {
    let count = 0;
    for (const ship of this.active) {
      if (this.consumedShipIds.has(ship.id)) continue;
      if (predicate(ship, getShipStarId(this.state, ship))) count++;
    }
    return count;
  }

  countInbound(predicate: ShipPredicate = () => true): number {
    let count = 0;
    for (const ship of this.inbound) {
      if (this.consumedShipIds.has(ship.id)) continue;
      if (predicate(ship, ship.dest_star_id ?? null)) count++;
    }
    return count;
  }

  countAllShips(predicate: ShipPredicate = () => true): number {
    return this.countActive(predicate) + this.countInbound(predicate);
  }

  countQueued(predicate: QueuePredicate = () => true): number {
    let count = 0;
    for (const entry of this.queued) {
      if (predicate(entry.item, entry.starId)) count++;
    }
    return count;
  }

  countEmitted(designIds: ReadonlySet<number> | number, starId?: number): number {
    const ids = typeof designIds === 'number' ? new Set([designIds]) : designIds;
    let count = 0;
    for (const build of this.emitted) {
      if (!ids.has(build.designId)) continue;
      if (starId !== undefined && build.starId !== starId) continue;
      count++;
    }
    return count;
  }

  /** Total ships already present or planned for the given design IDs. */
  countProjected(designIds: ReadonlySet<number>, includeInbound = true): number {
    const byDesign = (ship: Ship) => ship.design?.id != null && designIds.has(ship.design.id);
    const active = this.countActive((ship) => byDesign(ship));
    const inbound = includeInbound ? this.countInbound((ship) => byDesign(ship)) : 0;
    const queued = this.countQueued((item) => designIds.has(item.design_id));
    return active + inbound + queued + this.countEmitted(designIds);
  }

  /** Record a build action emitted this turn so later categories see it. */
  recordBuild(action: BuildShipAction): void {
    this.emitted.push({ starId: action.starId, designId: action.designId });
  }

  /** Mark a ship as consumed by a colonize/transfer/land action this turn. */
  recordShipConsumed(shipId: number): void {
    this.consumedShipIds.add(shipId);
  }

  isConsumed(shipId: number): boolean {
    return this.consumedShipIds.has(shipId);
  }

  consumedShipIdsView(): ReadonlySet<number> {
    return this.consumedShipIds;
  }
}

export function createShipInventory(state: AiGameState): ShipInventory {
  return new ShipInventory(state);
}
