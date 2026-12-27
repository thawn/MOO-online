import { beforeEach, describe, expect, it } from 'vitest';
import {
  GOVERNOR_TUTORIAL_KEY,
  hasSeenGovernorTutorial,
  markGovernorTutorialSeen,
  nextGovernorTutorialPhase,
  resetGovernorTutorialSeen,
} from '../governorTutorial.js';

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

describe('governor tutorial state', () => {
  beforeEach(() => {
    setupLocalStorage();
    localStorage.removeItem(GOVERNOR_TUTORIAL_KEY);
  });

  it('advances through intro, planet, system, empire, then done', () => {
    expect(nextGovernorTutorialPhase('intro')).toBe('planet');
    expect(nextGovernorTutorialPhase('planet')).toBe('system');
    expect(nextGovernorTutorialPhase('system')).toBe('empire');
    expect(nextGovernorTutorialPhase('empire')).toBe('done');
  });

  it('treats missing and legacy values as not seen', () => {
    expect(hasSeenGovernorTutorial()).toBe(false);
    localStorage.setItem(GOVERNOR_TUTORIAL_KEY, '1');
    expect(hasSeenGovernorTutorial()).toBe(false);
  });

  it('persists completion as true and reset as false', () => {
    markGovernorTutorialSeen();
    expect(localStorage.getItem(GOVERNOR_TUTORIAL_KEY)).toBe('true');
    expect(hasSeenGovernorTutorial()).toBe(true);

    resetGovernorTutorialSeen();
    expect(localStorage.getItem(GOVERNOR_TUTORIAL_KEY)).toBe('false');
    expect(hasSeenGovernorTutorial()).toBe(false);
  });

  it('fails closed when local storage cannot be read', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new DOMException('Storage unavailable', 'SecurityError');
        },
        setItem: () => {},
      },
      writable: true,
      configurable: true,
    });
    expect(hasSeenGovernorTutorial()).toBe(true);
  });
});
