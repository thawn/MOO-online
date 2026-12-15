/**
 * Integration tests for the GameMap owner-colour rendering pipeline.
 *
 * These tests exercise the full data flow used by GameMap.svelte:
 *   planets + players  →  starOwnerColors  →  recountStarOwners
 *                       →  getOwnerFractions  →  buildPieSegments
 *                       →  computeNameCharColors
 *
 * They verify that the correct SVG elements would be produced for each scenario
 * without needing a real DOM or Svelte component mount.
 */

import { describe, it, expect } from 'vitest';
import {
  starOwnerColors,
  recountStarOwners,
  getOwnerFractions,
  buildPieSegments,
} from '../mapView.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makePlayerColors(entries: Array<[number, string]>): Record<number, string> {
  return Object.fromEntries(entries);
}

// ── Scenario: uncolonized star system ─────────────────────────────────────────

describe('GameMap rendering pipeline — uncolonized system', () => {
  it('produces no owner colours when all planets are unowned', () => {
    const planets = [{ owner_id: null }, { owner_id: null }];
    const owners = starOwnerColors(planets, makePlayerColors([[1, '#ff0000']]));
    expect(owners).toEqual([]);
    const segs = buildPieSegments([], 10);
    expect(segs).toEqual([]);
  });
});

// ── Scenario: single-player colonized system ──────────────────────────────────

describe('GameMap rendering pipeline — single owner', () => {
  const playerColors = makePlayerColors([[7, '#1a2b3c']]);

  it('produces exactly one owner entry with count', () => {
    const planets = [{ owner_id: 7 }, { owner_id: null }];
    const rawOwners = starOwnerColors(planets, playerColors);
    const owners = recountStarOwners(rawOwners, planets);
    expect(owners).toEqual([{ id: 7, color: '#1a2b3c', count: 1 }]);
  });

  it('produces a full-circle pie segment (two arcs)', () => {
    const owners = [{ id: 7, color: '#1a2b3c', count: 1 } as const];
    const fractions = getOwnerFractions(owners);
    const segs = buildPieSegments(
      owners.map((o, i) => ({ color: o.color, fraction: fractions[i] })),
      10
    );
    expect(segs).toHaveLength(1);
    expect(segs[0].color).toBe('#1a2b3c');
    expect((segs[0].d.match(/A/g) ?? []).length).toBe(2);
  });

  it('the circle path closes back on itself (ends with Z)', () => {
    const segs = buildPieSegments([{ color: '#1a2b3c', fraction: 1 }], 10);
    expect(segs[0].d.trim().endsWith('Z')).toBe(true);
  });
});

// ── Scenario: multi-player colonized system ───────────────────────────────────

describe('GameMap rendering pipeline — two owners equal split', () => {
  const playerColors = makePlayerColors([
    [1, '#ff0000'],
    [2, '#00ff00'],
  ]);

  it('produces two owner entries sorted by id with counts', () => {
    const planets = [{ owner_id: 2 }, { owner_id: 1 }];
    const rawOwners = starOwnerColors(planets, playerColors);
    const owners = recountStarOwners(rawOwners, planets);
    expect(owners).toEqual([
      { id: 1, color: '#ff0000', count: 1 },
      { id: 2, color: '#00ff00', count: 1 },
    ]);
  });

  it('produces two pie segments with matching colours', () => {
    const owners = [
      { id: 1, color: '#ff0000', count: 1 } as const,
      { id: 2, color: '#00ff00', count: 1 } as const,
    ];
    const fractions = getOwnerFractions(owners);
    const segs = buildPieSegments(
      owners.map((o, i) => ({ color: o.color, fraction: fractions[i] })),
      10
    );
    expect(segs).toHaveLength(2);
    expect(segs[0].color).toBe('#ff0000');
    expect(segs[1].color).toBe('#00ff00');
  });

  it('each segment starts at the origin', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 0.5 },
        { color: '#00ff00', fraction: 0.5 },
      ],
      10
    );
    for (const seg of segs) {
      expect(seg.d).toMatch(/^M 0 0/);
    }
  });
});

// ── Scenario: three owners ────────────────────────────────────────────────────

describe('GameMap rendering pipeline — three owners equal split', () => {
  const playerColors = makePlayerColors([
    [1, '#ff0000'],
    [2, '#00ff00'],
    [3, '#0000ff'],
  ]);

  it('produces three pie segments', () => {
    const planets = [{ owner_id: 1 }, { owner_id: 2 }, { owner_id: 3 }];
    const rawOwners = starOwnerColors(planets, playerColors);
    const owners = recountStarOwners(rawOwners, planets);
    const fractions = getOwnerFractions(owners);
    const segs = buildPieSegments(
      owners.map((o, i) => ({ color: o.color, fraction: fractions[i] })),
      10
    );
    expect(segs).toHaveLength(3);
  });

  it('all segment paths are closed', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 1 / 3 },
        { color: '#00ff00', fraction: 1 / 3 },
        { color: '#0000ff', fraction: 1 / 3 },
      ],
      10
    );
    for (const seg of segs) {
      expect(seg.d.trim().endsWith('Z')).toBe(true);
    }
  });

  it('each segment contains exactly one arc command', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 1 / 3 },
        { color: '#00ff00', fraction: 1 / 3 },
        { color: '#0000ff', fraction: 1 / 3 },
      ],
      10
    );
    for (const seg of segs) {
      expect((seg.d.match(/A/g) ?? []).length).toBe(1);
    }
  });
});

// ── Scenario: proportional ownership ──────────────────────────────────────────

describe('GameMap rendering pipeline — proportional ownership', () => {
  const playerColors = makePlayerColors([
    [1, '#ff0000'],
    [2, '#00ff00'],
  ]);

  it('pie chart reflects 2:1 planet ratio', () => {
    const planets = [{ owner_id: 1 }, { owner_id: 1 }, { owner_id: 2 }];
    const rawOwners = starOwnerColors(planets, playerColors);
    const owners = recountStarOwners(rawOwners, planets);
    expect(owners[0].count).toBe(2);
    expect(owners[1].count).toBe(1);
    const fractions = getOwnerFractions(owners);
    expect(fractions).toEqual([2 / 3, 1 / 3]);
    const segs = buildPieSegments(
      owners.map((o, i) => ({ color: o.color, fraction: fractions[i] })),
      10
    );
    expect(segs).toHaveLength(2);
  });
});
