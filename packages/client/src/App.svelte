<script lang="ts">
  import { onMount } from 'svelte';
  import {
    gameStore,
    stars,
    ownedPlanets,
    exploredPlanets,
    currentPlayerData,
    opponents,
    gameConfig,
    currentPlayerId,
    selectPlanet,
    getSelectedPlanetForStar,
  } from './stores/gameStore.js';
  import GameMap from './lib/GameMap.svelte';
  import PlanetPanel from './lib/PlanetPanel.svelte';
  import PlayerInfo from './lib/PlayerInfo.svelte';
  import type { PlanetWithStats } from '@mooo/shared';

  let loading = $state(false);
  let error = $state('');
  let selectedStar = $state<number | null>(null);
  let selectedSpeciesP1 = $state('');
  let selectedSpeciesP2 = $state('');
  // Track selected planet by id only; derive the live object from the store
  let selectedPlanetId = $state<number | null>(null);

  onMount(async () => {
    loading = true;
    try {
      await gameStore.load($currentPlayerId);
      if ($gameConfig.species.length > 0 && !selectedSpeciesP1) {
        selectedSpeciesP1 = $gameConfig.species[0];
        selectedSpeciesP2 = $gameConfig.species[0];
      }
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

  function handleSelectPlanet(planet: PlanetWithStats) {
    selectedPlanetId = planet.id;
    if (selectedStar !== null) {
      selectPlanet(selectedStar, planet.id);
    }
  }

  async function handleNewGalaxy() {
    loading = true;
    error = '';
    try {
      const speciesNames =
        selectedSpeciesP1 && selectedSpeciesP2 ? [selectedSpeciesP1, selectedSpeciesP2] : undefined;
      await gameStore.newGalaxy(50, 2, $currentPlayerId, speciesNames);
      selectedStar = null;
      selectedPlanetId = null;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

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

  // Planets in the currently selected star system
  const starPlanets = $derived(selectedStar !== null
    ? [...$ownedPlanets, ...$exploredPlanets].filter((p) => p.star_id === selectedStar)
    : []);

  // Always the live/fresh planet object from the store — auto-updates after end turn
  const selectedPlanet = $derived(
    selectedPlanetId !== null
      ? (starPlanets.find((p) => p.id === selectedPlanetId) ?? null)
      : null
  );

  $effect(() => {
    if ($gameConfig.species.length > 0 && !selectedSpeciesP1) {
      selectedSpeciesP1 = $gameConfig.species[0];
      selectedSpeciesP2 = $gameConfig.species[0];
    }
  });
</script>

<main>
  <header>
    <h1>Master of Orion Online</h1>
    <div class="header-controls">
      <PlayerInfo player={$currentPlayerData} opponents={$opponents} />
      <div class="buttons">
        {#if $gameConfig.species.length > 0}
          <label>
            P1 Species
            <select bind:value={selectedSpeciesP1}>
              {#each $gameConfig.species as species}
                <option value={species}>{species}</option>
              {/each}
            </select>
          </label>
          <label>
            P2 Species
            <select bind:value={selectedSpeciesP2}>
              {#each $gameConfig.species as species}
                <option value={species}>{species}</option>
              {/each}
            </select>
          </label>
        {/if}
        <button onclick={handleNewGalaxy} disabled={loading}>New Galaxy</button>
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
          onselectstar={handleSelectStar}
        />
      </section>

      <aside class="sidebar">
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
            />
          {:else if selectedPlanet}
            <div class="unowned-planet">
              <strong>{selectedPlanet.name}</strong>
              <p>{selectedPlanet.size} · {selectedPlanet.environment}</p>
              {#if selectedPlanet.owner_id === null}
                <p class="unowned-label">Uncolonized</p>
              {:else}
                {@const owner = $opponents.find((o) => o.id === selectedPlanet?.owner_id)}
                <p class="unowned-label">{owner ? `Owned by ${owner.name}` : `Owned by Player ${selectedPlanet.owner_id}`}</p>
              {/if}
            </div>
          {/if}
        {:else if selectedStar !== null}
          <p class="no-planets">No planets in this system.</p>
        {:else}
          <p class="hint">Click a star to view its planets.</p>
        {/if}
      </aside>
    </div>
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

  .unowned-planet {
    padding: 0.75rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
  }

  .unowned-label {
    color: #8b949e;
    font-size: 0.8rem;
  }
</style>
