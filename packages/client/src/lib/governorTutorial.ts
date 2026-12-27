export const GOVERNOR_TUTORIAL_KEY = 'mooo_governor_tutorial_v1';

export type GovernorTutorialPhase = 'intro' | 'planet' | 'system' | 'empire';

export function hasSeenGovernorTutorial(): boolean {
  try {
    return localStorage.getItem(GOVERNOR_TUTORIAL_KEY) === 'true';
  } catch {
    return true;
  }
}

export function markGovernorTutorialSeen(): void {
  try {
    localStorage.setItem(GOVERNOR_TUTORIAL_KEY, 'true');
  } catch {
    // Storage is unavailable; keep the tutorial fail-closed.
  }
}

export function resetGovernorTutorialSeen(): void {
  try {
    localStorage.setItem(GOVERNOR_TUTORIAL_KEY, 'false');
  } catch {
    // Storage is unavailable; keep the tutorial fail-closed.
  }
}

export function nextGovernorTutorialPhase(
  phase: GovernorTutorialPhase
): GovernorTutorialPhase | 'done' {
  switch (phase) {
    case 'intro':
      return 'planet';
    case 'planet':
      return 'system';
    case 'system':
      return 'empire';
    case 'empire':
      return 'done';
  }
}
