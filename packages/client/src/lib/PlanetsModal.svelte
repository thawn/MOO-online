<script lang="ts">
  import { untrack } from 'svelte';
  import type { PlanetWithStats, Player, PlanetSpecialBonus, DiplomaticState } from '@mooo/shared';
  import {
    ENVIRONMENTS,
    SLIDER_KEYS,
    getEnvironmentTier,
    getPlanetSizeClass,
    calculatePlanetStats,
    calculateResearchOutput,
    isEnvironmentColonizable,
    designHasColonyBase,
    designColonyPodPop,
    designHasTroopPods,
    designHasFTL,
    computeFleetTroops,
    computeShipAttack,
  } from '@mooo/shared';
  import ImageWithFallback from './ImageWithFallback.svelte';
  import InlineRename from './InlineRename.svelte';
  import PlanetPanel from './PlanetPanel.svelte';
  import ConfirmModal from './ConfirmModal.svelte';
  import { queuePlanetUpdate, gameStore } from '../stores/gameStore.js';
  import { api } from '../api/client.js';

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
    planetEnvironments: import('@mooo/shared').ApiPlanetEnvironment[];
    planetSizes: import('@mooo/shared').ApiPlanetSize[];
    techBonuses: Record<string, number>;
    playerColors: Record<number, string>;
    shipDesigns: import('@mooo/shared').ShipDesign[];
    shipComponents: import('@mooo/shared').ShipComponent[];
    ownShips: import('@mooo/shared').Ship[];
    detectedShips: import('@mooo/shared').Ship[];
    opponents: import('@mooo/shared').PlayerPublic[];
    diplomaticStates: DiplomaticState[];
    onClose: () => void;
    onSelectPlanet: (planet: PlanetWithStats) => void;
    onSliderChange: (planetId: number, sliders: Record<string, number>) => void;
  } = $props();

  // War-state confirmation
  let confirmPending = $state<{
    message: string;
    resolve: (confirmed: boolean) => void;
  } | null>(null);

  function checkWarState(opponentId: number): boolean {
    const ds = diplomaticStates.find((d) => d.opponentId === opponentId);
    return ds?.state === 'war';
  }

  function opponentName(opponentId: number): string {
    const opp = opponents.find((o) => o.id === opponentId);
    return opp ? opp.name : `Player ${opponentId}`;
  }

  // Filter state
  let searchQuery = $state('');
  let ownershipFilter = $state<'all' | 'mine' | 'unowned' | 'others'>('mine');
  let envFilter = $state<string>('all');
  let sizeFilter = $state<string>('all');
  let focusFilter = $state<string>('all');
  let sortKey = $state<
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
    | 'defenseOutput'
  >('name');
  let sortAsc = $state(true);

  // Modal-local selected planet id (for expanding one planet's detail panel)
  let selectedPlanetId = $state<number | null>(null);

  const PLANET_SIZES = ['tiny', 'small', 'medium', 'large', 'giant'] as const;

  const FOCUS_LABELS: Record<string, string> = {
    shipResources: 'Ships',
    defenseResources: 'Defense',
    industryResources: 'Industry',
    ecoResources: 'ECO',
    researchResources: 'Research',
  };

  const SORT_LABELS: Record<string, string> = {
    name: 'Name',
    environment: 'Environment',
    population: 'Population',
    gdp: 'GDP',
    industry: 'Industry',
    defense: 'Defense',
    pollution: 'Pollution',
    research: 'Research',
    ship: 'Ship PP',
    eco: 'ECO',
    defenseOutput: 'Defence Prod',
  };

  function toggleSort() {
    sortAsc = !sortAsc;
  }

  const filteredPlanets = $derived(() => {
    let result = planets;

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter((p) => (p.name ?? '').toLowerCase().includes(q));
    }

    if (ownershipFilter === 'mine') {
      const pid = currentPlayerId;
      result = result.filter((p) => p.owner_id === pid);
    } else if (ownershipFilter === 'unowned') {
      result = result.filter((p) => p.owner_id === null);
    } else if (ownershipFilter === 'others') {
      result = result.filter((p) => p.owner_id !== null && p.owner_id !== currentPlayerData.id);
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
        case 'gdp': {
          const aGdp = a.stats?.current_gdp ?? 0;
          const bGdp = b.stats?.current_gdp ?? 0;
          cmp = aGdp - bGdp;
          break;
        }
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
          const aRes = calculateResearchOutput(a, currentPlayerData, planetSpecials, techBonuses);
          const bRes = calculateResearchOutput(b, currentPlayerData, planetSpecials, techBonuses);
          cmp = aRes - bRes;
          break;
        }
        case 'ship': {
          const aShip = (a.shipResources / 100) * (a.stats?.current_gdp ?? 0);
          const bShip = (b.shipResources / 100) * (b.stats?.current_gdp ?? 0);
          cmp = aShip - bShip;
          break;
        }
        case 'eco': {
          const aEco = (a.ecoResources / 100) * (a.stats?.current_gdp ?? 0);
          const bEco = (b.ecoResources / 100) * (b.stats?.current_gdp ?? 0);
          cmp = aEco - bEco;
          break;
        }
        case 'defenseOutput': {
          const aDef = (a.defenseResources / 100) * (a.stats?.current_gdp ?? 0);
          const bDef = (b.defenseResources / 100) * (b.stats?.current_gdp ?? 0);
          cmp = aDef - bDef;
          break;
        }
      }
      return sortAsc ? cmp : -cmp;
    });

    return result;
  });

  function handlePlanetClick(p: PlanetWithStats) {
    selectedPlanetId = selectedPlanetId === p.id ? null : p.id;
    onSelectPlanet(p);
  }

  // Derive colony pod ships at the same star as the selected (expanded) planet
  const selectedPlanetData = $derived(
    selectedPlanetId !== null ? (planets.find((p) => p.id === selectedPlanetId) ?? null) : null
  );

  const colonyPodShipsAtSelectedStar = $derived(
    (() => {
      if (selectedPlanetData === null) return [];
      const allPlanets = planets;
      const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
      const designIds = new Map(shipDesigns.map((d) => [d.id, d]));
      return ownShips
        .filter((s) => {
          if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
          const shipStarId =
            s.location_type === 'planet'
              ? (planetsById.get(s.location_id)?.star_id ?? null)
              : s.location_id;
          if (shipStarId !== selectedPlanetData.star_id) return false;
          const design = s.design ?? designIds.get(s.design_id);
          return !!design && designColonyPodPop(design, shipComponents) > 0;
        })
        .sort((a, b) => {
          const aDesign = a.design ?? designIds.get(a.design_id);
          const bDesign = b.design ?? designIds.get(b.design_id);
          return (
            (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0)
          );
        });
    })()
  );

  let landPodCounts = $state<Record<number, number>>({});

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

  async function handleLandColonists(planetId: number) {
    const count = landPodCounts[planetId] ?? 1;
    const shipIds = colonyPodShipsAtSelectedStar.slice(0, count).map((s) => s.id);
    if (shipIds.length === 0) return;
    try {
      await api.landColonists({
        currentPlayer: currentPlayerId,
        planet_id: planetId,
        ship_ids: shipIds,
      });
      await gameStore.load(currentPlayerId);
    } catch {
      /* ignore */
    }
  }

  // Derive troop pod ships at the same star as the selected (expanded) planet
  const troopShipsAtSelectedStar = $derived(
    (() => {
      if (selectedPlanetData === null) return [];
      const allPlanets = planets;
      const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
      const designIds = new Map(shipDesigns.map((d) => [d.id, d]));
      return ownShips
        .filter((s) => {
          if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
          const shipStarId =
            s.location_type === 'planet'
              ? (s.star_id ?? planetsById.get(s.location_id)?.star_id)
              : s.location_id;
          if (shipStarId !== selectedPlanetData.star_id) return false;
          const design = s.design ?? designIds.get(s.design_id);
          return !!design && designHasTroopPods(design);
        })
        .sort((a, b) => {
          const aDesign = a.design ?? designIds.get(a.design_id);
          const bDesign = b.design ?? designIds.get(b.design_id);
          return (
            (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0)
          );
        });
    })()
  );

  const troopShipsOnSelectedPlanet = $derived(
    (() => {
      if (selectedPlanetData === null) return [];
      return troopShipsAtSelectedStar.filter(
        (s) => s.location_type === 'planet' && s.location_id === selectedPlanetData.id
      );
    })()
  );

  const troopShipsNotOnSelectedPlanet = $derived(
    (() => {
      return troopShipsAtSelectedStar.filter((s) => s.location_type !== 'planet');
    })()
  );

  /** Set of planet IDs whose star systems contain enemy combat ships (blocks invasion). */
  const enemyCombatPlanetIds = $derived(
    new Set<number>(
      (() => {
        const result = new Set<number>();
        for (const s of detectedShips) {
          if (s.location_type === 'transit' || !s.design) continue;
          if (computeShipAttack(s.design.components, shipComponents) <= 0) continue;
          if (s.location_type === 'planet') {
            result.add(s.location_id);
          } else if (s.location_type === 'star') {
            for (const p of planets) {
              if (p.star_id === s.location_id) result.add(p.id);
            }
          }
        }
        return result;
      })()
    )
  );

  const selectedPlanetTroopCount = $derived(
    (() => {
      return computeFleetTroops(troopShipsAtSelectedStar, shipComponents);
    })()
  );

  let invadeCounts = $state<Record<number, number>>({});

  const troopCompEffect = $derived(
    (() => {
      const comp = shipComponents.find((c) => c.name === 'troop_pod');
      return (comp?.effects as { troops?: number } | undefined)?.troops ?? 1;
    })()
  );

  const computedSelectedTroopCount = (planetId: number): number => {
    const count = invadeCounts[planetId] ?? 1;
    // Each ship has its own troop pod count; take the first N ships' pods
    const available = troopShipsNotOnSelectedPlanet;
    const selected = available.slice(0, count);
    return computeFleetTroops(selected, shipComponents);
  };

  async function handleLandTroops(planetId: number) {
    const targetPlanet = planets.find((p) => p.id === planetId);
    if (targetPlanet?.owner_id != null && !checkWarState(targetPlanet.owner_id)) {
      const confirmed = await new Promise<boolean>((resolve) => {
        confirmPending = {
          message: `You are not at war with ${opponentName(targetPlanet.owner_id!)}. Invading their planet will likely trigger hostilities and severely damage diplomatic relations. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
    }
    const count = invadeCounts[planetId] ?? 1;
    if (count <= 0) return;
    try {
      const shipIds = troopShipsNotOnSelectedPlanet.slice(0, count).map((s) => s.id);
      await api.landTroops({
        currentPlayer: currentPlayerId,
        ship_ids: shipIds,
        dest_planet_id: planetId,
      });
      await gameStore.load(currentPlayerId);
    } catch {
      /* ignore */
    }
  }

  const colonyShipAtSelectedStar = $derived(() => {
    if (selectedPlanetData === null) return null;
    const allPlanets = planets;
    const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
    const candidates = ownShips
      .filter((s) => {
        if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
        const shipStarId =
          s.location_type === 'planet'
            ? (planetsById.get(s.location_id)?.star_id ?? null)
            : s.location_id;
        if (!s.design || !designHasColonyBase(s.design)) return false;
        return shipStarId === selectedPlanetData.star_id;
      })
      .sort((a, b) => (designHasFTL(a.design!) ? 1 : 0) - (designHasFTL(b.design!) ? 1 : 0));
    return candidates[0] ?? null;
  });

  async function handleColonize(planetId: number) {
    const ship = colonyShipAtSelectedStar();
    if (!ship) return;
    try {
      await api.colonize({ currentPlayer: currentPlayerId, ship_id: ship.id, planet_id: planetId });
      await gameStore.load(currentPlayerId);
    } catch {
      /* ignore */
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal planets-modal"
    role="dialog"
    aria-modal="true"
    aria-label="Planets"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
  >
    <div class="modal-header">
      <h2>Planets ({filteredPlanets().length})</h2>
      <button class="close-btn" onclick={onClose} title="Close" aria-label="Close planets modal"
        >&times;</button
      >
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
          {#each PLANET_SIZES as sz}
            <option value={sz}>{sz}</option>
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
          {sortAsc ? '↑' : '↓'}
        </button>
      </div>
    </div>

    <div class="planet-list">
      {#each filteredPlanets() as p (p.id)}
        {@const pOwnerColor = playerColors[p.owner_id ?? -1] ?? '#8b949e'}
        {@const isActive = selectedPlanetId === p.id}
        {@const pStats = calculatePlanetStats(p, currentPlayerData, planetSpecials)}
        <div class="planet-entry" class:active={isActive} style="border-left-color: {pOwnerColor}">
          <div
            class="planet-entry-header"
            onclick={() => handlePlanetClick(p)}
            role="button"
            tabindex="0"
          >
            <ImageWithFallback
              className="planet-image {getPlanetSizeClass(p.size)}"
              src="/images/planets/{p.environment}.jpg"
              alt="{p.environment} {p.size} planet"
              fallback="/images/planets/terran.jpg"
            />
            <div class="planet-entry-info">
              <span class="planet-entry-name"
                >{#if p.owner_id === currentPlayerId}<InlineRename
                    value={p.name ?? ''}
                    onSave={(n) => queuePlanetUpdate(p.id, 'name', n)}
                  />{:else}<span ondblclick={(e) => e.stopPropagation()} role="presentation"
                    >{p.name}</span
                  >{/if}</span
              >
              <div class="planet-entry-meta">
                <span class="tag">{p.size}</span>
                <span
                  class="tag env-{getEnvironmentTier(
                    p.environment,
                    currentPlayerData.colonizable_env
                  )}">{p.environment}</span
                >
                {#if p.special !== 'none'}
                  {#each p.special.split(',').map((s) => s.trim()) as sp}
                    <span
                      class="tag special"
                      title={planetSpecials.find((si) => si.special === sp)?.description ?? sp}
                      >{sp}</span
                    >
                  {/each}
                {/if}
              </div>
              <div class="planet-entry-stats">
                <span class="mini-stat" title="Population / Max Pop"
                  >👤 {p.population.toFixed(1)} / {p.max_pop.toFixed(1)}</span
                >
                <span class="mini-stat" title="Industry">⚙️ {p.industry.toFixed(1)}</span>
                <span class="mini-stat" title="Defense">🛡️ {p.defense.toFixed(1)}</span>
                <span class="mini-stat" title="GDP">💰 {pStats.current_gdp.toFixed(1)}</span>
                <span class="mini-stat" title="Stationed Troops"
                  >🗡 {(p.troops ?? 0).toFixed(1)}</span
                >
                {#if p.pollution > 0}
                  <span class="mini-stat warn" title="Pollution">☢️ {p.pollution.toFixed(2)}</span>
                {/if}
                {#if p.terraform_progress != null && p.terraform_progress > 0}
                  <span class="mini-stat" title="Terraforming in progress">🌱</span>
                {/if}
              </div>
              {#if p.owner_id === currentPlayerId && isActive && colonyPodShipsAtSelectedStar.length > 0}
                <div class="land-inline-row">
                  {#if colonyPodShipsAtSelectedStar.length > 1}
                    <input
                      type="number"
                      class="land-count-input"
                      min="1"
                      max={colonyPodShipsAtSelectedStar.length}
                      value={landPodCounts[p.id] ?? 1}
                      onclick={(e) => e.stopPropagation()}
                      oninput={(e) => {
                        const v = Math.min(
                          colonyPodShipsAtSelectedStar.length,
                          Math.max(1, Number((e.currentTarget as HTMLInputElement).value))
                        );
                        landPodCounts = { ...landPodCounts, [p.id]: v };
                      }}
                      title={`Pods to land on ${p.name ?? ''}`}
                    />
                    <span class="land-count-label"
                      >pod{(landPodCounts[p.id] ?? 1) > 1 ? 's' : ''}</span
                    >
                  {/if}
                  <button
                    class="land-btn"
                    onclick={(e) => {
                      e.stopPropagation();
                      handleLandColonists(p.id);
                    }}
                    title={`Land colonists from ${colonyPodShipsAtSelectedStar.length} colony pod${colonyPodShipsAtSelectedStar.length > 1 ? 's' : ''} onto ${p.name ?? ''}`}
                    >Land Colonists</button
                  >
                </div>
              {/if}
            </div>
          </div>
          {#if isActive}
            {#if p.owner_id === currentPlayerId}
              <div class="planet-detail no-pointer">
                <PlanetPanel
                  planet={p}
                  player={currentPlayerData}
                  {planetSpecials}
                  {planetEnvironments}
                  {planetSizes}
                  {techBonuses}
                  onsliderchange={(planetId, sliders) => {
                    onSliderChange(planetId, sliders);
                  }}
                />
              </div>
            {:else}
              <div class="planet-detail unowned-detail no-pointer">
                {#if p.max_pop != null}
                  <p class="unowned-stat">Max Pop: {p.max_pop.toFixed(1)}</p>
                {/if}
                {#if p.owner_id === null}
                  <p class="unowned-label">Uncolonized</p>
                  {@const isColonizable = isEnvironmentColonizable(
                    p.environment,
                    currentPlayerData
                  )}
                  {#if colonyShipAtSelectedStar() !== null && isColonizable}
                    <button
                      class="primary colonize-btn"
                      onclick={(e) => {
                        e.stopPropagation();
                        handleColonize(p.id);
                      }}
                      title="Use colony ship to colonize this planet"
                    >
                      Colonize
                    </button>
                  {:else if colonyShipAtSelectedStar() !== null && !isColonizable}
                    <p class="unowned-label">Cannot colonize {p.environment} world</p>
                  {/if}
                {:else}
                  {@const owner = opponents.find((o) => o.id === p.owner_id)}
                  <p class="unowned-label">
                    <span class="owner-dot" style="background: {pOwnerColor}"></span>
                    {owner ? `Owned by ${owner.name}` : `Owned by Player ${p.owner_id}`}
                  </p>
                  {#if troopShipsNotOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id)}
                    <div class="invasion-row">
                      <div class="invasion-stats">
                        <span
                          class="mini-stat inv-troops"
                          title="Attacking troops from selected pods"
                        >
                          {computedSelectedTroopCount(p.id).toFixed(1)} attacking
                        </span>
                        <span class="mini-stat inv-def" title="Defender's defending troops">
                          vs {(p.troops ?? 0).toFixed(1)} defending
                        </span>
                      </div>
                      <div class="land-inline-row">
                        <input
                          type="number"
                          class="land-count-input"
                          min="1"
                          max={troopShipsNotOnSelectedPlanet.length}
                          value={invadeCounts[p.id] ?? 1}
                          onclick={(e) => e.stopPropagation()}
                          oninput={(e) => {
                            const v = Math.min(
                              troopShipsNotOnSelectedPlanet.length,
                              Math.max(1, Number((e.currentTarget as HTMLInputElement).value))
                            );
                            invadeCounts = { ...invadeCounts, [p.id]: v };
                          }}
                          title={`Pods to land`}
                        />
                        <span class="land-count-label"
                          >pod{(invadeCounts[p.id] ?? 1) > 1 ? 's' : ''}</span
                        >
                        <button
                          class="primary invade-btn"
                          onclick={(e) => {
                            e.stopPropagation();
                            handleLandTroops(p.id);
                          }}
                          title="Send selected troop pods to orbit this planet for invasion next turn"
                        >
                          Invade
                        </button>
                      </div>
                    </div>
                  {/if}
                  {#if troopShipsOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id)}
                    <span
                      class="inv-ready"
                      title="Troop ships are orbiting — invasion will trigger next turn"
                    >
                      {troopShipsOnSelectedPlanet.length} pod{troopShipsOnSelectedPlanet.length > 1
                        ? 's'
                        : ''} orbiting (invade next turn)
                    </span>
                  {/if}
                {/if}
              </div>
            {/if}
          {/if}
        </div>
      {/each}
    </div>
  </div>
</div>

{#if confirmPending}
  <ConfirmModal
    message={confirmPending.message}
    onConfirm={() => {
      confirmPending?.resolve(true);
      confirmPending = null;
    }}
    onCancel={() => {
      confirmPending?.resolve(false);
      confirmPending = null;
    }}
  />
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .modal {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1.5rem;
    width: min(100%, calc(100vw - 2rem));
    max-width: 95vw;
    max-height: 90vh;
    overflow-y: auto;
    color: #c9d1d9;
    font-family: inherit;
  }

  .modal-header {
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
      width: 98vw !important;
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
    width: 36px;
    height: 36px;
    border-radius: 4px;
    object-fit: cover;
    flex-shrink: 0;
  }

  .planet-image.tiny {
    width: 20px;
    height: 20px;
  }

  .planet-image.small {
    width: 28px;
    height: 28px;
  }

  .planet-image.giant {
    width: 44px;
    height: 44px;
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
