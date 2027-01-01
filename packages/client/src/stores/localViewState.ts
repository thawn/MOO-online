import { writable } from 'svelte/store';
import type { BattleReport } from '@mooo/shared';

const SELECTED_PLANETS_KEY = 'mooo_selected_planets';

export const battleReadState = writable<Record<string, boolean>>({});
export const localBattlesOverride = writable<BattleReport[] | null>(null);

function getSelectedPlanets(): Record<number, number> {
  try {
    const raw = localStorage.getItem(SELECTED_PLANETS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function clearSelectedPlanets() {
  localStorage.removeItem(SELECTED_PLANETS_KEY);
}

export function selectPlanet(starId: number, planetId: number) {
  const map = getSelectedPlanets();
  map[starId] = planetId;
  localStorage.setItem(SELECTED_PLANETS_KEY, JSON.stringify(map));
}

export function getSelectedPlanetForStar(starId: number): number | null {
  return getSelectedPlanets()[starId] ?? null;
}

export function markBattleRead(battleDbRowId: number) {
  if (!battleDbRowId) return;
  battleReadState.update((state) => ({ ...state, [String(battleDbRowId)]: true }));
}

export function pruneBattleReadState(battles: readonly BattleReport[]) {
  const currentIds = new Set(
    battles
      .map((battle) => battle.dbRowId)
      .filter((id): id is number => id !== null && id !== undefined)
      .map(String)
  );
  battleReadState.update((state) => {
    const next: Record<string, boolean> = {};
    for (const [id, read] of Object.entries(state)) {
      if (read && currentIds.has(id)) next[id] = true;
    }
    return next;
  });
}

export function setLocalBattles(battles: BattleReport[]) {
  localBattlesOverride.set(battles);
}

export function clearLocalBattlesOverride() {
  localBattlesOverride.set(null);
}
