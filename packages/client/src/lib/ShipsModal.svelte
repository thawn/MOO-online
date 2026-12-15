<script lang="ts">
  import type {
    Ship,
    ShipHullSize,
    ShipComponent,
    Star,
    PlanetWithStats,
    Player,
    ShipDesign,
  } from '@mooo/shared';
  import { computeShipUpkeep } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId } from '../stores/gameStore.js';
  import ShipDesignModal from './ShipDesignModal.svelte';
  import { filterAndSortShips, toggleSort } from './shipList.js';
  import type { ShipSortKey } from './shipList.js';

  let {
    ships,
    stars = [],
    planets = [],
    player = null,
    hullSizes = [],
    shipComponents = [],
    shipDesigns = [],
    researchedTechIds = [],
    researchedTechNames = [],
    currentPlayer,
    onClose = (() => {}) as () => void,
    onScrap = (() => {}) as () => void,
    onDesignSaved = (() => {}) as () => void,
    onselectstar = (() => {}) as (starId: number) => void,
  }: {
    ships: Ship[];
    stars?: Star[];
    planets?: PlanetWithStats[];
    player?: Player | null;
    hullSizes?: ShipHullSize[];
    shipComponents?: ShipComponent[];
    shipDesigns: ShipDesign[];
    researchedTechIds: number[];
    researchedTechNames: string[];
    currentPlayer: number;
    onClose: () => void;
    onScrap: () => void;
    onDesignSaved: () => void;
    onselectstar: (starId: number) => void;
  } = $props();

  let error = $state('');
  let scrappingId = $state<number | null>(null);
  let showingDesigns = $state(false);

  // Sort state
  let shipSortKey = $state<ShipSortKey>('name');
  let shipSortAsc = $state(true);

  // Filter state
  let locationFilter = $state<'all' | 'star' | 'planet' | 'transit'>('all');

  function toggleShipSort(key: ShipSortKey) {
    const { key: newKey, asc: newAsc } = toggleSort(shipSortKey, shipSortAsc, key);
    shipSortKey = newKey;
    shipSortAsc = newAsc;
  }

  const starsById = $derived(new Map(stars.map((s) => [s.id, s])));
  const planetsById = $derived(new Map(planets.map((p) => [p.id, p])))!;
  const ownedPlanetIds = $derived(
    new Set(planets.filter((p) => p.owner_id === currentPlayer).map((p) => p.id))
  );
  const ownedStarIds = $derived(
    new Set(planets.filter((p) => p.owner_id === currentPlayer).map((p) => p.star_id))
  );
  const opponentStarIds = $derived(
    new Set(
      planets
        .filter((p) => p.owner_id !== null && p.owner_id !== currentPlayer)
        .map((p) => p.star_id)
    )
  );

  const getShipLocation = (ship: Ship): string => {
    if (ship.location_type === 'transit') {
      const dest = starsById.get(ship.dest_star_id ?? 0);
      return `Transit to ${dest?.name ?? '?'}`;
    }
    if (ship.location_type === 'planet') {
      const planet = planetsById.get(ship.location_id);
      return planet?.name ?? `Planet ${ship.location_id}`;
    }
    const star = starsById.get(ship.location_id);
    return star?.name ?? `Star ${ship.location_id}`;
  };

  const getShipStarId = (ship: Ship): number | null => {
    if (ship.location_type === 'star') return ship.location_id;
    if (ship.location_type === 'transit') return ship.dest_star_id ?? null;
    const planet = planetsById.get(ship.location_id);
    return planet?.star_id ?? null;
  };

  const getShipUpkeep = (ship: Ship): number => {
    if (!ship.design) return 0;
    const isOwnStar =
      ship.location_type === 'planet'
        ? ownedPlanetIds.has(ship.location_id)
        : ship.location_type === 'star'
          ? ownedStarIds.has(ship.location_id)
          : false;
    const isTransit = ship.location_type === 'transit';
    const isNeutralStar =
      !isTransit && ship.location_type === 'star'
        ? !ownedStarIds.has(ship.location_id) && !opponentStarIds.has(ship.location_id)
        : !isTransit && ship.location_type === 'planet'
          ? !ownedPlanetIds.has(ship.location_id)
          : false;
    return computeShipUpkeep(
      { ...ship, design: ship.design },
      isOwnStar,
      isNeutralStar,
      isTransit,
      ship.is_blockading,
      hullSizes,
      shipComponents
    );
  };

  const totalUpkeep = $derived(ships.reduce((sum, s) => sum + getShipUpkeep(s), 0));
  const netCredits = $derived((player?.credits ?? 0) - totalUpkeep);

  async function handleScrap(shipId: number) {
    try {
      error = '';
      scrappingId = shipId;
      await api.scrapShip({ currentPlayer, ship_id: shipId });
      scrappingId = null;
      onScrap();
    } catch (e: any) {
      error = e.message ?? 'Failed to scrap ship';
      scrappingId = null;
    }
  }

  const sortedShips = $derived.by(() => {
    return filterAndSortShips(
      ships,
      currentPlayer,
      locationFilter,
      shipSortKey,
      shipSortAsc,
      getShipLocation,
      getShipUpkeep
    );
  });
