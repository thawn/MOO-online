import type { PlanetWithStats, Player, PlanetSpecialBonus } from '@mooo/shared';
import { calculateResearchOutput, computePlanetShipOutput, ENVIRONMENTS } from '@mooo/shared';

export type PlanetSortKey =
  | 'name'
  | 'environment'
  | 'special'
  | 'population'
  | 'gdp'
  | 'industry'
  | 'defense'
  | 'pollution'
  | 'research'
  | 'ship'
  | 'systemShip'
  | 'eco'
  | 'defenseOutput';

export type OwnershipFilter = 'all' | 'mine' | 'unowned' | 'others';

export const PLANET_SORT_KEYS: readonly PlanetSortKey[] = [
  'name',
  'environment',
  'special',
  'population',
  'gdp',
  'industry',
  'defense',
  'pollution',
  'research',
  'ship',
  'systemShip',
  'eco',
  'defenseOutput',
];

export const OWNERSHIP_FILTERS: readonly OwnershipFilter[] = ['all', 'mine', 'unowned', 'others'];

export interface PlanetListSettings {
  searchQuery: string;
  ownershipFilter: OwnershipFilter;
  envFilter: string;
  sizeFilter: string;
  focusFilter: string;
  sortKey: PlanetSortKey;
  sortAsc: boolean;
}

export const DEFAULT_PLANET_LIST_SETTINGS: PlanetListSettings = {
  searchQuery: '',
  ownershipFilter: 'mine',
  envFilter: 'all',
  sizeFilter: 'all',
  focusFilter: 'all',
  sortKey: 'name',
  sortAsc: true,
};

export const PLANET_LIST_SETTINGS_KEY = 'mooo_planet_list_settings';

/** Restore persisted planet list settings from localStorage, falling back per-field to defaults. */
export function loadPlanetListSettings(): PlanetListSettings {
  try {
    const raw = localStorage.getItem(PLANET_LIST_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          searchQuery:
            typeof parsed.searchQuery === 'string'
              ? parsed.searchQuery
              : DEFAULT_PLANET_LIST_SETTINGS.searchQuery,
          ownershipFilter: OWNERSHIP_FILTERS.includes(parsed.ownershipFilter)
            ? parsed.ownershipFilter
            : DEFAULT_PLANET_LIST_SETTINGS.ownershipFilter,
          envFilter:
            typeof parsed.envFilter === 'string'
              ? parsed.envFilter
              : DEFAULT_PLANET_LIST_SETTINGS.envFilter,
          sizeFilter:
            typeof parsed.sizeFilter === 'string'
              ? parsed.sizeFilter
              : DEFAULT_PLANET_LIST_SETTINGS.sizeFilter,
          focusFilter:
            typeof parsed.focusFilter === 'string'
              ? parsed.focusFilter
              : DEFAULT_PLANET_LIST_SETTINGS.focusFilter,
          sortKey: PLANET_SORT_KEYS.includes(parsed.sortKey)
            ? parsed.sortKey
            : DEFAULT_PLANET_LIST_SETTINGS.sortKey,
          sortAsc:
            typeof parsed.sortAsc === 'boolean'
              ? parsed.sortAsc
              : DEFAULT_PLANET_LIST_SETTINGS.sortAsc,
        };
      }
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_PLANET_LIST_SETTINGS };
}

