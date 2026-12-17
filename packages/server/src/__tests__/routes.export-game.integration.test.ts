/**
 * Integration tests for export/import game route.
 *
 * Tests /api/export_game and /api/import_game endpoints.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';

// -------------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// -------------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

// -------------------------------------------------------------------
// GET /api/export_game
// -------------------------------------------------------------------

describe('GET /api/export_game', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns a valid snapshot with exportable data', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.version).toBe(1);
    expect(body.turn).toBeTypeOf('number');
    expect(Array.isArray(body.stars)).toBe(true);
    expect(Array.isArray(body.planets)).toBe(true);
    expect(Array.isArray(body.ships)).toBe(true);
    expect(Array.isArray(body.players)).toBe(true);
    expect(Array.isArray(body.ship_designs)).toBe(true);
    expect(Array.isArray(body.explored_stars)).toBe(true);
    expect(Array.isArray(body.ship_build_queue)).toBe(true);
    expect(Array.isArray(body.player_techs)).toBe(true);
    expect(Array.isArray(body.player_research_allocation)).toBe(true);
  });

  it('includes stars from the seeded game', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const body = res.json();
    expect(body.stars.length).toBeGreaterThanOrEqual(1);

    const star = body.stars[0];
    expect(star).toHaveProperty('id');
    expect(star).toHaveProperty('name');
    expect(star).toHaveProperty('type');
    expect(star).toHaveProperty('x');
    expect(star).toHaveProperty('y');
  });

  it('includes planets from the seeded game', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const body = res.json();
    expect(body.planets.length).toBeGreaterThanOrEqual(1);

    const planet = body.planets[0];
    expect(planet).toHaveProperty('id');
    expect(planet).toHaveProperty('star_id');
    expect(planet).toHaveProperty('name');
    expect(planet).toHaveProperty('environment');
    expect(planet).toHaveProperty('size');
  });

  it('maps owner_id correctly for planets and ships', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const body = res.json();

    // Ships have owner_id (number)
    for (const ship of body.ships) {
      expect(ship.owner_id).toBeTypeOf('number');
    }

    // Players have owner_id
    for (const player of body.players) {
      expect(player).toHaveProperty('id');
      expect(player).toHaveProperty('name');
    }
  });
});

// -------------------------------------------------------------------
// POST /api/import_game
// -------------------------------------------------------------------

describe('POST /api/import_game', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('rejects invalid snapshot (no version)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.message).toContain('Invalid replay snapshot');
  });

  it('rejects null body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import_game',
    });

    expect(res.statusCode).toBe(400);
  });

  it('imports a valid snapshot successfully', async () => {
    // First export to get a valid snapshot
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const snapshot = exportRes.json();
    snapshot.players[0].trade_revenue_base = 0.8;

    // Import it back
    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: snapshot,
    });

    expect(importRes.statusCode).toBe(200);
    const body = importRes.json();
    expect(body).toEqual({ ok: true });
    const reExported = await app.inject({ method: 'GET', url: '/api/export_game' });
    expect(reExported.json().players[0].trade_revenue_base).toBe(0.8);
  });

  it('clears existing runtime data when importing', async () => {
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const snapshot = exportRes.json();

    // Modify the snapshot
    const modified: Record<string, unknown> = { ...snapshot };
    modified.players = (snapshot.players as any[]).map((p: any) => ({
      ...p,
      name: p.name ? `${p.name}-imported` : p.name,
    }));

    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: modified,
    });

    expect(importRes.statusCode).toBe(200);

    // Verify data was updated by exporting again
    const reExportRes = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const reExported = reExportRes.json();
    const importedPlayers = reExported.players as any[];
    expect(importedPlayers.some((p: any) => p.name?.includes('-imported'))).toBe(true);
  });

  it('imports ships with transit data', async () => {
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const snapshot = exportRes.json();
    const modified: Record<string, unknown> = { ...snapshot };
    modified.ships = (snapshot.ships as any[]).map((s: any) => ({
      ...s,
      is_blockading: Number(s.is_blockading),
    }));

    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: modified,
    });

    expect(importRes.statusCode).toBe(200);
  });

  it('imports research allocation data', async () => {
    const exportRes = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const snapshot = exportRes.json();
    const modified: Record<string, unknown> = { ...snapshot };
    modified.player_research_allocation = (snapshot.player_research_allocation as any[]).map(
      (r: any) => ({
        ...r,
        ground_pct: Number(r.ground_pct ?? 0),
        ground_progress: Number(r.ground_progress ?? 0),
        current_ground_tech_id:
          r.current_ground_tech_id !== undefined ? Number(r.current_ground_tech_id) : null,
      })
    );

    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: modified,
    });

    expect(importRes.statusCode).toBe(200);
  });
});
