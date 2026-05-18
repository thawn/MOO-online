<script lang="ts">
  import type { Ship, ShipDesign, Star, PlanetWithStats } from '@mooo/shared';
  import { designHasFTL } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId } from '../stores/gameStore.js';

  let {
    ships,
    designs,
    currentPlayer,
    starId,
    stars = [],
    starPlanets = [],
    movingShipId = null,
    onmovestart,
    onmovecancel,
  }: {
    ships: Ship[];
    designs: ShipDesign[];
    currentPlayer: number;
    starId: number;
    /** All stars, used to show transit destination name. */
    stars?: Star[];
    /** Planets in the current star system, used to determine if the star is opponent-owned. */
    starPlanets?: PlanetWithStats[];
    /** ID of ship currently being ordered to move (null = no move mode). */
    movingShipId?: number | null;
    /** Called when the player clicks "Move" on a ship — passes the ship. */
    onmovestart?: (ship: Ship) => void;
    /** Called when the player clicks "Cancel" to abort move selection. */
    onmovecancel?: () => void;
  } = $props();

  let error = $state('');
  let loading = $state(false);

  const designsById = $derived(new Map(designs.map((d) => [d.id, d])));
  const starsById = $derived(new Map(stars.map((s) => [s.id, s])));
  const shipsAtStar = $derived(ships.filter((s) =>
    (s.location_type === 'star' || s.location_type === 'planet') &&
    s.location_id === starId,
  ));

  /** Ships currently in transit whose origin is this star. */
  const shipsInTransit = $derived(ships.filter((s) =>
    s.location_type === 'transit' && s.location_id === starId,
  ));

  /**
   * Order a ship to retreat next combat.
   */
  async function toggleRetreat(ship: Ship) {
    loading = true;
    error = '';
    try {
      await api.storeUserInput({
        currentPlayer,
        ships: { [ship.id]: { is_retreating: !ship.is_retreating } },
      });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /** Whether this ship can move to another star (has FTL drive). */
  function canMove(ship: Ship): boolean {
    const design = designsById.get(ship.design_id);
    return !!design && designHasFTL(design);
  }

  /**
   * True when the selected star has at least one planet owned by an opponent.
   * Retreat is only meaningful when combat could occur.
   */
  const atOpponentStar = $derived(
    starPlanets.some((p) => p.owner_id !== null && p.owner_id !== currentPlayer),
  );
</script>

{#if shipsAtStar.length > 0 || shipsInTransit.length > 0}
  <div class="ship-panel">
    <h3 class="section-title">Ships</h3>
    {#if error}
      <p class="ship-error">{error}</p>
    {/if}
    {#if movingShipId !== null}
      <div class="move-prompt">
        <span class="move-prompt-text">Click a star on the map to move the ship there.</span>
        <button class="cancel-btn" onclick={() => onmovecancel?.()}>Cancel</button>
      </div>
    {/if}
    {#each shipsAtStar as ship (ship.id)}
      {@const design = designsById.get(ship.design_id)}
      {@const isMoving = movingShipId === ship.id}
      <div class="ship-row" class:moving={isMoving}>
        <div class="ship-info">
          <span class="ship-name">{ship.name}</span>
          <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
        </div>
        <div class="ship-hp">
          HP: {ship.hp}/{ship.max_hp}
        </div>
        {#if ship.owner_id === $currentPlayerId}
          <div class="ship-actions">
            {#if canMove(ship)}
              <button
                class="move-btn"
                class:active={isMoving}
                onclick={() => isMoving ? onmovecancel?.() : onmovestart?.(ship)}
                disabled={loading || (movingShipId !== null && !isMoving)}
                title={isMoving ? 'Cancel move order' : 'Order ship to move to a star'}
              >
                {isMoving ? 'Moving…' : 'Move'}
              </button>
            {/if}
            {#if canMove(ship) && atOpponentStar}
              <button
                class="retreat-btn"
                class:retreating={ship.is_retreating}
                onclick={() => toggleRetreat(ship)}
                disabled={loading || movingShipId !== null}
                title={ship.is_retreating ? 'Cancel retreat order' : 'Order ship to retreat in combat'}
              >
                {ship.is_retreating ? 'Retreating' : 'Retreat'}
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {/each}
    {#if shipsInTransit.length > 0}
      <div class="transit-section">
        <span class="transit-label">In transit</span>
        {#each shipsInTransit as ship (ship.id)}
          {@const design = designsById.get(ship.design_id)}
          {@const destStar = ship.dest_star_id}
          <div class="ship-row transit">
            <div class="ship-info">
              <span class="ship-name">{ship.name}</span>
              <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
            </div>
            <div class="ship-hp">
              HP: {ship.hp}/{ship.max_hp}
            </div>
            {#if ship.owner_id === $currentPlayerId}
              <div class="ship-actions">
                <span class="transit-status" title="Destination cannot be changed while in transit">
                  → {destStar != null ? (starsById.get(destStar)?.name ?? `#${destStar}`) : '?'}
                </span>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .ship-panel {
    margin-top: 0.75rem;
    padding: 0.75rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-family: monospace;
  }

  .section-title {
    margin: 0 0 0.5rem;
    font-size: 0.85rem;
    color: #8b949e;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .move-prompt {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
    padding: 0.4rem 0.5rem;
    background: #112244;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    font-size: 0.78rem;
  }

  .move-prompt-text {
    flex: 1;
    color: #79c0ff;
  }

  .ship-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.3rem 0;
    border-top: 1px solid #21262d;
    font-size: 0.8rem;
  }

  .ship-row.moving {
    background: #0d1f38;
    border-radius: 3px;
    padding-left: 0.3rem;
    margin: 0 -0.3rem;
  }

  .ship-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }

  .ship-name {
    color: #e6edf3;
  }

  .ship-design {
    font-size: 0.72rem;
    color: #8b949e;
  }

  .ship-hp {
    font-size: 0.75rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .ship-actions {
    display: flex;
    gap: 0.25rem;
    align-items: center;
  }

  .move-btn {
    background: #1f3d5a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .move-btn:hover:not(:disabled) {
    background: #1f4f80;
  }

  .move-btn.active {
    background: #1f6feb;
    color: #ffffff;
  }

  .move-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .retreat-btn {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .retreat-btn:hover:not(:disabled) {
    background: #30363d;
  }

  .retreat-btn.retreating {
    border-color: #d29922;
    color: #d29922;
  }

  .retreat-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .cancel-btn {
    background: transparent;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .cancel-btn:hover {
    background: #21262d;
    color: #c9d1d9;
  }

  .ship-error {
    color: #f85149;
    font-size: 0.75rem;
    margin: 0 0 0.5rem;
  }

  .transit-section {
    margin-top: 0.4rem;
    border-top: 1px dashed #30363d;
    padding-top: 0.3rem;
  }

  .transit-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    display: block;
    margin-bottom: 0.2rem;
  }

  .ship-row.transit {
    opacity: 0.7;
  }

  .transit-status {
    font-size: 0.72rem;
    color: #6e7681;
    white-space: nowrap;
    cursor: default;
  }
</style>
