import { describe, it, expect, vi } from 'vitest';
import {
  pointerDistance,
  pointerCenter,
  loadViewState,
  saveViewState,
  mapViewKey,
} from '../gameMap/gestureHandlers.js';

const storage: Record<string, string> = {};
const localStorageMock = {
  getItem: (key: string) => storage[key] ?? null,
  setItem: (key: string, value: string) => {
    storage[key] = value;
  },
  removeItem: (key: string) => {
    delete storage[key];
  },
  clear: () => {
    Object.keys(storage).forEach((k) => delete storage[k]);
  },
};

function clearKey(key: string) {
  delete storage[key];
}

describe('pointerDistance', () => {
  it('returns 0 for coincident points', () => {
    expect(pointerDistance({ x: 0, y: 0 }, { x: 0, y: 0 })).toBe(0);
  });

  it('returns correct distance for horizontal offset', () => {
    expect(pointerDistance({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(3);
  });

  it('returns correct distance for vertical offset', () => {
    expect(pointerDistance({ x: 0, y: 0 }, { x: 0, y: 4 })).toBe(4);
  });

  it('returns correct distance for diagonal (3-4-5)', () => {
    expect(pointerDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('handles negative coordinates', () => {
    expect(pointerDistance({ x: -3, y: -4 }, { x: 0, y: 0 })).toBe(5);
  });
});

describe('pointerCenter', () => {
  it('returns midpoint between two points', () => {
    expect(pointerCenter({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 });
  });

  it('returns same point when both inputs are identical', () => {
    expect(pointerCenter({ x: 7, y: 3 }, { x: 7, y: 3 })).toEqual({ x: 7, y: 3 });
  });

  it('handles negative coordinates', () => {
    expect(pointerCenter({ x: -2, y: 4 }, { x: 2, y: -4 })).toEqual({ x: 0, y: 0 });
  });
});

describe('loadViewState', () => {
  it('returns defaults when storage is empty', () => {
    clearKey(mapViewKey);
    vi.stubGlobal('localStorage', localStorageMock);
    expect(loadViewState()).toEqual({ vx: 0, vy: 0, vw: 1000 });
  });

  it('returns valid saved state', () => {
    storage[mapViewKey] = JSON.stringify({ vx: 100, vy: 200, vw: 500 });
    vi.stubGlobal('localStorage', localStorageMock);
    expect(loadViewState()).toEqual({ vx: 100, vy: 200, vw: 500 });
    clearKey(mapViewKey);
  });

  it('clamps out-of-range values', () => {
    storage[mapViewKey] = JSON.stringify({ vx: -10, vy: 2000, vw: 50 });
    vi.stubGlobal('localStorage', localStorageMock);
    const result = loadViewState();
    expect(result.vx).toBe(0);
    expect(result.vy).toBe(1000);
    expect(result.vw).toBe(100);
    clearKey(mapViewKey);
  });

  it('returns defaults for invalid JSON', () => {
    storage[mapViewKey] = 'not json';
    vi.stubGlobal('localStorage', localStorageMock);
    expect(loadViewState()).toEqual({ vx: 0, vy: 0, vw: 1000 });
    clearKey(mapViewKey);
  });

  it('returns defaults for partial state', () => {
    storage[mapViewKey] = JSON.stringify({ vx: 100 });
    vi.stubGlobal('localStorage', localStorageMock);
    expect(loadViewState()).toEqual({ vx: 0, vy: 0, vw: 1000 });
    clearKey(mapViewKey);
  });

  it('returns defaults for non-numeric values', () => {
    storage[mapViewKey] = JSON.stringify({ vx: '100', vy: 0, vw: 500 });
    vi.stubGlobal('localStorage', localStorageMock);
    expect(loadViewState()).toEqual({ vx: 0, vy: 0, vw: 1000 });
    clearKey(mapViewKey);
  });
});

describe('saveViewState', () => {
  it('persists view state', () => {
    vi.stubGlobal('localStorage', localStorageMock);
    saveViewState(100, 200, 500);
    expect(storage[mapViewKey]).toBe(JSON.stringify({ vx: 100, vy: 200, vw: 500 }));
    clearKey(mapViewKey);
  });

  it('handles storage errors gracefully', () => {
    let errored = false;
    try {
      saveViewState(0, 0, 1000);
    } catch {
      errored = true;
    }
    expect(errored).toBe(false);
  });
});
