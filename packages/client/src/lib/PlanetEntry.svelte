<script lang="ts">
  import type {
    PlanetWithStats,
    Player,
    PlayerPublic,
    PlanetSpecialBonus,
    PlanetEnvironmentConfig,
    PlanetSizeConfig,
    SliderKey,
    Ship,
    EffectivePlanetAllocation,
  } from '@mooo/shared';
  import {
    calculatePlanetStats,
    getEnvironmentTier,
    getPlanetSizeClass,
    isEnvironmentColonizable,
    resolveEffectiveGovernorAssignment,
    GOVERNOR_TYPES,
  } from '@mooo/shared';
  import { Coins, Factory, Radiation, Shield, Sprout, Sword, User } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import ImageWithFallback from './ImageWithFallback.svelte';
  import InlineRename from './InlineRename.svelte';
  import PlanetPanel from './PlanetPanel.svelte';
  import { opponentName } from './diplomacy.js';
  import { setPlanetDefenseTarget, setPlanetGovernor } from './governorActions.js';

  interface Props {
    planet: PlanetWithStats;
    currentPlayerId: number;
    currentPlayerData: Player | null;
    playerColors: Record<number, string>;
    opponents: PlayerPublic[];
    planetSpecials: PlanetSpecialBonus[];
    planetEnvironments: PlanetEnvironmentConfig[];
    planetSizes: PlanetSizeConfig[];
    techBonuses: Record<string, number>;
    isActive: boolean;
    loading: boolean;
    colonyPodShips: Ship[];
    landPodCounts: Record<number, number>;
    invadeCounts: Record<number, number>;
    troopPodShipsNotOnSelectedPlanet: Ship[];
    troopPodShipsOnSelectedPlanet: Ship[];
    enemyCombatPlanetIds: Set<number>;
    colonyShip: Ship | null;
    landColonistsMode?: 'always' | 'active';
    isStandDown?: boolean;
    highlightSlider?: SliderKey | null;
    computedSelectedTroopCount: (planetId: number) => number;
    onSelect: () => void;
    onRename: (planetId: number, name: string) => void;
    onLandColonists: (planetId: number) => void;
    onLandTroops: (planetId: number) => void;
    onColonize: (planetId: number, shipId: number) => void;
    onLandPodCountChange: (planetId: number, count: number) => void;
    onInvadeCountChange: (planetId: number, count: number) => void;
    onSliderChange: (planetId: number, sliders: Record<SliderKey, number>) => void;
    starGovernor?: string;
    starGovernorDefenseTarget?: number;
    planetAllocation?: EffectivePlanetAllocation;
  }

  let {
    planet: p,
    currentPlayerId,
    currentPlayerData,
    playerColors,
    opponents,
    planetSpecials,
    planetEnvironments,
    planetSizes,
    techBonuses,
    isActive,
    loading,
    colonyPodShips,
    landPodCounts,
    invadeCounts,
    troopPodShipsNotOnSelectedPlanet,
    troopPodShipsOnSelectedPlanet,
    enemyCombatPlanetIds,
    colonyShip,
    landColonistsMode = 'always',
    isStandDown = false,
    highlightSlider = null,
    computedSelectedTroopCount,
    onSelect,
    onRename,
    onLandColonists,
    onLandTroops,
    onColonize,
    onLandPodCountChange,
    onInvadeCountChange,
    onSliderChange,
    starGovernor = 'inherit',
    starGovernorDefenseTarget = 1,
    planetAllocation,
  }: Props = $props();

  const ownerColor = $derived(playerColors[p.owner_id ?? -1] ?? '#8b949e');
  const effectivePlanet = $derived(
    planetAllocation ? { ...p, ...planetAllocation.sliders, focus: planetAllocation.focus } : p
  );
  const stats = $derived(
    currentPlayerData
      ? calculatePlanetStats(effectivePlanet, currentPlayerData, planetSpecials, techBonuses)
      : null
  );
  const isOwned = $derived(p.owner_id === currentPlayerId);
  const governorsEnabled = $derived((currentPlayerData?.governors_enabled ?? 0) > 0);
  const effectiveGovernorInfo = $derived(
    isOwned && currentPlayerData
      ? resolveEffectiveGovernorAssignment(
          p,
          {
            governor: starGovernor,
            governor_defense_target: starGovernorDefenseTarget,
          },
          currentPlayerData
        )
      : null
  );
  const effectiveGovernor = $derived(effectiveGovernorInfo?.governor ?? null);
  const governorLabels: Record<string, string> = {
    ship: 'Ship',
    defense: 'Defense',
    research: 'Research',
    terraform: 'Terraform',
  };
  const governorBadge = $derived(
    effectiveGovernorInfo
      ? effectiveGovernorInfo.governor === 'defense'
        ? `Defense ${effectiveGovernorInfo.defenseTarget}`
        : governorLabels[effectiveGovernorInfo.governor]
      : 'No governor'
  );
  let governorMenuOpen = $state(false);
  let governorWrapEl: HTMLDivElement | undefined = $state();
  function handleWindowClick(e: MouseEvent) {
    if (!governorMenuOpen) return;
    const target = e.target as Node | null;
    if (governorWrapEl && target && governorWrapEl.contains(target)) return;
    governorMenuOpen = false;
  }
  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') governorMenuOpen = false;
  }
  async function chooseGovernor(value: string) {
    governorMenuOpen = value === 'defense';
    try {
      await setPlanetGovernor(currentPlayerId, p.id, value);
    } catch {
      // Keep current assignment if the server rejects it.
    }
  }
  async function chooseDefenseTarget(target: number) {
    try {
      await setPlanetDefenseTarget(currentPlayerId, p.id, target);
    } catch {
      // Keep current target if the server rejects it.
    }
  }
  const isColonizable = $derived(
    currentPlayerData !== null && isEnvironmentColonizable(p.environment, currentPlayerData)
  );
  const showLandColonists = $derived(
    isOwned && colonyPodShips.length > 0 && (landColonistsMode === 'always' || isActive)
  );
  const landPodCount = $derived(landPodCounts[p.id] ?? 1);
  const invadeCount = $derived(invadeCounts[p.id] ?? 1);