</script>

{#if showingDesigns}
  <ShipDesignModal
    {currentPlayer}
    {shipDesigns}
    {hullSizes}
    allShipComponents={shipComponents}
    {researchedTechIds}
    {researchedTechNames}
    {onClose}
    {onDesignSaved}
    onBack={() => (showingDesigns = false)}
  />
{:else}
  <div class="modal-backdrop" role="presentation" onclick={onClose}>
    <div
      class="modal"
      role="dialog"
      aria-modal="true"
      aria-label="Ships"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div class="modal-header">
        <h2>Ships ({sortedShips.length})</h2>
        <div class="header-actions">
          <button class="designs-btn" onclick={() => (showingDesigns = true)}>Ship Designs</button>
          <button class="close-btn" onclick={onClose} aria-label="Close">&times;</button>
        </div>
      </div>

      {#if error}
        <div class="error-message">{error}</div>
      {/if}

      <div class="credits-summary">
        <span class="credits-label">Credits:</span>
        <span class="credits-value">{(player?.credits ?? 0).toFixed(1)}</span>
        <span class="upkeep-label">Upkeep/turn:</span>
        <span class="upkeep-value">{totalUpkeep.toFixed(1)}</span>
        <span class="net-label">Net:</span>
        <span class="net-value {netCredits < 0 ? 'negative' : netCredits > 0 ? 'positive' : ''}"
          >{netCredits.toFixed(1)}</span
        >
      </div>

      {#if sortedShips.length === 0}
        <div class="empty-message">No ships in the fleet.</div>
      {:else}
        <table class="ships-table">
          <thead>
            <tr>
              <th
                class:sortable={true}
                class:active={shipSortKey === 'name'}
                onclick={() => toggleShipSort('name')}
              >
                Name{shipSortKey === 'name' ? (shipSortAsc ? ' ↑' : ' ↓') : ''}
              </th>
              <th
                class:sortable={true}
                class:active={shipSortKey === 'design'}
                onclick={() => toggleShipSort('design')}
              >
                Design{shipSortKey === 'design' ? (shipSortAsc ? ' ↑' : ' ↓') : ''}
              </th>
              <th
                class:sortable={true}
                class:active={shipSortKey === 'hp'}
                onclick={() => toggleShipSort('hp')}
              >
                HP{shipSortKey === 'hp' ? (shipSortAsc ? ' ↑' : ' ↓') : ''}
              </th>
              <th>
                Location{shipSortKey === 'location' ? (shipSortAsc ? ' ↑' : ' ↓') : ''}
                <select
                  value={locationFilter}
                  onchange={(e) =>
                    (locationFilter = (e.target as HTMLSelectElement)
                      .value as typeof locationFilter)}
                  onclick={(e) => e.stopPropagation()}
                >
                  <option value="all">All Locations</option>
                  <option value="star">Star Systems</option>
                  <option value="planet">Orbiting Planets</option>
                  <option value="transit">In Transit</option>
                </select>
              </th>
              <th
                class:sortable={true}
                class:active={shipSortKey === 'upkeep'}
                onclick={() => toggleShipSort('upkeep')}
              >
                Upkeep{shipSortKey === 'upkeep' ? (shipSortAsc ? ' ↑' : ' ↓') : ''}
              </th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each sortedShips as ship (ship.id)}
              <tr class="ship-row">
                <td>{ship.name}</td>
                <td class="design-cell">
                  <span class="hull-tag {ship.design?.hull_size}"
                    >{ship.design?.hull_size ?? '?'}</span
                  >
                </td>
                <td class="hp-cell">
                  <span class="hp-text {ship.hp < ship.max_hp ? 'damaged' : ''}"
                    >{ship.hp}/{ship.max_hp}</span
                  >
                </td>
                <td class="location-cell"
                  >{#if getShipStarId(ship) != null}<button
                      type="button"
                      class="location-link"
                      onclick={() => {
                        const sid = getShipStarId(ship);
                        if (sid) {
                          onselectstar(sid);
                          onClose();
                        }
                      }}>{getShipLocation(ship)}</button
                    >{:else}{getShipLocation(ship)}{/if}</td
                >
                <td class="upkeep-cell">{getShipUpkeep(ship).toFixed(1)}</td>
                <td>
                  <button
                    class="scrap-btn"
                    onclick={() => handleScrap(ship.id)}
                    disabled={scrappingId === ship.id}
                  >
                    {scrappingId === ship.id ? '...' : 'Scrap'}
                  </button>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    width: min(720px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.75rem;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e6edf3;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .designs-btn {
    padding: 0.35rem 0.8rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.85rem;
  }

  .designs-btn:hover {
    background: #30363d;
  }

  .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }

  .error-message {
    padding: 0.5rem 0.75rem;
    margin-bottom: 0.5rem;
    background: #3d1f1f;
    border: 1px solid #f85149;
    border-radius: 4px;
    color: #f85149;
    font-size: 0.8rem;
    font-family: monospace;
  }

  .credits-summary {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.75rem;
    margin-bottom: 0.75rem;
    background: #161b22;
    border-radius: 4px;
    font-family: monospace;
    font-size: 0.85rem;
    color: #c9d1d9;
  }

  .credits-label {
    opacity: 0.7;
  }

  .credits-value {
    color: #e3b341;
    font-weight: bold;
  }

  .upkeep-label {
    opacity: 0.7;
  }

  .upkeep-value {
    color: #f85149;
    font-weight: bold;
  }

  .net-label {
    opacity: 0.7;
  }

  .net-value {
    font-weight: bold;
  }

  .net-value.negative {
    color: #f85149;
  }

  .net-value.positive {
    color: #3fb950;
  }

  .empty-message {
    text-align: center;
    padding: 2rem;
    color: #6b7b8d;
    font-family: monospace;
    font-size: 0.85rem;
  }

  .ships-table {
    width: 100%;
    border-collapse: collapse;
    font-family: monospace;
    font-size: 0.8rem;
  }

  .ships-table thead th {
    text-align: left;
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid #30363d;
    color: #8b949e;
    font-weight: normal;
    font-size: 0.75rem;
    text-transform: uppercase;
  }

  .ships-table thead th.sortable {
    cursor: pointer;
    user-select: none;
  }

  .ships-table thead th.sortable:hover {
    color: #c9d1d9;
  }

  .ships-table thead th.sortable.active {
    color: #58a6ff;
  }

  .ships-table thead th select {
    margin-top: 0.25rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #8b949e;
    font-size: 0.7rem;
    font-family: monospace;
    padding: 0.1rem 0.25rem;
  }

  .ships-table thead th select:hover {
    border-color: #58a6ff;
  }

  .ship-row td {
    padding: 0.35rem 0.5rem;
    border-bottom: 1px solid #21262d;
    color: #c9d1d9;
    vertical-align: middle;
  }

  .design-cell {
    text-align: center;
  }

  .hull-tag {
    display: inline-block;
    padding: 0.1rem 0.35rem;
    background: #21262d;
    border-radius: 3px;
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
  }

  .hull-tag.tiny {
    color: #a5d6ff;
  }
  .hull-tag.small {
    color: #79c0ff;
  }
  .hull-tag.medium {
    color: #58a6ff;
  }
  .hull-tag.large {
    color: #d2a8ff;
  }
  .hull-tag.huge {
    color: #f778ba;
  }
  .hull-tag.gigantic {
    color: #ff7b72;
  }

  .hp-cell {
    text-align: center;
  }

  .hp-text {
    color: #3fb950;
  }

  .hp-text.damaged {
    color: #d29922;
  }

  .location-cell {
    color: #8b949e;
  }

  .location-link {
    cursor: pointer;
    color: #58a6ff;
  }

  .location-link:hover {
    color: #79c0ff;
  }

  .upkeep-cell {
    text-align: right;
    color: #f85149;
    font-variant-numeric: tabular-nums;
  }

  .scrap-btn {
    background: none;
    border: 1px solid #f85149;
    color: #f85149;
    font-size: 0.7rem;
    font-family: monospace;
    padding: 0.2rem 0.5rem;
    border-radius: 3px;
    cursor: pointer;
    transition: all 0.15s;
  }

  .scrap-btn:hover:not(:disabled) {
    background: #f85149;
    color: #fff;
  }

  .scrap-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
