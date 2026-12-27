export const GOVERNOR_TUTORIAL_KEY = 'mooo_governor_tutorial_v1';

export type GovernorTutorialPhase = 'intro' | 'planet' | 'system' | 'empire';

let memorySeen = false;

export function hasSeenGovernorTutorial(): boolean {
  try {
    return localStorage.getItem(GOVERNOR_TUTORIAL_KEY) === '1';
  } catch {
    return memorySeen;
  }
}

export function markGovernorTutorialSeen(): void {
  try {
    localStorage.setItem(GOVERNOR_TUTORIAL_KEY, '1');
  } catch {
    memorySeen = true;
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