</script>

<svelte:window onclickcapture={handleWindowClick} onkeydown={handleWindowKeydown} />

<div class="planet-entry" class:active={isActive} style="border-left-color: {ownerColor}">
  <div
    class="planet-entry-header"
    onclick={onSelect}
    role="button"
    tabindex="0"
    onkeydown={(e) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onSelect();
      }
    }}
  >
    <div class="planet-symbol-wrap">
      <button
        type="button"
        class="planet-symbol-btn"
        title="Select planet {p.name ?? ''}"
        aria-label="Select planet {p.name ?? ''}"
        onclick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <ImageWithFallback
          className="planet-image {getPlanetSizeClass(p.size)}"
          src="/images/planets/{p.environment}.jpg"
          alt="{p.environment} {p.size} planet"
          fallback="/images/planets/terran.jpg"
        />
      </button>
    </div>
    <div class="planet-entry-info">
      <div class="planet-name-row">
        <span class="planet-entry-name">
          {#if isOwned}
            <InlineRename value={p.name ?? ''} onSave={(n) => onRename(p.id, n)} />
          {:else}
            <span ondblclick={(e) => e.stopPropagation()} role="presentation">{p.name}</span>
          {/if}
        </span>
        {#if isOwned && governorsEnabled}
          <div class="planet-governor-wrap" bind:this={governorWrapEl}>
            <button
              type="button"
              class="governor-badge"
              class:no-governor={!effectiveGovernor}
              data-governor-chooser="planet"
              title="Click to choose governor"
              aria-label="Planet {p.name ?? ''} governor"
              onclick={(e) => {
                e.stopPropagation();
                governorMenuOpen = !governorMenuOpen;
              }}
            >
              {governorBadge}
            </button>
            {#if governorMenuOpen}
              <div
                class="governor-menu"
                role="menu"
                onclick={(e) => e.stopPropagation()}
                onkeydown={(e) => e.stopPropagation()}
              >
                <button type="button" onclick={() => chooseGovernor('inherit')}>Inherit</button>
                <button type="button" onclick={() => chooseGovernor('none')}>No governor</button>
                {#each GOVERNOR_TYPES as governor}
                  <button type="button" onclick={() => chooseGovernor(governor)}>
                    {governorLabels[governor]}
                  </button>
                {/each}
                {#if p.governor === 'defense'}
                  <label class="governor-target" onclick={(e) => e.stopPropagation()}>
                    <span>Defenses to build</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={p.governor_defense_target ?? 1}
                      onclick={(e) => e.stopPropagation()}
                      onchange={(e) =>
                        chooseDefenseTarget(Number((e.currentTarget as HTMLInputElement).value))}
                    />
                  </label>
                {/if}
              </div>
            {/if}
          </div>
        {/if}
      </div>
      <div class="planet-entry-meta">
        <span class="tag">{p.size}</span>
        <span
          class="tag env-{getEnvironmentTier(p.environment, currentPlayerData?.colonizable_env)}"
          >{p.environment}</span
        >
        {#if p.special !== 'none'}
          {#each p.special.split(',').map((s) => s.trim()) as sp}
            <span
              class="tag special"
              title={planetSpecials.find((si) => si.special === sp)?.description ?? sp}>{sp}</span
            >
          {/each}
        {/if}
      </div>
      <div class="planet-entry-stats">
        <span class="mini-stat" title="Population / Max Pop"
          ><Icon icon={User} size="1em" /> {p.population.toFixed(1)} / {p.max_pop.toFixed(1)}</span
        >
        <span class="mini-stat" title="Industry"
          ><Icon icon={Factory} size="1em" /> {p.industry.toFixed(1)}</span
        >
        <span class="mini-stat" title="Defense"
          ><Icon icon={Shield} size="1em" /> {p.defense.toFixed(1)}</span
        >
        <span class="mini-stat" title="GDP"
          ><Icon icon={Coins} size="1em" /> {stats ? stats.current_gdp.toFixed(1) : '–'}</span
        >
        <span class="mini-stat" title="Stationed Troops"
          ><Icon icon={Sword} size="1em" /> {(p.troops ?? 0).toFixed(1)}</span
        >
        {#if p.pollution > 0}
          <span class="mini-stat warn" title="Pollution"
            ><Icon icon={Radiation} size="1em" /> {p.pollution.toFixed(2)}</span
          >
        {/if}
        {#if p.terraform_progress != null && p.terraform_progress > 0}
          <span class="mini-stat" title="Terraforming in progress"
            ><Icon icon={Sprout} size="1em" /></span
          >
        {/if}
      </div>
      {#if showLandColonists}
        <div class="land-inline-row">
          {#if colonyPodShips.length > 1}
            <input
              type="number"
              class="land-count-input"
              min="1"
              max={colonyPodShips.length}
              value={landPodCount}
              onclick={(e) => e.stopPropagation()}
              oninput={(e) => {
                const v = Math.min(
                  colonyPodShips.length,
                  Math.max(1, Number((e.currentTarget as HTMLInputElement).value))
                );
                onLandPodCountChange(p.id, v);
              }}
              disabled={loading}
              title={`Pods to land on ${p.name ?? ''}`}
            />
            <span class="land-count-label">pod{landPodCount > 1 ? 's' : ''}</span>
          {/if}
          <button
            class="land-btn"
            onclick={(e) => {
              e.stopPropagation();
              onLandColonists(p.id);
            }}
            disabled={loading}
            title={`Land colonists from ${colonyPodShips.length} colony pod${colonyPodShips.length > 1 ? 's' : ''} onto ${p.name ?? ''}`}
            >Land Colonists</button
          >
        </div>
      {/if}
    </div>
  </div>

  {#if isActive}
    {#if isOwned && currentPlayerData}
      <div class="planet-detail" class:no-pointer={landColonistsMode === 'active'}>
        <PlanetPanel
          planet={p}
          player={currentPlayerData}
          {planetSpecials}
          {planetEnvironments}
          {planetSizes}
          {techBonuses}
          onsliderchange={(planetId, sliders) => onSliderChange(planetId, sliders)}
          {highlightSlider}
          {isStandDown}
          allocation={planetAllocation}
        />
      </div>
    {:else}
      <div class="planet-detail unowned-detail" class:no-pointer={landColonistsMode === 'active'}>
        {#if p.max_pop != null}
          <p class="unowned-stat">Max Pop: {p.max_pop.toFixed(1)}</p>
        {/if}
        {#if p.owner_id === null}
          <p class="unowned-label">Uncolonized</p>
          {#if colonyShip !== null && isColonizable}
            <button
              class="primary colonize-btn"
              onclick={(e) => {
                e.stopPropagation();
                onColonize(p.id, colonyShip.id);
              }}
              disabled={loading}
              title="Use colony ship to colonize this planet"
            >
              Colonize
            </button>
          {:else if colonyShip !== null && !isColonizable}
            <p class="unowned-label">Cannot colonize {p.environment} world</p>
          {/if}
        {:else}
          <p class="unowned-label">
            <span class="owner-dot" style="background: {ownerColor}"></span>
            Owned by {opponentName(opponents, p.owner_id)}
          </p>
          {#if troopPodShipsNotOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id)}
            <div class="invasion-row">
              <div class="invasion-stats">
                <span class="mini-stat inv-troops" title="Attacking troops from selected pods">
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
                  max={troopPodShipsNotOnSelectedPlanet.length}
                  value={invadeCount}
                  onclick={(e) => e.stopPropagation()}
                  oninput={(e) => {
                    const v = Math.min(
                      troopPodShipsNotOnSelectedPlanet.length,
                      Math.max(1, Number((e.currentTarget as HTMLInputElement).value))
                    );
                    onInvadeCountChange(p.id, v);
                  }}
                  title="Pods to land"
                />
                <span class="land-count-label">pod{invadeCount > 1 ? 's' : ''}</span>
                <button
                  class="primary invade-btn"
                  onclick={(e) => {
                    e.stopPropagation();
                    onLandTroops(p.id);
                  }}
                  disabled={loading}
                  title="Send selected troop pods to orbit this planet for invasion next turn"
                >
                  Invade
                </button>
              </div>
            </div>
          {/if}
          {#if troopPodShipsOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id)}
            <span
              class="inv-ready"
              title="Troop ships are orbiting — invasion will trigger next turn"
            >
              {troopPodShipsOnSelectedPlanet.length} pod{troopPodShipsOnSelectedPlanet.length > 1
                ? 's'
                : ''} orbiting (invade next turn)
            </span>
          {/if}
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .planet-entry {
    border: 1px solid #30363d;
    border-left: 3px solid #8b949e;
    border-radius: 4px;
    padding: 0.5rem;
    margin-bottom: 0.5rem;
    cursor: pointer;
    background: #161b22;
  }
  .planet-entry:hover {
    background: #1c2128;
  }
  .planet-entry.active {
    background: #1f2937;
  }
  .planet-entry-header {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
  }
  .planet-entry-info {
    flex: 1;
    min-width: 0;
  }
  .planet-name-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
    margin-bottom: 0.15rem;
  }
  .planet-entry-name {
    display: inline-block;
    font-weight: 600;
    color: #e6edf3;
    min-width: 0;
  }
  .planet-governor-wrap {
    position: relative;
    display: inline-flex;
  }
  .planet-entry-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-bottom: 0.25rem;
  }
  .planet-entry-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    font-size: 0.7rem;
    color: #8b949e;
  }
  .tag {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.4rem;
    font-size: 0.7rem;
  }
  .tag.special {
    border-color: #d29922;
    color: #d29922;
  }
  .tag.env-safe {
    border-color: #3fb950;
    color: #3fb950;
  }
  .tag.env-marginal {
    border-color: #d29922;
    color: #d29922;
  }
  .tag.env-harsh {
    border-color: #f85149;
    color: #f85149;
  }
  .mini-stat {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }
  .mini-stat.warn {
    color: #d29922;
  }
  .land-inline-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    margin-top: 0.35rem;
  }
  .land-count-input {
    width: 3.2rem;
    padding: 0.15rem 0.25rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 3px;
    color: #c9d1d9;
    font-size: 0.7rem;
  }
  .land-count-label {
    font-size: 0.68rem;
    color: #8b949e;
  }
  .land-btn,
  .colonize-btn,
  .invade-btn {
    font-size: 0.7rem;
    padding: 0.2rem 0.5rem;
    border-radius: 3px;
    cursor: pointer;
  }
  .land-btn {
    background: #1f6feb;
    border: 1px solid #388bfd;
    color: #fff;
  }
  .land-btn:disabled,
  .invade-btn:disabled,
  .colonize-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .invade-btn {
    background: #da3633;
    border: 1px solid #f85149;
    color: #fff;
  }
  .colonize-btn {
    margin-top: 0.5rem;
  }
  .planet-detail {
    padding-top: 0.5rem;
    margin-top: 0.5rem;
    border-top: 1px solid #30363d;
  }
  .planet-detail.no-pointer {
    cursor: default;
  }
  .unowned-detail {
    padding: 0.5rem 0.75rem;
  }
  .unowned-stat,
  .unowned-label {
    color: #8b949e;
    font-size: 0.8rem;
    margin: 0.15rem 0;
  }
  .owner-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 0.35rem;
    vertical-align: middle;
  }
  .invasion-row {
    margin-top: 0.35rem;
  }
  .invasion-stats {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 0.25rem;
  }
  .inv-ready {
    display: block;
    margin-top: 0.4rem;
    font-size: 0.72rem;
    color: #79c0ff;
  }

  .planet-symbol-wrap {
    display: inline-flex;
    align-items: center;
  }
  .governor-badge {
    background: #102a43;
    border: 1px solid #58a6ff;
    border-radius: 3px;
    color: #58a6ff;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.62rem;
    line-height: 1.2;
    padding: 0.08rem 0.35rem;
    white-space: nowrap;
  }
  .governor-badge:hover {
    background: #163a5f;
  }
  .governor-badge.no-governor {
    opacity: 0.7;
  }
  .planet-symbol-btn {
    border: none;
    background: transparent;
    padding: 0;
    cursor: pointer;
  }
  .governor-menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    min-width: 7rem;
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.2rem;
  }
  .governor-menu button {
    text-align: left;
    background: transparent;
    border: none;
    color: #c9d1d9;
    padding: 0.25rem 0.4rem;
    font-size: 0.7rem;
    cursor: pointer;
  }
  .governor-menu button:hover {
    background: #21262d;
  }
  .governor-target {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.3rem 0.4rem;
    color: #58a6ff;
    font-size: 0.65rem;
  }
  .governor-target input {
    background: #102a43;
    border: 1px solid #58a6ff;
    border-radius: 3px;
    color: #58a6ff;
    width: 5rem;
    padding: 0.15rem 0.25rem;
  }
</style>
