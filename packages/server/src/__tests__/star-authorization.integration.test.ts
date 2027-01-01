import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildApp,
  ShipDesignsRepo,
  ShipsRepo,
  StarsRepo,
  seedMinimalGame,
} from './integrationFixtures.js';

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

describe('star presence and sovereign star-field authorization', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
  });

  async function insertShipAtStar(playerId: number, starId: number) {
    const design = (await ShipDesignsRepo.getForPlayer(playerId))[0];
    return ShipsRepo.insert({
      name: `Ship of ${playerId}`,
      owner_id: playerId,
      design_id: design.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
  }

  it('allows a ship at a planetless star to toggle defend-only', async () => {
    const [planetless] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Empty Star',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await insertShipAtStar(1, planetless.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 1, star_id: planetless.id, active: true },
    });
    expect(res.statusCode).toBe(200);
    const star = (await StarsRepo.getAll()).find((s) => s.id === planetless.id);
    expect(star?.defend_only_owners).toContain('1');
  });

  it('rejects sovereign star edits from a non-owner with only ship presence', async () => {
    const [star1] = await StarsRepo.getAll();
    await insertShipAtStar(2, star1.id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 2,
        stars: {
          [star1.id]: { name: 'Hostile Claim', system_focus: 'researchResources' },
        },
      },
    });
    expect(res.statusCode).toBe(403);
    const starAfter = (await StarsRepo.getAll()).find((s) => s.id === star1.id);
    expect(starAfter?.name).toBe(star1.name);
    expect(starAfter?.system_focus).not.toBe('researchResources');
  });

  it('allows owners to edit sovereign fields and occupants to toggle defend-only', async () => {
    const [star1] = await StarsRepo.getAll();
    await insertShipAtStar(2, star1.id);

    const ownerEdit = await app.inject({
      method: 'POST',
      url: '/api/store_user_input',
      payload: {
        currentPlayer: 1,
        stars: {
          [star1.id]: { name: 'Renamed Sol', system_focus: 'researchResources' },
        },
      },
    });
    expect(ownerEdit.statusCode).toBe(200);
    const starAfter = (await StarsRepo.getAll()).find((s) => s.id === star1.id);
    expect(starAfter?.name).toBe('Renamed Sol');
    expect(starAfter?.system_focus).toBe('researchResources');

    const occupantDefendOnly = await app.inject({
      method: 'POST',
      url: '/api/toggle_defend_only',
      payload: { currentPlayer: 2, star_id: star1.id, active: true },
    });
    expect(occupantDefendOnly.statusCode).toBe(200);
    const updated = (await StarsRepo.getAll()).find((s) => s.id === star1.id);
    expect(updated?.defend_only_owners).toContain('2');
  });
});
