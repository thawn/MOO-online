<script lang="ts">
  import { untrack } from 'svelte';
  import type {
    PlanetWithStats,
    Player,
    PlanetSpecialBonus,
    DiplomaticState,
    Star,
    PlanetEnvironmentConfig,
    PlanetSizeConfig,
    Ship,
    ShipDesign,
    ShipComponent,
    PlayerPublic,
    EffectivePlanetAllocation,
  } from '@mooo/shared';
  import { ENVIRONMENTS, SLIDER_KEYS } from '@mooo/shared';
  import { ArrowDown, ArrowUp, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import PlanetEntry from './PlanetEntry.svelte';
  import { queuePlanetUpdate } from '../stores/pendingInput.js';
  import { reloadGameData } from './app/gameController.js';
  import { selectSelectedTroopCount } from './viewModel/fleet.js';
  import {
    filterAndSortPlanets,
    loadPlanetListSettings,
    savePlanetListSettings,
    type PlanetSortKey,
    type OwnershipFilter,
  } from './planetList.js';
  import {
    computeColonyPodShipsAtStar,
    computeTroopPodShipsAtStar,
    computeColonyShipAtStar,
    computeEnemyCombatPlanetIds,
  } from './lookups.js';
  import { isDefendOnlyOwner } from './diplomacy.js';
  import { FOCUS_LABELS } from './uiConstants.js';
  import * as colonizationActions from './app/colonizationActions.js';
  import { colonizePlanet } from './actions.js';

  let {
    planets,
    currentPlayerId,
    currentPlayerData,
    planetSpecials,
    planetEnvironments,
    planetSizes,
    techBonuses,
    playerColors,
    shipDesigns,
    shipComponents,
    ownShips,
    detectedShips,
    stars = [] as Star[],
    planetAllocations = {},
    opponents,
    diplomaticStates = [],
    onClose = (() => {}) as () => void,
    onSelectPlanet = (() => {}) as (planet: PlanetWithStats) => void,
    onSliderChange = (() => {}) as (planetId: number, sliders: Record<string, number>) => void,
  }: {
    planets: PlanetWithStats[];
    currentPlayerId: number;
    currentPlayerData: Player;
    planetSpecials: PlanetSpecialBonus[];
    planetEnvironments: PlanetEnvironmentConfig[];
    planetSizes: PlanetSizeConfig[];
    techBonuses: Record<string, number>;
    playerColors: Record<number, string>;
    shipDesigns: ShipDesign[];
    shipComponents: ShipComponent[];
    ownShips: Ship[];
    detectedShips: Ship[];
    stars: Star[];
    planetAllocations?: Record<number, EffectivePlanetAllocation>;
    opponents: PlayerPublic[];
    diplomaticStates: DiplomaticState[];
    onClose: () => void;
    onSelectPlanet: (planet: PlanetWithStats) => void;
    onSliderChange: (planetId: number, sliders: Record<string, number>) => void;
  } = $props();

  const status = $state({ loading: false, error: '' });
  const initialSettings = loadPlanetListSettings();
  let searchQuery = $state(initialSettings.searchQuery);
  let ownershipFilter = $state<OwnershipFilter>(initialSettings.ownershipFilter);
  let envFilter = $state<string>(initialSettings.envFilter);
  let sizeFilter = $state<string>(initialSettings.sizeFilter);
  let focusFilter = $state<string>(initialSettings.focusFilter);
  let sortKey = $state<PlanetSortKey>(initialSettings.sortKey);
  let sortAsc = $state(initialSettings.sortAsc);

  $effect(() => {
    savePlanetListSettings({
      searchQuery,
      ownershipFilter,
      envFilter,
      sizeFilter,
      focusFilter,
      sortKey,
      sortAsc,
    });
  });
  let selectedPlanetId = $state<number | null>(null);
  let landPodCounts = $state<Record<number, number>>({});
  let invadeCounts = $state<Record<number, number>>({});

  const SORT_LABELS: Record<string, string> = {
    name: 'Name',
    environment: 'Environment',
    special: 'Special',
    population: 'Population',
    gdp: 'GDP',
    industry: 'Industry',
    defense: 'Defense',
    pollution: 'Pollution',
    research: 'Research',
    ship: 'Ship PP',
    systemShip: 'System Ship PP',
    eco: 'ECO',
    defenseOutput: 'Defence Prod',
  };

  function toggleSort() {
    sortAsc = !sortAsc;
  }

  const filteredPlanets = $derived.by(() =>
    filterAndSortPlanets(
      planets,
      { currentPlayerId, currentPlayerData, planetSpecials, techBonuses },
      searchQuery,
      ownershipFilter,
      envFilter,
      sizeFilter,
      focusFilter,
      sortKey,
      sortAsc
    )
  );

  function handlePlanetClick(p: PlanetWithStats) {
    selectedPlanetId = selectedPlanetId === p.id ? null : p.id;
    onSelectPlanet(p);
  }

  const starsById = $derived(new Map(stars.map((star) => [star.id, star])));
  const selectedPlanetData = $derived(
    selectedPlanetId !== null ? (planets.find((p) => p.id === selectedPlanetId) ?? null) : null
  );
  const selectedPlanetStarId = $derived(selectedPlanetData?.star_id ?? null);

  const colonyPodShipsAtSelectedStar = $derived(
    computeColonyPodShipsAtStar(
      selectedPlanetStarId,
      planets,
      [],
      ownShips,
      shipDesigns,
      shipComponents
    )
  );

  const troopShipsAtSelectedStar = $derived(
    computeTroopPodShipsAtStar(selectedPlanetStarId, planets, [], ownShips, shipDesigns)
  );

  const troopShipsOnSelectedPlanet = $derived(
    selectedPlanetData === null
      ? []
      : troopShipsAtSelectedStar.filter(
          (s) =>
            s.location_type === 'planet' &&
            s.location_id === selectedPlanetData.id &&
            (s.troops == null || s.troops > 0)
        )
  );

  const troopShipsNotOnSelectedPlanet = $derived(
    troopShipsAtSelectedStar.filter(
      (s) => s.location_type !== 'planet' && (s.troops == null || s.troops > 0)
    )
  );

  const enemyCombatPlanetIds = $derived(
    computeEnemyCombatPlanetIds(
      planets,
      [],
      detectedShips,
      shipComponents,
      ownShips,
      currentPlayerId,
      diplomaticStates
    )
  );

  const colonyShipAtSelectedStar = $derived(
    computeColonyShipAtStar(selectedPlanetStarId, planets, [], ownShips)
  );

  const isStandDownForSelectedStar = $derived.by(() => {
    if (!selectedPlanetData) return false;
    const star = stars.find((s) => s.id === selectedPlanetData.star_id);
    return isDefendOnlyOwner(star, currentPlayerId);
  });

  $effect(() => {
    const max = colonyPodShipsAtSelectedStar.length;
    const current = selectedPlanetId;
    const currentCounts = untrack(() => landPodCounts);
    if (current !== null) {
      const existing = currentCounts[current] ?? 1;
      landPodCounts = {
        ...currentCounts,
        [current]: Math.min(Math.max(1, existing), max > 0 ? max : 1),
      };
    }
  });

  function colonizationCtx(): colonizationActions.ColonizationCtx {
    return {
      landPodCounts,
      invadeCounts,
      get loading() {
        return status.loading;
      },
      set loading(v) {
        status.loading = v;
      },
      get error() {
        return status.error;
      },
      set error(v) {
        status.error = v;
      },
      currentPlayerId,
      ownedPlanets: planets,
      exploredPlanets: [],
      colonyPodShipsAtStar: colonyPodShipsAtSelectedStar,
      troopPodShipsNotOnSelectedPlanet: troopShipsNotOnSelectedPlanet,
      diplomaticStatesStore: diplomaticStates,
      opponents,
      gameStoreLoad: reloadGameData,
    };
  }

  async function handleLandColonists(planetId: number) {
    await colonizationActions.handleLandColonists(colonizationCtx(), planetId);
  }

  const computedSelectedTroopCount = (planetId: number): number =>
    selectSelectedTroopCount(planetId, invadeCounts, troopShipsNotOnSelectedPlanet, shipComponents);

  async function handleLandTroops(planetId: number) {
    await colonizationActions.handleLandTroops(colonizationCtx(), planetId);
  }

  async function handleColonize(planetId: number) {
    if (!colonyShipAtSelectedStar) return;
    await colonizePlanet(status, currentPlayerId, planetId, colonyShipAtSelectedStar.id);
  }

  function setLandPodCount(planetId: number, count: number) {
    landPodCounts = { ...landPodCounts, [planetId]: count };
  }

  function setInvadeCount(planetId: number, count: number) {
    invadeCounts = { ...invadeCounts, [planetId]: count };
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) onClose();
  }}
