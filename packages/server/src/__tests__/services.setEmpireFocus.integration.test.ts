import { describe, it, expect, vi } from 'vitest';

vi.mock('../galaxy/generator.js', () => ({ generateGalaxy: vi.fn() }));

import { PlayersRepo } from './integrationFixtures.js';
import { setEmpireFocus } from '../services/setEmpireFocus.js';

describe('setEmpireFocus service', () => {
  it('sets empire focus for an existing player', async () => {
    await PlayersRepo.createPlayers(1);

    const result = await setEmpireFocus(1, 'military');

    expect(result.ok).toBe(true);
  });

  it('returns failure for non-existent player', async () => {
    const result = await setEmpireFocus(999, 'military');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(404);
      expect(result.message).toContain('999');
    }
  });
});
