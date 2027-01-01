import { describe, expect, it } from 'vitest';
import { ENVIRONMENTS, PLANET_SIZE_ORDER, PLANET_SPECIAL_MULTIPLIERS } from '@mooo/shared';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

describe('GameConfigRepo canonical ordering', () => {
  it('returns environments, sizes, and specials in generated canonical order', async () => {
    const [environments, sizes, specials] = await Promise.all([
      GameConfigRepo.getPlanetEnvironments(),
      GameConfigRepo.getPlanetSizes(),
      GameConfigRepo.getPlanetSpecials(),
    ]);

    expect(environments.map((row) => row.environment)).toEqual([...ENVIRONMENTS]);
    expect(sizes.map((row) => row.size)).toEqual([...PLANET_SIZE_ORDER]);
    expect(specials.map((row) => row.special)).toEqual(Object.keys(PLANET_SPECIAL_MULTIPLIERS));
  });
});
