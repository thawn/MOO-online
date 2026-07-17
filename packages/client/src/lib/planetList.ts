import type { PlanetWithStats, Player, PlanetSpecialBonus } from '@mooo/shared';
import { calculateResearchOutput } from '@mooo/shared';

export type PlanetSortKey =
  | 'name'
  | 'environment'
  | 'population'
  | 'gdp'
  | 'industry'
  | 'defense'
  | 'pollution'
  | 'research'
  | 'ship'
  | 'eco'
  | 'defenseOutput';

export type OwnershipFilter = 'all' | 'mine' | 'unowned' | 'others';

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
        cmp = a.environment.localeCompare(b.environment);
        break;
      case 'population':
        cmp = a.population - b.population;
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
