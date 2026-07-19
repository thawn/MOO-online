<script lang="ts">
  import type {
    PlanetWithStats,
    Ship,
    SliderKey,
    Player,
    PlayerPublic,
    Fleet,
    Star,
    GameStateResponse,
  } from '@mooo/shared';
  import type { WasteWarning } from '@mooo/shared';
  import { getPlanetSizeClass, getEnvironmentTier, calculatePlanetStats } from '@mooo/shared';
  import ImageWithFallback from './ImageWithFallback.svelte';
  import InlineRename from './InlineRename.svelte';
  import PlanetPanel from './PlanetPanel.svelte';
  import ShipPanel from './ShipPanel.svelte';

  interface Props {
    sidebarStarData: Star | null;
    sidebarStarPlanets: PlanetWithStats[];
    sidebarStar: number | null;
    sidebarStarIsOwned: boolean;
    selectedStar: number | null;
    selectedPlanet: PlanetWithStats | null;
    selectedPlanetId: number | null;
    ownedPlanets: PlanetWithStats[];
    exploredPlanets: PlanetWithStats[];
    exploredStarIds: Set<number>;
    ownShips: Ship[];
    detectedShips: Ship[];
    diplomaticStates: import('@mooo/shared').DiplomaticState[];
    fleets: Fleet[];
    currentPlayerId: number;
    currentPlayerData: Player | null;
    opponents: PlayerPublic[];
    movingShipId: number | null;
    hoverDestStar: number | null;
    deploymentSourceStarId: number | null;
    nearestOwnedDistStr: string | null;
    systemFocusSaving: boolean;
    loading: boolean;
    playerColors: Record<number, string>;
    stars: Star[];
    gameConfig: GameStateResponse['config'];
    livePlanetSliders: Record<number, Record<SliderKey, number>>;
    selectedShipId: number | null;
    reachableStarIds: Set<number>;
    emergencyFundingPpByStar: Map<number, number>;
    wasteWarnings: WasteWarning[];
    shipWaste: Map<number, boolean>;
    colonyShipAtStar: Ship | null;
    colonyPodShipsAtStar: Ship[];
    isColonizable: boolean;
    troopPodShipsAtStar: Ship[];
    troopPodShipsOnSelectedPlanet: Ship[];
    troopPodShipsNotOnSelectedPlanet: Ship[];
    enemyCombatPlanetIds: Set<number>;
    landPodCounts: Record<number, number>;
    invadeCounts: Record<number, number>;
    onSelectStar: (starId: number) => void;
    onSelectPlanet: (planet: PlanetWithStats) => void;
    onSetSystemFocus: (starId: number, focus: string | null) => void;
    onSliderChange: (planetId: number, sliders: Record<SliderKey, number>) => void;
    onColonize: (planetId: number, shipId: number) => void;
    onLandColonists: (planetId: number) => void;
    onLandTroops: (planetId: number) => void;
    onMoveStart: (ship: Ship) => void;
    onMoveCancel: () => void;
    onDeploymentStart: (starId: number) => void;
    onDeploymentCancel: () => void;
    changeAllForStarId: number | null;
    onChangeAllStart: (starId: number) => void;
    onChangeAllCancel: () => void;
    onInterceptStart: (shipId: number) => void;
    onBuildComplete: () => void;
    onStarRename: (starId: number, name: string) => void;
    onPlanetRename: (planetId: number, name: string) => void;
    onLandPodCountChange: (planetId: number, count: number) => void;
    onInvadeCountChange: (planetId: number, count: number) => void;
    getHighlightForPlanet: (planetId: number) => SliderKey | null;
    computedSelectedTroopCount: (planetId: number) => number;
  }

  let {
    sidebarStarData,
    sidebarStarPlanets,
    sidebarStar,
    sidebarStarIsOwned,
    selectedStar,
    selectedPlanet,
    selectedPlanetId,
    ownedPlanets,
    exploredPlanets,
    exploredStarIds,
    ownShips,
    detectedShips,
    diplomaticStates,
    fleets,
    currentPlayerId,
    currentPlayerData,
    opponents,
    movingShipId,
    hoverDestStar,
    deploymentSourceStarId,
    nearestOwnedDistStr,
    systemFocusSaving,
    loading,
    playerColors,
    stars,
    gameConfig,
    livePlanetSliders,
    selectedShipId,
    reachableStarIds,
    emergencyFundingPpByStar,
    wasteWarnings,
    shipWaste,
    colonyShipAtStar,
    colonyPodShipsAtStar,
    isColonizable,
    troopPodShipsAtStar,
    troopPodShipsOnSelectedPlanet,
    troopPodShipsNotOnSelectedPlanet,
    enemyCombatPlanetIds,
    landPodCounts,
    invadeCounts,
    onSelectStar,
    onSelectPlanet,
    onSetSystemFocus,
    onSliderChange,
    onColonize,
    onLandColonists,
    onLandTroops,
    onMoveStart,
    onMoveCancel,
    onDeploymentStart,
    onDeploymentCancel,
    changeAllForStarId,
    onChangeAllStart,
    onChangeAllCancel,
    onInterceptStart,
    onBuildComplete,
    onStarRename,
    onPlanetRename,
    onLandPodCountChange,
    onInvadeCountChange,
    getHighlightForPlanet,
    computedSelectedTroopCount,
  }: Props = $props();

  const deploymentTargetStarId = $derived(sidebarStarData?.deployment_target_star_id ?? null);

  const starsDeployingHere = $derived(
    sidebarStar
      ? stars.filter(
          (s) =>
            s.deployment_target_star_id === sidebarStar &&
            ownedPlanets.some((p) => p.star_id === s.id)
        ).length
      : 0
  );

  const isChangeAllMode = $derived(
    changeAllForStarId !== null && changeAllForStarId === sidebarStar
  );

  const unexploredStarConfig = $derived(
    sidebarStar !== null && !exploredStarIds.has(sidebarStar)
      ? (gameConfig.starTypes.find((st) => st.type === sidebarStarData?.type) ?? null)
      : null
  );

  const isStandDownAtStar = $derived(
    sidebarStar !== null &&
      (() => {
        const doOwners = sidebarStarData?.defend_only_owners ?? '';
        return doOwners.split(',').filter(Boolean).map(Number).includes(currentPlayerId);
      })()
  );
