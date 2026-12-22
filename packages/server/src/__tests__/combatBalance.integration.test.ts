/**
 * Balance regression tests for ship weapon vs shield progression.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import {
  computeDefenseStats,
  resolveLocationCombatWithDefense,
  type ComponentEffects,
  type Ship,
  type ShipDesign,
} from '@mooo/shared';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

describe('ship combat tech balance', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool.close();
  });

  it('keeps attack / shield ratio at least 2 at every defense research level', async () => {
    const components = await GameConfigRepo.getShipComponents();
    const techs = await TechRepo.getAll();
    const techByName = new Map(techs.map((t) => [t.name, t]));

    const isAvailable = (techName: string | null, level: number): boolean => {
      if (techName == null) return true;
      const tech = techByName.get(techName);
      return tech != null && tech.category === 'defense' && tech.level <= level;
    };

    const maxShieldLevel = Math.max(
      ...techs.filter((t) => t.category === 'defense').map((t) => t.level)
    );

    for (let level = 1; level <= maxShieldLevel; level++) {
      let bestAttack = 0;
      let bestShield = 0;

      for (const comp of components) {
        if (!isAvailable(comp.tech_name, level)) continue;
        const effects = comp.effects as ComponentEffects;
        bestAttack = Math.max(bestAttack, effects.attack ?? 0);
        bestShield = Math.max(bestShield, effects.shield ?? 0);
      }

      expect(bestShield, `level ${level} should have a shield available`).toBeGreaterThan(0);
      expect(
        bestAttack / bestShield,
        `level ${level}: attack ${bestAttack} / shield ${bestShield}`
      ).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps high-defense planetary defense penetrable at maximum tech', async () => {
    const components = await GameConfigRepo.getShipComponents();
    const hulls = await GameConfigRepo.getHullSizes();
    const techs = await TechRepo.getAll();
    const defenseTechNames = techs.filter((t) => t.category === 'defense').map((t) => t.name);

    const stats = computeDefenseStats(hulls, components, defenseTechNames);
    const bestAttack = Math.max(
      ...components.map((c) => (c.effects as ComponentEffects).attack ?? 0)
    );
    const bestShield = Math.max(
      ...components.map((c) => (c.effects as ComponentEffects).shield ?? 0)
    );

    expect(stats.shield).toBe(bestShield);
    expect(stats.shield).toBeLessThan(bestAttack);

    const attackerComponents = Array.from({ length: 4 }, () => 'weapon_antimatter').concat(
      'shield_quantum'
    );
    const design: ShipDesign = {
      id: 1,
      name: 'Max Tech Attacker',
      hull_size: 'huge',
      components: attackerComponents,
      owner_id: 1,
    };
    const makeAttacker = (id: number): Ship => ({
      id,
      owner_id: 1,
      design_id: 1,
      name: `Attacker ${id}`,
      location_type: 'star',
      location_id: 1,
      star_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 10000,
      max_hp: 10000,
      is_retreating: false,
      is_stand_down: false,
      is_blockading: false,
      fleet_id: null,
      dispatched_this_turn: 0,
      design,
    });
    const attackers = Array.from({ length: 10 }, (_, i) => makeAttacker(i + 1));

    const { defenseRemaining, battles } = resolveLocationCombatWithDefense(
      attackers,
      components,
      hulls,
      'Test Star',
      1,
      [{ planetId: 5, planetName: 'Fortress', ownerId: 2, defense: 5 }],
      {},
      {},
      () => 0.5,
      new Map([[2, defenseTechNames]])
    );

    expect(battles).toHaveLength(1);
    expect(defenseRemaining[5]).toBeLessThan(5);
  });
});
