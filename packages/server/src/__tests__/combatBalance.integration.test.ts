/**
 * Balance regression tests for ship weapon vs shield progression.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import type { ComponentEffects } from '@mooo/shared';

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
});
