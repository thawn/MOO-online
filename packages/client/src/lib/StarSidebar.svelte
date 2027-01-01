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
    EffectivePlanetAllocation,
  } from '@mooo/shared';
  import type { WasteWarning } from '@mooo/shared';
  import { GOVERNOR_TYPES } from '@mooo/shared';
  import ImageWithFallback from './ImageWithFallback.svelte';
  import InlineRename from './InlineRename.svelte';
  import PlanetEntry from './PlanetEntry.svelte';
  import ShipPanel from './ShipPanel.svelte';
  import { isDefendOnlyOwner } from './diplomacy.js';
  import type { GameViewContext } from './viewModel/gameContext.js';
  import { selectStarProduction } from './viewModel/production.js';
  import { EMPIRE_FOCUS_OPTIONS } from './uiConstants.js';
  import { setSystemDefenseTarget, setSystemFocusOrGovernor } from './governorActions.js';
  import {
    GOVERNOR_LABELS,
    SYSTEM_GOVERNOR_VALUE,
    SYSTEM_NO_GOVERNOR_VALUE,
    getSystemChoiceValue,
    governorChoiceValue,
  } from './governorFocus.js';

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
    viewContext: GameViewContext;
    planetAllocations: Record<number, EffectivePlanetAllocation>;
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
    onSliderChange: (planetId: number, sliders: Record<SliderKey, number>) => void;
    onColonize: (planetId: number, shipId: number) => void;
    onLandColonists: (planetId: number) => void;
    onLandTroops: (planetId: number) => void;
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
    viewContext,
    planetAllocations,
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
    onSliderChange,
    onColonize,
    onLandColonists,
    onLandTroops,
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

  const governorsEnabled = $derived((currentPlayerData?.governors_enabled ?? 0) > 0);
  const emergencyFundingPp = $derived(emergencyFundingPpByStar.get(sidebarStar ?? -1) ?? 0);
  const productionView = $derived(
    selectStarProduction(viewContext, sidebarStar ?? -1, emergencyFundingPp)
  );
  async function changeSystemChoice(starId: number, value: string) {
    try {
      await setSystemFocusOrGovernor(currentPlayerId, starId, value);
    } catch {
      // Ignore invalid assignment; server remains source of truth.
    }
  }
  async function changeSystemDefenseTarget(starId: number, target: number) {
    try {
      await setSystemDefenseTarget(currentPlayerId, starId, target);
    } catch {
      // Ignore invalid target; server remains source of truth.
    }
  }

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
    sidebarStar !== null && isDefendOnlyOwner(sidebarStarData, currentPlayerId)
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
          data-governor-chooser="system"
          aria-label="System focus and governor"
          value={getSystemChoiceValue(sidebarStarData)}
          disabled={systemFocusSaving}
          onclick={(e) => e.stopPropagation()}
          onchange={(e) =>
            changeSystemChoice(sidebarStarData.id, (e.target as HTMLSelectElement).value)}
        >
          <option value={SYSTEM_GOVERNOR_VALUE}>
            {governorsEnabled ? 'Use empire default' : 'Empire Focus'}
          </option>
          {#if governorsEnabled}
            <optgroup label="No governor (manual focus)">
              {#each EMPIRE_FOCUS_OPTIONS as option}
                <option value={option.value}>{option.label}</option>
              {/each}
              <option value={SYSTEM_NO_GOVERNOR_VALUE}>No governor — use empire focus</option>
            </optgroup>
            <optgroup label="Governors">
              {#each GOVERNOR_TYPES as governor}
                <option value={governorChoiceValue(governor)}>{GOVERNOR_LABELS[governor]}</option>
              {/each}
            </optgroup>
          {:else}
            {#each EMPIRE_FOCUS_OPTIONS as option}
              <option value={option.value}>{option.label}</option>
            {/each}
          {/if}
        </select>
        {#if governorsEnabled && sidebarStarData.governor === 'defense'}
          <input
            class="star-defense-target"
            type="number"
            min="0"
            step="1"
            title="Planetary defenses to build"
            aria-label="System defense target"
            value={sidebarStarData.governor_defense_target ?? 1}
            onclick={(e) => e.stopPropagation()}
            onchange={(e) =>
              changeSystemDefenseTarget(
                sidebarStarData.id,
                Number((e.currentTarget as HTMLInputElement).value)
              )}
          />
        {/if}
      </div>
    {/if}
  </div>
{/if}

{#if sidebarStarPlanets.length > 0}
  <div class="planet-entries">
    {#each sidebarStarPlanets as p (p.id)}
      <PlanetEntry
        planet={p}
        {currentPlayerId}
        {currentPlayerData}
        {playerColors}
        {opponents}
        planetSpecials={gameConfig.planetSpecials}
        planetEnvironments={gameConfig.planetEnvironments}
        planetSizes={gameConfig.planetSizes}
        techBonuses={gameConfig.techBonuses}
        isActive={selectedPlanet?.id === p.id}
        {loading}
        colonyPodShips={colonyPodShipsAtStar}
        {landPodCounts}
        {invadeCounts}
        {troopPodShipsNotOnSelectedPlanet}
        {troopPodShipsOnSelectedPlanet}
        {enemyCombatPlanetIds}
        colonyShip={colonyShipAtStar}
        landColonistsMode="always"
        isStandDown={isStandDownAtStar}
        highlightSlider={getHighlightForPlanet(p.id)}
        {computedSelectedTroopCount}
        onSelect={() => onSelectPlanet(p)}
        onRename={onPlanetRename}
        {onLandColonists}
        {onLandTroops}
        {onColonize}
        {onLandPodCountChange}
        {onInvadeCountChange}
        {onSliderChange}
        starGovernor={sidebarStarData?.governor ?? 'inherit'}
        starGovernorDefenseTarget={sidebarStarData?.governor_defense_target ?? 1}
        planetAllocation={planetAllocations[p.id]}
      />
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
    hullSizes={gameConfig.hullSizes}
    shipComponents={gameConfig.shipComponents}
    {fleets}
    {reachableStarIds}
    {emergencyFundingPp}
    {productionView}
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
    {opponents}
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
    flex-wrap: wrap;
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
    flex: 1 1 auto;
    min-width: 0;
  }

  .tab-name {
    font-size: 0.95rem;
    font-weight: 600;
    color: #e6edf3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-type {
    font-size: 0.75rem;
    color: #8b949e;
    text-transform: capitalize;
  }

  .tab-distance {
    font-size: 0.68rem;
    color: #7d8590;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .star-focus-select {
    flex: 1 1 8rem;
    min-width: 0;
    max-width: 100%;
    background: #102a43;
    border: 1px solid #58a6ff;
    border-radius: 3px;
    color: #58a6ff;
    font-family: monospace;
    font-size: 0.7rem;
    padding: 0.15rem 0.3rem;
    cursor: pointer;
    outline: none;
  }

  .star-focus-select:hover {
    background: #163a5f;
  }

  .star-focus-select:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .star-focus-select option,
  .star-focus-select optgroup {
    background: #0d1117;
    color: #c9d1d9;
  }

  .star-defense-target {
    background: #102a43;
    border: 1px solid #58a6ff;
    border-radius: 3px;
    color: #58a6ff;
    font-family: monospace;
    font-size: 0.7rem;
    padding: 0.15rem 0.3rem;
    width: 4.5rem;
  }

  .star-focus-wrapper {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.4rem;
    flex: 1 1 100%;
    min-width: 0;
    max-width: 100%;
  }

  .star-focus-label {
    font-size: 0.6rem;
    color: #58a6ff;
    opacity: 0.8;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    white-space: nowrap;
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
