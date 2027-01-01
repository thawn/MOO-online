import { describe, expect, it } from 'vitest';
import { ShipInventory } from '../ship/inventory.js';
import type { AiGameState, BuildShipAction } from '../types.js';

function makeState(): AiGameState {
  return {
    ships: [
      {
        id: 1,
        owner_id: 1,
        location_type: 'star',
        location_id: 1,
        design: { id: 10, components: ['ftl_drive'] },
        fleet_id: null,
      },
      {
        id: 2,
        owner_id: 1,
        location_type: 'transit',
        location_id: 1,
        dest_star_id: 2,
        design: { id: 10, components: ['ftl_drive'] },
        fleet_id: null,
      },
    ],
    shipBuildQueues: {
      '1': [{ id: 1, design_id: 10, star_id: 1 }],
    },
  } as unknown as AiGameState;
}

describe('ShipInventory', () => {
  it('tracks active, inbound, queued, and emitted ships in one projection', () => {
    const inventory = new ShipInventory(makeState());
    const designIds = new Set([10]);
    expect(inventory.countActive()).toBe(1);
    expect(inventory.countInbound()).toBe(1);
    expect(inventory.countQueued()).toBe(1);
    expect(inventory.countProjected(designIds)).toBe(3);

    const emitted: BuildShipAction = { type: 'buildShip', starId: 1, designId: 10 };
    inventory.recordBuild(emitted);
    expect(inventory.countProjected(designIds)).toBe(4);
    expect(inventory.countEmitted(10)).toBe(1);
    expect(inventory.countEmitted(10, 1)).toBe(1);
    expect(inventory.countEmitted(10, 2)).toBe(0);
  });

  it('excludes consumed ships from projected counts', () => {
    const inventory = new ShipInventory(makeState());
    inventory.recordShipConsumed(1);
    expect(inventory.countActive()).toBe(0);
    expect(inventory.countInbound()).toBe(1);
    expect(inventory.isConsumed(1)).toBe(true);
  });
});
