import { beforeEach, describe, expect, it } from 'vitest';
import {
  GOVERNOR_TUTORIAL_KEY,
  hasSeenGovernorTutorial,
  markGovernorTutorialSeen,
  nextGovernorTutorialPhase,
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

  it('persists completion so the tutorial only shows once', () => {
    expect(hasSeenGovernorTutorial()).toBe(false);
    markGovernorTutorialSeen();
    expect(localStorage.getItem(GOVERNOR_TUTORIAL_KEY)).toBe('1');
    expect(hasSeenGovernorTutorial()).toBe(true);
  });
});