/>

<div class="modal planets-modal" role="dialog" aria-label="Planets" tabindex="-1">
  <div class="modal-header">
    <h2>Planets ({filteredPlanets.length})</h2>
    <button class="close-btn" onclick={onClose} aria-label="Close">
      <Icon icon={X} size="1em" />
    </button>
  </div>
  <div class="filters">
    <div class="filter-row">
      <input
        type="text"
        class="search-input"
        placeholder="Search by name..."
        value={searchQuery}
        oninput={(e: Event) => {
          searchQuery = (e.target as HTMLInputElement).value;
        }}
      />
      <select bind:value={ownershipFilter}>
        <option value="all">All Ownership</option>
        <option value="mine">Mine Only</option>
        <option value="unowned">Unowned Only</option>
        <option value="others">Others Only</option>
      </select>
      <select bind:value={envFilter}>
        <option value="all">All Environments</option>
        {#each ENVIRONMENTS as env}
          <option value={env}>{env}</option>
        {/each}
      </select>
      <select bind:value={sizeFilter}>
        <option value="all">All Sizes</option>
        {#each planetSizes as ps}
          <option value={ps.size}>{ps.size}</option>
        {/each}
      </select>
      <select bind:value={focusFilter}>
        <option value="all">All Focus</option>
        {#each SLIDER_KEYS as key}
          <option value={key}>{FOCUS_LABELS[key]}</option>
        {/each}
      </select>
      <select bind:value={sortKey}>
        {#each Object.entries(SORT_LABELS) as [key, label]}
          <option value={key}>{label}</option>
        {/each}
      </select>
      <button class="sort-dir" onclick={toggleSort} title={sortAsc ? 'Descending' : 'Ascending'}>
        <Icon icon={sortAsc ? ArrowUp : ArrowDown} size="1em" />
      </button>
    </div>
  </div>

  <div class="planet-list">
    {#each filteredPlanets as p (p.id)}
      <PlanetEntry
        planet={p}
        {currentPlayerId}
        {currentPlayerData}
        {playerColors}
        {opponents}
        {planetSpecials}
        {planetEnvironments}
        {planetSizes}
        {techBonuses}
        isActive={selectedPlanetId === p.id}
        loading={status.loading}
        colonyPodShips={colonyPodShipsAtSelectedStar}
        {landPodCounts}
        {invadeCounts}
        troopPodShipsNotOnSelectedPlanet={troopShipsNotOnSelectedPlanet}
        troopPodShipsOnSelectedPlanet={troopShipsOnSelectedPlanet}
        {enemyCombatPlanetIds}
        colonyShip={colonyShipAtSelectedStar}
        landColonistsMode="active"
        isStandDown={isStandDownForSelectedStar}
        {computedSelectedTroopCount}
        onSelect={() => handlePlanetClick(p)}
        onRename={(id, name) => queuePlanetUpdate(id, 'name', name)}
        onLandColonists={handleLandColonists}
        onLandTroops={handleLandTroops}
        onColonize={(id) => handleColonize(id)}
        onLandPodCountChange={setLandPodCount}
        onInvadeCountChange={setInvadeCount}
        {onSliderChange}
        starGovernor={starsById.get(p.star_id)?.governor ?? 'inherit'}
        starGovernorDefenseTarget={starsById.get(p.star_id)?.governor_defense_target ?? 1}
        planetAllocation={planetAllocations[p.id]}
      />
    {/each}
  </div>
</div>

<style>
  .modal {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1.5rem;
    box-sizing: border-box;
    height: 100%;
    overflow-y: auto;
    color: #c9d1d9;
    font-family: inherit;
  }

  .modal-header {
    position: sticky;
    top: 0;
    z-index: 1;
    background: #161b22;
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1rem;
    border-bottom: 1px solid #30363d;
    padding-bottom: 0.5rem;
  }

  .modal-header h2 {
    margin: 0;
    color: #e6edf3;
    font-size: 1.1rem;
  }

  .close-btn {
    background: none;
    border: none;
    color: #8b949e;
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
    padding: 0.25rem 0.5rem;
    border-radius: 4px;
  }

  .close-btn:hover {
    background: #21262d;
    color: #e6edf3;
  }

  @media (max-width: 600px) {
    .modal {
      padding: 0.75rem;
    }

    .filter-row {
      flex-direction: column;
      align-items: stretch;
    }

    .search-input {
      min-width: unset;
      width: 100%;
    }
  }

  .filters {
    margin-bottom: 1rem;
  }

  .filter-row {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    align-items: center;
  }

  .search-input {
    padding: 0.3rem 0.5rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-family: inherit;
    font-size: 0.8rem;
    min-width: 150px;
  }

  select {
    padding: 0.3rem 0.5rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-family: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .sort-dir {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    padding: 0.3rem 0.5rem;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.8rem;
    line-height: 1;
  }

  .sort-dir:hover {
    background: #30363d;
  }

  .planet-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .planet-entry {
    border-left: 3px solid #8b949e;
    border-radius: 4px;
    background: #0d1117;
    cursor: pointer;
    transition: background 0.15s;
    overflow: hidden;
  }

  .planet-entry:hover {
    background: #161b22;
  }

  .planet-entry.active {
    background: #161b22;
  }

  .planet-entry-header {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
  }

  .planet-image {
    border-radius: 4px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .planet-entry-info {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
    flex: 1;
  }

  .planet-entry-name {
    font-size: 0.85rem;
    color: #e6edf3;
    font-weight: bold;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .planet-entry-meta {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }

  .planet-entry-stats {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }

  .tag {
    font-size: 0.65rem;
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    background: #21262d;
    color: #8b949e;
    text-transform: capitalize;
  }

  .tag.special {
    background: #1a2332;
    color: #58a6ff;
  }

  .tag.env-safe {
    background: #0d2818;
    color: #3fb950;
  }

  .tag.env-marginal {
    background: #2a2000;
    color: #d29922;
  }

  .tag.env-harsh {
    background: #2a0a0a;
    color: #f85149;
  }

  .mini-stat {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .mini-stat.warn {
    color: #f85149;
  }

  .planet-detail {
    padding: 0 0.75rem 0.75rem;
    border-top: 1px solid #30363d;
    margin-top: 0;
    padding-top: 0.75rem;
  }

  .no-pointer {
    pointer-events: none;
  }

  .no-pointer :global(*) {
    pointer-events: auto;
  }

  .unowned-detail {
    padding: 0 0.75rem 0.75rem;
  }

  .unowned-detail p {
    margin: 0.25rem 0;
    font-size: 0.8rem;
    color: #8b949e;
  }

  .unowned-stat {
    font-size: 0.8rem;
    color: #8b949e;
  }

  .unowned-label {
    font-style: italic;
  }

  .owner-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 0.35rem;
    vertical-align: middle;
  }

  .colonize-btn {
    margin-top: 0.5rem;
    padding: 0.3rem 0.8rem;
    background: #238636;
    border: 1px solid #238636;
    color: #ffffff;
    border-radius: 4px;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.8rem;
  }

  .land-inline-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.3rem;
  }

  .land-count-input {
    width: 3rem;
    padding: 0.2rem 0.3rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    color: #c9d1d9;
    font-family: inherit;
    font-size: 0.75rem;
  }

  .land-count-label {
    font-size: 0.7rem;
    color: #8b949e;
  }

  .land-btn {
    padding: 0.2rem 0.5rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    color: #c9d1d9;
    font-family: inherit;
    font-size: 0.7rem;
    cursor: pointer;
  }

  .land-btn:hover {
    background: #30363d;
  }

  .invasion-row {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    margin-top: 0.5rem;
    padding-top: 0.4rem;
    border-top: 1px solid #30363d;
  }

  .invasion-stats {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }

  .inv-troops {
    color: #58a6ff !important;
  }

  .inv-def {
    color: #f85149 !important;
  }

  .invade-btn {
    padding: 0.25rem 0.6rem;
    background: #da3633;
    border: 1px solid #da3633;
    color: #ffffff;
    border-radius: 3px;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.75rem;
  }

  .invade-btn:hover {
    background: #f85149;
  }

  .inv-ready {
    display: block;
    margin-top: 0.5rem;
    font-size: 0.7rem;
    color: #d29922;
    font-style: italic;
  }
</style>
