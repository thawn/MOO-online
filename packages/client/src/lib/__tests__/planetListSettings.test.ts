import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PLANET_LIST_SETTINGS,
  PLANET_LIST_SETTINGS_KEY,
  loadPlanetListSettings,
  savePlanetListSettings,
  type PlanetListSettings,
} from '../planetList.js';

function setupLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    writable: true,
    configurable: true,
  });
}

describe('planet list settings persistence', () => {
  beforeEach(() => {
    setupLocalStorage();
  });

  it('returns defaults when storage is empty', () => {
    expect(loadPlanetListSettings()).toEqual(DEFAULT_PLANET_LIST_SETTINGS);
  });

  it('round-trips saved settings', () => {
    const settings: PlanetListSettings = {
      searchQuery: 'sol',
      ownershipFilter: 'all',
      envFilter: 'terran',
      sizeFilter: 'medium',
      focusFilter: 'shipResources',
      sortKey: 'population',
      sortAsc: false,
    };
    savePlanetListSettings(settings);
    expect(loadPlanetListSettings()).toEqual(settings);
  });

  it('falls back to defaults on invalid JSON', () => {
    localStorage.setItem(PLANET_LIST_SETTINGS_KEY, '{not json');
    expect(loadPlanetListSettings()).toEqual(DEFAULT_PLANET_LIST_SETTINGS);
  });

  it('falls back per-field on invalid values', () => {
    localStorage.setItem(
      PLANET_LIST_SETTINGS_KEY,
      JSON.stringify({
        searchQuery: 42,
        ownershipFilter: 'bogus',
        envFilter: 'terran',
        sizeFilter: 7,
        focusFilter: 'all',
        sortKey: 'nonexistent',
        sortAsc: 'yes',
      })
    );
    expect(loadPlanetListSettings()).toEqual({
      searchQuery: '',
      ownershipFilter: 'mine',
      envFilter: 'terran',
      sizeFilter: 'all',
      focusFilter: 'all',
      sortKey: 'name',
      sortAsc: true,
    });
  });

  it('does not throw when storage is unavailable', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new DOMException('Storage unavailable', 'SecurityError');
        },
        setItem: () => {
          throw new DOMException('Storage unavailable', 'SecurityError');
        },
      },
      writable: true,
      configurable: true,
    });
    expect(loadPlanetListSettings()).toEqual(DEFAULT_PLANET_LIST_SETTINGS);
    expect(() => savePlanetListSettings(DEFAULT_PLANET_LIST_SETTINGS)).not.toThrow();
  });
});