</script>

{#if sidebarStarData !== null}
  <div
    class="star-tab"
    class:hovered-target={(movingShipId != null || deploymentSourceStarId != null) &&
      hoverDestStar !== null}
    onclick={() => {
      if (movingShipId == null && deploymentSourceStarId == null) onSelectStar(sidebarStarData.id);
    }}
    role="button"
    tabindex="0"
    onkeydown={(e) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        if (movingShipId == null && deploymentSourceStarId == null)
          onSelectStar(sidebarStarData.id);
      }
    }}
  >
    <ImageWithFallback
      className="star-image star-image-tab"
      src="/images/stars/{sidebarStarData.type}.png"
      alt="{sidebarStarData.type} star"
      fallback="/images/stars/yellow.png"
    />
    <div class="tab-label">
      <span class="tab-name"
        ><InlineRename
          value={sidebarStarData.name ?? ''}
          onSave={(n) => {
            if (movingShipId == null && deploymentSourceStarId == null)
              onStarRename(sidebarStarData.id, n);
          }}
        /></span
      >
      <span class="tab-type">{sidebarStarData.type.replace('-', ' ')}</span>
      {#if movingShipId != null && hoverDestStar !== null}
        <span class="tab-distance">move target</span>
      {:else if deploymentSourceStarId != null && hoverDestStar !== null}
        <span class="tab-distance">deployment target</span>
      {:else if deploymentTargetStarId !== null}
        <span class="tab-distance">deployment target: {deploymentTargetStarId}</span>
      {:else if nearestOwnedDistStr}
        <span class="tab-distance">{nearestOwnedDistStr} from nearest owned system</span>
      {/if}
    </div>
    {#if sidebarStarIsOwned && movingShipId == null && deploymentSourceStarId == null}
      <div class="star-focus-wrapper">
        <label class="star-focus-label" for="star-focus-{sidebarStarData.id}">System focus:</label>
        <select
          id="star-focus-{sidebarStarData.id}"
          class="star-focus-select"
          value={sidebarStarData.system_focus ?? ''}
          disabled={systemFocusSaving}
          onclick={(e) => e.stopPropagation()}
          onchange={(e) =>
            onSetSystemFocus(sidebarStarData.id, (e.target as HTMLSelectElement).value || null)}
        >
          <option value="">Empire Focus</option>
          <option value="industryResources">Industry</option>
          <option value="ecoResources">Ecology</option>
          <option value="researchResources">Research</option>
          <option value="shipResources">Ships</option>
          <option value="defenseResources">Defense</option>
        </select>
      </div>
    {/if}
  </div>
{/if}

{#if sidebarStarPlanets.length > 0}
  <div class="planet-entries">
    {#each sidebarStarPlanets as p (p.id)}
      {@const pOwnerColor = playerColors[p.owner_id ?? -1] ?? '#8b949e'}
      {@const isActive = selectedPlanet?.id === p.id}
      {@const pStats = currentPlayerData
        ? calculatePlanetStats(p, currentPlayerData, gameConfig.planetSpecials)
        : null}
      <div
        class="planet-entry"
        class:active={isActive}
        style="border-left-color: {pOwnerColor}"
        onclick={() => onSelectPlanet(p)}
        role="button"
        tabindex="0"
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            onSelectPlanet(p);
          }
        }}
      >
        <div class="planet-entry-header">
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
                  onSave={(n) => onPlanetRename(p.id, n)}
                />{:else}<span ondblclick={(e) => e.stopPropagation()} role="presentation"
                  >{p.name}</span
                >{/if}</span
            >
            <div class="planet-entry-meta">
              <span class="tag">{p.size}</span>
              <span
                class="tag env-{getEnvironmentTier(
                  p.environment,
                  currentPlayerData?.colonizable_env
                )}">{p.environment}</span
              >
              {#if p.special !== 'none'}
                {#each p.special.split(',').map((s) => s.trim()) as sp}
                  <span
                    class="tag special"
                    title={gameConfig.planetSpecials.find((si) => si.special === sp)?.description ??
                      sp}>{sp}</span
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
              <span class="mini-stat" title="GDP"
                >💰 {pStats ? pStats.current_gdp.toFixed(1) : '–'}</span
              >
              <span class="mini-stat" title="Stationed Troops">🗡 {(p.troops ?? 0).toFixed(1)}</span>
              {#if p.pollution > 0}
                <span class="mini-stat warn" title="Pollution">☢️ {p.pollution.toFixed(2)}</span>
              {/if}
              {#if p.terraform_progress != null && p.terraform_progress > 0}
                <span class="mini-stat" title="Terraforming in progress">🌱</span>
              {/if}
            </div>
            {#if p.owner_id === currentPlayerId && colonyPodShipsAtStar.length > 0}
              <div class="land-inline-row">
                {#if colonyPodShipsAtStar.length > 1}
                  <input
                    type="number"
                    class="land-count-input"
                    min="1"
                    max={colonyPodShipsAtStar.length}
                    value={landPodCounts[p.id] ?? 1}
                    onclick={(e) => e.stopPropagation()}
                    oninput={(e) => {
                      const v = Math.min(
                        colonyPodShipsAtStar.length,
                        Math.max(1, Number((e.currentTarget as HTMLInputElement).value))
                      );
                      onLandPodCountChange(p.id, v);
                    }}
                    disabled={loading}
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
                    onLandColonists(p.id);
                  }}
                  disabled={loading}
                  title={`Land colonists from ${colonyPodShipsAtStar.length} colony pod${colonyPodShipsAtStar.length > 1 ? 's' : ''} onto ${p.name ?? ''}`}
                  >Land Colonists</button
                >
              </div>
            {/if}
          </div>
        </div>
        {#if isActive}
          {#if p.owner_id === currentPlayerId && currentPlayerData}
            <div class="planet-detail">
              <PlanetPanel
                planet={p}
                player={currentPlayerData}
                planetSpecials={gameConfig.planetSpecials}
                planetEnvironments={gameConfig.planetEnvironments}
                planetSizes={gameConfig.planetSizes}
                techBonuses={gameConfig.techBonuses}
                onsliderchange={(planetId, sliders) => {
                  onSliderChange(planetId, sliders);
                }}
                highlightSlider={getHighlightForPlanet(p.id)}
                isStandDown={isStandDownAtStar}
              />
            </div>
          {:else}
            <div class="planet-detail unowned-detail">
              {#if p.max_pop != null}
                <p class="unowned-stat">Max Pop: {p.max_pop.toFixed(1)}</p>
              {/if}
              {#if p.owner_id === null}
                <p class="unowned-label">Uncolonized</p>
                {#if colonyShipAtStar !== null && isColonizable && selectedPlanet?.id === p.id}
                  <button
                    class="primary colonize-btn"
                    onclick={(e) => {
                      e.stopPropagation();
                      onColonize(p.id, colonyShipAtStar!.id);
                    }}
                    disabled={loading}
                    title="Use colony ship to colonize this planet"
                  >
                    Colonize
                  </button>
                {:else if colonyShipAtStar !== null && !isColonizable && selectedPlanet?.id === p.id}
                  <p class="unowned-label">Cannot colonize {p.environment} world</p>
                {/if}
              {:else}
                {@const owner = opponents.find((o) => o.id === p.owner_id)}
                <p class="unowned-label">
                  <span class="owner-dot" style="background: {pOwnerColor}"></span>
                  {owner ? `Owned by ${owner.name}` : `Owned by Player ${p.owner_id}`}
                </p>
                {#if troopPodShipsNotOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id) && selectedPlanet?.id === p.id}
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
                        max={troopPodShipsNotOnSelectedPlanet.length}
                        value={invadeCounts[p.id] ?? 1}
                        onclick={(e) => e.stopPropagation()}
                        oninput={(e) => {
                          const v = Math.min(
                            troopPodShipsNotOnSelectedPlanet.length,
                            Math.max(1, Number((e.currentTarget as HTMLInputElement).value))
                          );
                          onInvadeCountChange(p.id, v);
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
                          onLandTroops(p.id);
                        }}
                        title="Send selected troop pods to orbit this planet for invasion next turn"
                      >
                        Invade
                      </button>
                    </div>
                  </div>
                {/if}
                {#if troopPodShipsOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id) && selectedPlanet?.id === p.id}
                  <span
                    class="inv-ready"
                    title="Troop ships are orbiting — invasion will trigger next turn"
                  >
                    {troopPodShipsOnSelectedPlanet.length} pod{troopPodShipsOnSelectedPlanet.length >
                    1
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

  <ShipPanel
    ships={ownShips}
    designs={gameConfig.shipDesigns}
    currentPlayer={currentPlayerId}
    starId={sidebarStar ?? -1}
    {stars}
    starPlanets={sidebarStarPlanets}
    ownedStarPlanets={sidebarStarPlanets.filter((p) => p.owner_id === currentPlayerId)}
    shipBuildQueues={gameConfig.shipBuildQueues}
    {movingShipId}
    player={currentPlayerData}
    {selectedShipId}
    {livePlanetSliders}
    hullSizes={gameConfig.hullSizes}
    shipComponents={gameConfig.shipComponents}
    {fleets}
    {reachableStarIds}
    emergencyFundingPp={emergencyFundingPpByStar.get(sidebarStar ?? -1) ?? 0}
    onmovestart={onMoveStart}
    onmovecancel={onMoveCancel}
    {onInterceptStart}
    warnShipWaste={sidebarStar ? (shipWaste.get(sidebarStar) ?? false) : false}
    onbuildcomplete={onBuildComplete}
    {deploymentSourceStarId}
    {onDeploymentStart}
    {onDeploymentCancel}
    {changeAllForStarId}
    {isChangeAllMode}
    {onChangeAllStart}
    {onChangeAllCancel}
    {starsDeployingHere}
    {detectedShips}
    {diplomaticStates}
  />
{:else if sidebarStar !== null}
  {#if exploredStarIds.has(sidebarStar)}
    <p class="no-planets">No planets in this system.</p>
  {:else}
    {#if unexploredStarConfig && unexploredStarConfig.description}
      <p class="star-description">{unexploredStarConfig.description}</p>
    {/if}
    <p class="no-planets unexplored">Unexplored</p>
  {/if}
{:else}
  <p class="hint">Click a star to view its planets.</p>
{/if}

<style>
  .star-tab {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.5rem 0.5rem 0.5rem;
    margin-bottom: 0.5rem;
    border-left: 3px solid #d29922;
    border-radius: 0 4px 4px 0;
    background: #161b22;
    cursor: pointer;
    transition: background 0.15s;
  }

  .star-tab:hover {
    background: #1c2129;
  }

  .star-tab.hovered-target {
    border-left-color: #1f6feb;
    background: #0d2240;
    cursor: default;
  }

  .tab-label {
    display: flex;
    flex-direction: column;
  }

  .tab-name {
    font-size: 0.95rem;
    font-weight: 600;
    color: #e6edf3;
  }

  .tab-type {
    font-size: 0.75rem;
    color: #8b949e;
    text-transform: capitalize;
  }

  .tab-distance {
    font-size: 0.68rem;
    color: #7d8590;
  }

  .star-focus-select {
    background: #1a2e1a;
    border: 1px solid #3fb950;
    border-radius: 3px;
    color: #3fb950;
    font-family: monospace;
    font-size: 0.7rem;
    padding: 0.15rem 0.3rem;
    cursor: pointer;
    outline: none;
    margin-left: auto;
  }

  .star-focus-select:hover {
    background: #2a3e2a;
  }

  .star-focus-wrapper {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.1rem;
    margin-left: auto;
  }

  .star-focus-label {
    font-size: 0.6rem;
    color: #3fb950;
    opacity: 0.7;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .planet-entries {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-bottom: 0.75rem;
  }

  .planet-entry {
    border-left: 3px solid #30363d;
    padding: 0.5rem 0.5rem 0.5rem 0.5rem;
    border-radius: 0 4px 4px 0;
    background: #161b22;
    cursor: pointer;
    transition: background 0.15s;
  }

  .planet-entry:hover {
    background: #1c2129;
  }

  .planet-entry.active {
    background: #1c2129;
  }

  .planet-entry-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .planet-entry-info {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .planet-entry-name {
    font-size: 0.9rem;
    font-weight: 600;
    color: #e6edf3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .planet-entry-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
  }

  .planet-entry-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 0.6rem;
  }

  .mini-stat {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .mini-stat.warn {
    color: #f85149;
  }

  .land-inline-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.72rem;
  }

  .land-count-input {
    width: 2.5rem;
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.2rem;
    font-family: monospace;
    font-size: 0.7rem;
    text-align: center;
  }

  .land-count-input:disabled {
    opacity: 0.5;
  }

  .land-count-label {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .land-btn {
    background: #1a2e3a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.7rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .land-btn:hover:not(:disabled) {
    background: #1f3d5a;
  }

  .land-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .planet-detail {
    padding-top: 0.5rem;
    margin-top: 0.5rem;
    border-top: 1px solid #30363d;
  }

  .unowned-detail {
    padding: 0.5rem 0.75rem;
  }

  .owner-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 0.35rem;
    vertical-align: middle;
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

  .tag {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.4rem;
    font-size: 0.75rem;
  }

  .tag.special {
    border-color: #d29922;
    color: #d29922;
  }

  .unowned-label {
    color: #8b949e;
    font-size: 0.8rem;
  }

  .unowned-stat {
    color: #8b949e;
    font-size: 0.8rem;
    margin: 0.15rem 0;
  }

  .colonize-btn {
    margin-top: 0.5rem;
    font-size: 0.8rem;
    padding: 0.3rem 0.7rem;
  }

  .hint,
  .no-planets {
    color: #8b949e;
    font-size: 0.85rem;
    text-align: center;
    margin-top: 2rem;
  }

  .star-description {
    font-size: 0.78rem;
    color: #6e7681;
    line-height: 1.4;
    margin: 0 0 0.25rem 0;
    font-style: italic;
  }

  .no-planets.unexplored {
    color: #6e7681;
    font-style: italic;
  }

  button {
    padding: 0.35rem 0.8rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.85rem;
  }

  button:hover:not(:disabled) {
    background: #30363d;
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  button.primary {
    background: #1f6feb;
    border-color: #1f6feb;
    color: #fff;
  }

  button.primary:hover:not(:disabled) {
    background: #388bfd;
  }

  .invasion-row {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    margin-top: 0.5rem;
    padding-top: 0.4rem;
    border-top: 1px solid #0a0e14;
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
    font-size: 0.7rem;
    color: #d29922;
    font-style: italic;
  }

  @media (max-width: 600px) {
    .mini-stat {
      font-size: 0.65rem;
    }
  }
</style>