/** Persist planet list settings to localStorage. */
export function savePlanetListSettings(settings: PlanetListSettings): void {
  try {
    localStorage.setItem(PLANET_LIST_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

export interface PlanetListOptions {
  currentPlayerId: number;
  currentPlayerData: Player;
  planetSpecials: PlanetSpecialBonus[];
  techBonuses: Record<string, number>;
}

/**
 * Filter planets by search, ownership, environment, size, and focus.
 * Then sort by the given key and direction.
 * Returns a new array without mutating the input.
 */
export function filterAndSortPlanets(
  planets: PlanetWithStats[],
  options: PlanetListOptions,
  searchQuery: string,
  ownershipFilter: OwnershipFilter,
  envFilter: string,
  sizeFilter: string,
  focusFilter: string,
  sortKey: PlanetSortKey,
  sortAsc: boolean
): PlanetWithStats[] {
  let result = planets;
  const systemShipOutput = new Map<string, number>();
  if (sortKey === 'systemShip') {
    for (const planet of planets) {
      if (planet.owner_id === null) continue;
      const key = `${planet.star_id}:${planet.owner_id}`;
      const output = computePlanetShipOutput(
        planet,
        options.currentPlayerData,
        options.planetSpecials,
        options.techBonuses
      );
      systemShipOutput.set(key, (systemShipOutput.get(key) ?? 0) + output);
    }
  }

  const specialBonuses = new Map(options.planetSpecials.map((s) => [s.special, s]));
  function specialRank(planet: PlanetWithStats): [number, number] {
    let gdp = 1;
    let other = 1;
    for (const name of planet.special.split(',')) {
      const bonus = specialBonuses.get(name.trim());
      if (!bonus) continue;
      if (bonus.applied_to === 'gdp') gdp *= bonus.bonus_factor;
      else other *= bonus.bonus_factor;
    }
    return [gdp, other];
  }

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    result = result.filter((p) => (p.name ?? '').toLowerCase().includes(q));
  }

  if (ownershipFilter === 'mine') {
    result = result.filter((p) => p.owner_id === options.currentPlayerId);
  } else if (ownershipFilter === 'unowned') {
    result = result.filter((p) => p.owner_id === null);
  } else if (ownershipFilter === 'others') {
    result = result.filter(
      (p) => p.owner_id !== null && p.owner_id !== options.currentPlayerData.id
    );
  }

  if (envFilter !== 'all') {
    result = result.filter((p) => p.environment === envFilter);
  }

  if (sizeFilter !== 'all') {
    result = result.filter((p) => p.size === sizeFilter);
  }

  if (focusFilter !== 'all') {
    result = result.filter((p) => p.focus === focusFilter);
  }

  result = [...result].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'name':
        cmp = (a.name ?? '').localeCompare(b.name ?? '');
        break;
      case 'environment':
        cmp =
          ENVIRONMENTS.indexOf(a.environment as (typeof ENVIRONMENTS)[number]) -
          ENVIRONMENTS.indexOf(b.environment as (typeof ENVIRONMENTS)[number]);
        break;
      case 'special': {
        const [aGdp, aOther] = specialRank(a);
        const [bGdp, bOther] = specialRank(b);
        cmp = aGdp - bGdp || aOther - bOther;
        break;
      }
      case 'population':
        cmp =
          (a.owner_id === null ? a.max_pop : a.population) -
          (b.owner_id === null ? b.max_pop : b.population);
        break;
      case 'gdp':
        cmp = (a.stats?.current_gdp ?? 0) - (b.stats?.current_gdp ?? 0);
        break;
      case 'industry':
        cmp = a.industry - b.industry;
        break;
      case 'defense':
        cmp = a.defense - b.defense;
        break;
      case 'pollution':
        cmp = a.pollution - b.pollution;
        break;
      case 'research': {
        const aRes = calculateResearchOutput(
          a,
          options.currentPlayerData,
          options.planetSpecials,
          options.techBonuses
        );
        const bRes = calculateResearchOutput(
          b,
          options.currentPlayerData,
          options.planetSpecials,
          options.techBonuses
        );
        cmp = aRes - bRes;
        break;
      }
      case 'ship': {
        const gdpA = a.stats?.current_gdp ?? 0;
        const gdpB = b.stats?.current_gdp ?? 0;
        cmp = (a.shipResources / 100) * gdpA - (b.shipResources / 100) * gdpB;
        break;
      }
      case 'systemShip':
        cmp =
          (a.owner_id === null ? 0 : (systemShipOutput.get(`${a.star_id}:${a.owner_id}`) ?? 0)) -
          (b.owner_id === null ? 0 : (systemShipOutput.get(`${b.star_id}:${b.owner_id}`) ?? 0));
        break;
      case 'eco': {
        const gdpA = a.stats?.current_gdp ?? 0;
        const gdpB = b.stats?.current_gdp ?? 0;
        cmp = (a.ecoResources / 100) * gdpA - (b.ecoResources / 100) * gdpB;
        break;
      }
      case 'defenseOutput': {
        const gdpA = a.stats?.current_gdp ?? 0;
        const gdpB = b.stats?.current_gdp ?? 0;
        cmp = (a.defenseResources / 100) * gdpA - (b.defenseResources / 100) * gdpB;
        break;
      }
    }
    return sortAsc ? cmp : -cmp;
  });

  return result;
}
