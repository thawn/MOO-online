<script lang="ts">
  import { onMount, untrack, tick } from 'svelte';
  import { flushSync } from 'svelte';
  import {
    gameStore,
    stars,
    ownedPlanets,
    exploredPlanets,
    currentPlayerData,
    opponents,
    gameConfig,
    researchState,
    toasts,
    currentPlayerId,
    selectPlanet,
    getSelectedPlanetForStar,
    ownShips,
    detectedShips,
    spottedShips,
  } from './stores/gameStore.js';
  import GameMap from './lib/GameMap.svelte';
  import PlanetPanel from './lib/PlanetPanel.svelte';
  import StarPanel from './lib/StarPanel.svelte';
  import ShipPanel from './lib/ShipPanel.svelte';
  import PlayerInfo from './lib/PlayerInfo.svelte';
  import ImageWithFallback from './lib/ImageWithFallback.svelte';
  import Toast from './lib/Toast.svelte';
import ResearchModal from './lib/ResearchModal.svelte';
  import TechTreeModal from './lib/TechTreeModal.svelte';
  import type { PlanetWithStats, Ship, TechCategory } from '@mooo/shared';
  import { designHasColonyBase, getPlanetSizeClass } from '@mooo/shared';
  import type { SliderKey } from '@mooo/shared';
  import { api } from './api/client.js';

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 8;
  const MAX_STARS = 200;
  const MIN_STARS_PER_PLAYER = 5;

  let loading = $state(false);
  let error = $state('');
  let selectedStar = $state<number | null>(null);
  let settingsOpen = $state(false);
  let settingsNumStars = $state(50);
  let settingsNumPlayers = $state(2);
  let settingsGalaxyAge = $state('average');
  let settingsAvgPlanets = $state(5);
  let selectedSpecies = $state<string[]>([]);
  // Track selected planet by id only; derive the live object from the store
  let selectedPlanetId = $state<number | null>(null);
  /** Ship currently being ordered to move; null = no move mode. */
  let movingShip = $state<Ship | null>(null);
  /** Ship highlighted from a map click; null = none. */
  let selectedShipId = $state<number | null>(null);
  /** Ship-picker context menu: list of ships + pixel position, or null when hidden. */
  let shipPickerMenu = $state<{ ships: Ship[]; x: number; y: number } | null>(null);
  /** Live slider state per planet id — updated immediately on slider drag. */
  let livePlanetSliders = $state<Record<number, Record<SliderKey, number>>>({});
  let researchOpen = $state(false);
  let techTreeCategory = $state<TechCategory | null>(null);

  /**
   * Ensure the selected-species array always matches current player-count settings.
   *
   * @param speciesPool - Available species names from server config.
   * @param playerCount - Desired number of players for galaxy generation.
   * @returns {void}.
   */
  function ensureSpeciesSelections(speciesPool: string[], playerCount: number) {
    if (speciesPool.length === 0) return;
    // Use untrack to read selectedSpecies without registering it as a reactive
    // dependency — this prevents the $effect that calls this function from
    // looping when ensureSpeciesSelections writes back to selectedSpecies.
    const current = untrack(() => selectedSpecies);
    let next = current.slice();
    while (next.length < playerCount) {
      next = [...next, speciesPool[0]];
    }
    if (next.length > playerCount) {
      next = next.slice(0, playerCount);
    }
    next = next.map((name) => (speciesPool.includes(name) ? name : speciesPool[0]));
    selectedSpecies = next;
  }

  /**
   * Update one player-slot species selection in the settings modal.
   *
   * @param index - Zero-based player index to update.
   * @param speciesName - Newly selected species name.
   * @returns {void}.
   */
  function setSpeciesSelection(index: number, speciesName: string) {
    const next = [...selectedSpecies];
    next[index] = speciesName;
    selectedSpecies = next;
  }

  /**
   * Open or close the galaxy settings modal.
   *
   * @param open - Desired modal open state.
   * @returns {void}.
   */
  function toggleSettings(open: boolean) {
    settingsOpen = open;
  }

  onMount(async () => {
    // Expose test hook for E2E tests
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__selectStar = (id: number) => { flushSync(() => handleSelectStar(id)); };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__getDebugState = () => ({
      selectedStar,
      starsCount: $stars.length,
      ownedPlanetsCount: $ownedPlanets.length,
      exploredPlanetsCount: $exploredPlanets.length,
      starPlanetsCount: starPlanets.length,
      ownedPlanetStarIds: $ownedPlanets.map((p) => p.star_id),
    });
    loading = true;
    try {
      await gameStore.load($currentPlayerId);
      ensureSpeciesSelections($gameConfig.species, settingsNumPlayers);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // No players in DB yet (fresh install) — generate a new galaxy automatically.
      // Only auto-initialize for a clear not-found response, not for generic server errors.
      if (msg.includes('not found') || msg.includes('404')) {
        try {
          await gameStore.newGalaxy(50, 2, 1, undefined);
        } catch (e2) {
          error = e2 instanceof Error ? e2.message : String(e2);
        }
      } else {
        error = msg;
      }
    } finally {
      loading = false;
    }
  });

  /**
   * Select a star and restore remembered tab selection for that system.
   *
   * @param starId - Selected star id.
   * @returns {void}.
   */
  function handleSelectStar(starId: number) {
    selectedStar = starId;
    // Restore previously selected planet for this star, or default to first owned
    const remembered = getSelectedPlanetForStar(selectedStar);
    const allForStar = [...$ownedPlanets, ...$exploredPlanets].filter(
      (p) => p.star_id === selectedStar,
    );
    const planet = allForStar.find((p) => p.id === remembered) ?? allForStar[0] ?? null;
    selectedPlanetId = planet?.id ?? null;
  }

  /**
   * Select one planet tab in the currently selected system.
   *
   * @param planet - Planet chosen in the sidebar tab list.
   * @returns {void}.
   */
  function handleSelectPlanet(planet: PlanetWithStats) {
    selectedPlanetId = planet.id;
    if (selectedStar !== null) {
      selectPlanet(selectedStar, planet.id);
    }
  }

  /**
   * Create a new galaxy using current modal settings.
   *
   * @returns Promise resolved after state refresh.
   */
  async function handleNewGalaxy() {
    loading = true;
    error = '';
    try {
      const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(settingsNumPlayers || MIN_PLAYERS)));
      const stars = Math.max(players * MIN_STARS_PER_PLAYER, Math.min(MAX_STARS, Math.floor(settingsNumStars || 50)));
      settingsNumPlayers = players;
      settingsNumStars = stars;
      ensureSpeciesSelections($gameConfig.species, players);
      const speciesNames = selectedSpecies.slice(0, players);
      await gameStore.newGalaxy(
        stars,
        players,
        $currentPlayerId,
        speciesNames.length > 0 ? speciesNames : undefined,
        settingsGalaxyAge,
        settingsAvgPlanets,
      );
      selectedStar = null;
      selectedPlanetId = null;
      settingsOpen = false;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * Select a ship from a map click: highlight it in ShipPanel and focus its star.
   *
   * @param shipId - Clicked ship id.
   * @returns {void}.
   */
  function handleSelectShip(shipId: number) {
    selectedShipId = shipId;
    const ship = $ownShips.find((s) => s.id === shipId);
    if (ship) {
      const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
      const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
      const starId = ship.location_type === 'planet'
        ? planetsById.get(ship.location_id)?.star_id ?? null
        : ship.location_id;
      if (starId !== null) {
        handleSelectStar(starId);
      }
    }
  }

  /**
   * Enter move mode for a ship.
   */
  function handleMoveStart(ship: Ship) {
    movingShip = ship;
    shipPickerMenu = null; // Close the picker
  }

  /**
   * Handle right-click on ships at a star.
   * If only 1 ship: enter move mode directly.
   * If multiple: show a picker menu at the pointer position.
   */
  function handleRightClickShips(ships: Ship[], clientX: number, clientY: number) {
    if (ships.length === 1) {
      // Single ship: enter move mode directly
      handleMoveStart(ships[0]);
    } else if (ships.length > 1) {
      // Multiple ships: show picker menu at pointer
      shipPickerMenu = { ships, x: clientX, y: clientY };
    }
  }

  /**
   * Colonize an unowned planet using the colony ship at this star.
   */
  async function handleColonize(planetId: number, shipId: number) {
    loading = true;
    error = '';
    try {
      await api.colonize({ currentPlayer: $currentPlayerId, ship_id: shipId, planet_id: planetId });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * Cancel move mode without issuing an order.
   */
  function handleMoveCancel() {
    movingShip = null;
  }

  /**
   * Issue a move order to the selected destination star and reload state.
   */
  async function handleMoveToStar(destStarId: number) {
    if (!movingShip) return;
    const shipId = movingShip.id;
    movingShip = null;
    loading = true;
    error = '';
    try {
      await api.moveShip({ currentPlayer: $currentPlayerId, ship_id: shipId, dest_star_id: destStarId });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * End current turn and refresh game state for active player.
   *
   * @returns Promise resolved after state refresh.
   */
  async function handleEndTurn() {
    loading = true;
    error = '';
    try {
      await gameStore.endTurn($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  // Set of star ids that have at least one explored or owned planet
  const exploredStarIds = $derived(
    new Set([...$ownedPlanets, ...$exploredPlanets].map((p) => p.star_id)),
  );

  // Planets in the currently selected star system
  const starPlanets = $derived(selectedStar !== null
    ? [...$ownedPlanets, ...$exploredPlanets].filter((p) => p.star_id === selectedStar)
    : []);

  // Selected star object
  const selectedStarData = $derived(
    selectedStar !== null ? ($stars.find((s) => s.id === selectedStar) ?? null) : null
  );

  // Always the live/fresh planet object from the store — auto-updates after end turn
  const selectedPlanet = $derived(
    selectedPlanetId !== null
      ? (starPlanets.find((p) => p.id === selectedPlanetId) ?? null)
      : null
  );

  /**
   * The first own colony ship present at the selected star (or null).
   * Used to show the Colonize button on unowned planets.
   */
   const colonyShipAtStar = $derived(
    (() => {
      if (selectedStar === null) return null;
      const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
      const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
      return $ownShips.find((s) => {
        if (!( s.location_type === 'star' || s.location_type === 'planet')) return false;
        const shipStarId = s.location_type === 'planet'
          ? planetsById.get(s.location_id)?.star_id ?? null
          : s.location_id;
        return shipStarId === selectedStar
          && $gameConfig.shipDesigns.some((d) => d.id === s.design_id && designHasColonyBase(d));
      }) ?? null;
    })()
  );

  /** Whether the selected planet's environment is colonizable by the current player */
  const isColonizable = $derived(
    selectedPlanet !== null && $currentPlayerData !== null
      ? $currentPlayerData.colonizable_env.includes(selectedPlanet.environment)
      : false
  );

  $effect(() => {
    ensureSpeciesSelections($gameConfig.species, settingsNumPlayers);
  });

  $effect(() => {
    if ($toasts.length > 0) {
      researchOpen = true;
    }
  });
</script>

<main>
  <div class="toast-container">
    {#each $toasts as toast}
      <Toast message={toast.message} />
    {/each}
  </div>

  <header>
    <h1>Master of Orion Online</h1>
    <div class="header-controls">
      <PlayerInfo player={$currentPlayerData} opponents={$opponents} />
      <div class="buttons">
        <button onclick={() => toggleSettings(true)} disabled={loading}>Settings</button>
        <button onclick={() => researchOpen = true} disabled={loading}>Research</button>
        <button class="primary" onclick={handleEndTurn} disabled={loading}>
          End Turn
        </button>
      </div>
    </div>
  </header>

  {#if error}
    <div class="error-banner">{error}</div>
  {/if}

  {#if loading}
    <div class="loading">Loading...</div>
  {:else}
    <div class="layout">
      <section class="map-section">
        <GameMap
            stars={$stars}
            ownedPlanets={$ownedPlanets}
            exploredPlanets={$exploredPlanets}
            players={[...($currentPlayerData ? [$currentPlayerData] : []), ...$opponents]}
            ownShips={$ownShips}
            detectedShips={$detectedShips}
            spottedShips={$spottedShips}
            movingShip={movingShip}
            onselectstar={handleSelectStar}
            onselectship={handleSelectShip}
            onmovetostar={handleMoveToStar}
            onrightclickships={handleRightClickShips}
            ftlSpeed={$currentPlayerData?.ftl_speed ?? 0.01}
            maxShipRange={$currentPlayerData?.max_ship_range ?? 0.1}
          />
      </section>

      <aside class="sidebar">
        {#if selectedStarData !== null}
          <StarPanel
            star={selectedStarData}
            starTypeConfig={$gameConfig.starTypes}
            isExplored={starPlanets.length > 0}
          />
        {/if}

        {#if selectedStar !== null && starPlanets.length > 0}
          <!-- Planet tabs -->
          <div class="planet-tabs">
            {#each starPlanets as p (p.id)}
              <button
                class="planet-tab"
                class:active={selectedPlanet?.id === p.id}
                onclick={() => handleSelectPlanet(p)}
              >
                {p.name}
              </button>
            {/each}
          </div>

          {#if selectedPlanet && $currentPlayerData && selectedPlanet.owner_id === $currentPlayerId}
            <PlanetPanel
              planet={selectedPlanet}
              player={$currentPlayerData}
              planetSpecials={$gameConfig.planetSpecials}
              onsliderchange={(planetId, sliders) => {
                livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
              }}
            />
            {:else if selectedPlanet}
            <div class="unowned-planet">
              <h2 class="unowned-planet-name">{selectedPlanet.name}</h2>
            <div class="unowned-planet-header">
              <ImageWithFallback
                className="unowned-planet-image {getPlanetSizeClass(selectedPlanet.size)}"
                src="/images/planets/{selectedPlanet.environment}.jpg"
                alt="{selectedPlanet.environment} {selectedPlanet.size} planet"
                fallback="/images/planets/terran.jpg"
              />
                <div class="unowned-planet-meta">
                  <span class="tag">{selectedPlanet.size}</span>
                  <span class="tag">{selectedPlanet.environment}</span>
                  {#if selectedPlanet.special !== 'none'}
                    {#each selectedPlanet.special.split(',').map((s) => s.trim()) as selSpecial}
                      {@const selSpecialInfo = $gameConfig.planetSpecials.find((s) => s.special === selSpecial)}
                      <span class="tag special" title={selSpecialInfo?.description ?? selSpecial}>{selSpecial}</span>
                    {/each}
                  {/if}
                </div>
              </div>
              {#if selectedPlanet.max_pop != null}
                <p class="unowned-stat">Max Pop: {selectedPlanet.max_pop.toFixed(1)}</p>
              {/if}
              {#if selectedPlanet.owner_id === null}
                <p class="unowned-label">Uncolonized</p>
                {#if colonyShipAtStar !== null && isColonizable}
                  <button
                    class="primary colonize-btn"
                    onclick={() => handleColonize(selectedPlanet!.id, colonyShipAtStar!.id)}
                    disabled={loading}
                    title="Use colony ship to colonize this planet"
                  >
                    Colonize
                  </button>
                {:else if colonyShipAtStar !== null && !isColonizable}
                  <p class="unowned-label" style="color: var(--text-muted);">Cannot colonize {selectedPlanet.environment} world</p>
                {/if}
              {:else}
                {@const owner = $opponents.find((o) => o.id === selectedPlanet?.owner_id)}
                <p class="unowned-label">{owner ? `Owned by ${owner.name}` : `Owned by Player ${selectedPlanet.owner_id}`}</p>
              {/if}
            </div>
          {/if}

          {#if selectedStar !== null}
            <ShipPanel
              ships={$ownShips}
              designs={$gameConfig.shipDesigns}
              currentPlayer={$currentPlayerId}
              starId={selectedStar}
              stars={$stars}
              starPlanets={starPlanets}
              ownedStarPlanets={starPlanets.filter((p) => p.owner_id === $currentPlayerId)}
              shipBuildQueues={$gameConfig.shipBuildQueues}
              movingShipId={movingShip?.id ?? null}
              player={$currentPlayerData}
              selectedShipId={selectedShipId}
              livePlanetSliders={livePlanetSliders}
              hullSizes={$gameConfig.hullSizes}
              shipComponents={$gameConfig.shipComponents}
              onmovestart={handleMoveStart}
              onmovecancel={handleMoveCancel}
            />
          {/if}
        {:else if selectedStar !== null}
          {#if exploredStarIds.has(selectedStar)}
            <p class="no-planets">No planets in this system.</p>
          {:else}
            <p class="no-planets unexplored">Unexplored</p>
          {/if}
        {:else}
          <p class="hint">Click a star to view its planets.</p>
        {/if}
      </aside>
    </div>
  {/if}

  {#if settingsOpen}
    <div class="modal-backdrop" role="presentation" onclick={() => toggleSettings(false)}>
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Galaxy settings"
        tabindex="-1"
        onclick={(event) => event.stopPropagation()}
        onkeydown={(event) => event.stopPropagation()}
      >
        <h2>Galaxy Settings</h2>
        <div class="settings-grid">
          <label>
            Number of Stars
            <input
              type="number"
              min={settingsNumPlayers * MIN_STARS_PER_PLAYER}
              max={MAX_STARS}
              step="1"
              bind:value={settingsNumStars}
            />
          </label>
          <label>
            Number of Players
            <input
              type="number"
              min={MIN_PLAYERS}
              max={MAX_PLAYERS}
              step="1"
              bind:value={settingsNumPlayers}
            />
          </label>
          <label>
            Galaxy Age
            <select bind:value={settingsGalaxyAge}>
              <option value="young">Young</option>
              <option value="average">Average</option>
              <option value="old">Old</option>
            </select>
            <span class="setting-hint">
              {#if settingsGalaxyAge === 'young'}
                More blue &amp; white stars; fewer red dwarfs and black holes.
              {:else if settingsGalaxyAge === 'old'}
                More red dwarfs, neutron stars, and black holes; fewer hot stars.
              {:else}
                Balanced mix of all star types.
              {/if}
            </span>
          </label>
          <label>
            Avg. Planets per Star
            <input
              type="number"
              min="1"
              max="10"
              step="1"
              bind:value={settingsAvgPlanets}
            />
            <span class="setting-hint">Mean of a Poisson distribution; higher values produce denser systems.</span>
          </label>
          {#if $gameConfig.species.length > 0}
            {#each Array.from({ length: settingsNumPlayers }, (_, i) => i) as playerIndex}
              <label>
                Player {playerIndex + 1} Species
                <select
                  value={selectedSpecies[playerIndex] ?? $gameConfig.species[0]}
                  onchange={(event) => setSpeciesSelection(playerIndex, (event.currentTarget as HTMLSelectElement).value)}
                >
                  {#each $gameConfig.species as species}
                    <option value={species}>{species}</option>
                  {/each}
                </select>
              </label>
            {/each}
          {/if}
        </div>
        <div class="modal-actions">
          <button onclick={() => toggleSettings(false)} disabled={loading}>Cancel</button>
          <button class="primary" onclick={handleNewGalaxy} disabled={loading}>Create Galaxy</button>
        </div>
      </div>
    </div>
  {/if}

  {#if shipPickerMenu}
    <div
      class="modal-backdrop"
      role="presentation"
      onclick={() => { shipPickerMenu = null; movingShip = null; }}
      style="position: fixed; inset: 0; z-index: 2000;"
    >
      <div
        class="modal"
        role="menu"
        aria-label="Select ship to move"
        tabindex="-1"
        style="position: absolute; left: {shipPickerMenu.x}px; top: {shipPickerMenu.y}px; min-width: 200px; max-width: 300px; max-height: 400px; overflow: auto; padding: 0.5rem;"
        onclick={(event) => event.stopPropagation()}
        onkeydown={(event) => event.stopPropagation()}
      >
        {#each shipPickerMenu.ships as ship}
          <button
            class="ship-menu-item"
            onclick={() => {
              handleMoveStart(ship);
              shipPickerMenu = null;
            }}
            style="width: 100%; padding: 0.5rem; margin: 0.25rem 0; background: #21262d; border: 1px solid #30363d; border-radius: 4px; color: #c9d1d9; text-align: left; cursor: pointer;"
          >
            <strong>#{ship.id}</strong> — {ship.design?.name ?? `Design #${ship.design_id}`}
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if researchOpen && $currentPlayerData}
    <ResearchModal
      research={$researchState}
      currentPlayer={$currentPlayerId!}
      onClose={() => researchOpen = false}
      onOpenTechTree={(cat: TechCategory) => { techTreeCategory = cat; }}
    />
  {/if}

  {#if techTreeCategory && researchOpen && $currentPlayerData}
    <TechTreeModal
      research={$researchState}
      currentPlayer={$currentPlayerId!}
      category={techTreeCategory}
      onClose={() => techTreeCategory = null}
    />
  {/if}
</main>

<style>
  :global(body) {
    margin: 0;
    background: #010409;
    color: #c9d1d9;
    font-family: monospace;
  }

  main {
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 1rem;
    background: #0d1117;
    border-bottom: 1px solid #30363d;
    gap: 1rem;
  }

  h1 {
    margin: 0;
    font-size: 1.1rem;
    color: #e6edf3;
    white-space: nowrap;
  }

  .header-controls {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex: 1;
    justify-content: flex-end;
  }

  .buttons {
    display: flex;
    gap: 0.5rem;
  }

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
    width: min(520px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }

  .settings-grid label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.8rem;
    color: #8b949e;
  }

  .setting-hint {
    font-size: 0.72rem;
    color: #6e7681;
    line-height: 1.3;
  }

  .settings-grid input,
  .settings-grid select {
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.35rem 0.5rem;
    font-family: monospace;
    font-size: 0.8rem;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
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

  .error-banner {
    background: #3d1c1c;
    border-bottom: 1px solid #f85149;
    color: #f85149;
    padding: 0.4rem 1rem;
    font-size: 0.85rem;
  }

  .loading {
    padding: 2rem;
    text-align: center;
    color: #8b949e;
  }

  .layout {
    display: grid;
    grid-template-columns: 1fr 320px;
    flex: 1;
    overflow: hidden;
  }

  .map-section {
    overflow: hidden;
    padding: 0.5rem;
  }

  .sidebar {
    overflow-y: auto;
    padding: 0.75rem;
    border-left: 1px solid #30363d;
    background: #0d1117;
  }

  .planet-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-bottom: 0.75rem;
  }

  .planet-tab {
    font-size: 0.75rem;
    padding: 0.2rem 0.5rem;
  }

  .planet-tab.active {
    background: #1f6feb;
    border-color: #1f6feb;
    color: #fff;
  }

  .hint,
  .no-planets {
    color: #8b949e;
    font-size: 0.85rem;
    text-align: center;
    margin-top: 2rem;
  }

  .no-planets.unexplored {
    color: #6e7681;
    font-style: italic;
  }

  .unowned-planet {
    padding: 0.75rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
  }

  .unowned-planet-name {
    margin: 0 0 0.5rem;
    font-size: 1.1rem;
    color: #e6edf3;
  }

  .unowned-planet-header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.5rem;
  }

  .unowned-planet-meta {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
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

  .toast-container {
    position: fixed;
    top: 0.75rem;
    right: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    z-index: 2000;
    pointer-events: none;
  }
</style>
