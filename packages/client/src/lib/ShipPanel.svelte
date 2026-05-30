<script lang="ts">
  import type { Ship, ShipDesign, Star, PlanetWithStats, ShipBuildQueueItem, Player, ShipHullSize, ShipComponent, Fleet } from '@mooo/shared';
  import { designHasFTL, computeShipCost } from '@mooo/shared';
  import type { SliderKey } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId, queueShipUpdate } from '../stores/gameStore.js';
  import InlineRename from './InlineRename.svelte';

  let {
    ships,
    designs,
    currentPlayer,
    starId,
    stars = [],
    starPlanets = [],
    ownedStarPlanets = [],
    shipBuildQueues = {},
    movingShipId = null,
    player = null,
    selectedShipId = null,
    livePlanetSliders = {},
    hullSizes = [],
    shipComponents = [],
    fleets = [],
    onmovestart,
    onmovecancel,
    warnShipWaste,
    onbuildcomplete,
    onInterceptStart,
  }: {
    ships: Ship[];
    designs: ShipDesign[];
    currentPlayer: number;
    starId: number;
    stars?: Star[];
    starPlanets?: PlanetWithStats[];
    ownedStarPlanets?: PlanetWithStats[];
    shipBuildQueues?: Record<string, ShipBuildQueueItem[]>;
    movingShipId?: number | null;
    player?: Player | null;
    selectedShipId?: number | null;
    livePlanetSliders?: Record<number, Record<SliderKey, number>>;
    hullSizes?: ShipHullSize[];
    shipComponents?: ShipComponent[];
    fleets?: Fleet[];
    onmovestart?: (ship: Ship) => void;
    onmovecancel?: () => void;
    warnShipWaste?: boolean;
    onInterceptStart?: (shipId: number) => void;
    onbuildcomplete?: () => void;
  } = $props();

  /** True when the player has the redirect research technology. */
  const canRedirect = $derived(!!player && player.can_redirect_ships === 1);
  /** True when the player has the FTL Interception technology. */
  const canIntercept = $derived(!!player && player.can_intercept === 1);

  let error = $state('');
  let loading = $state(false);
  let expandedTransitShipIds = $state(new Set<number>());

  // Production UI state
  let selectedDesignId = $state<number | null>(null);

  const designsById = $derived(new Map(designs.map((d) => [d.id, d])));
  const starsById = $derived(new Map(stars.map((s) => [s.id, s])));
  const starPlanetIds = $derived(new Set(starPlanets.map((p) => p.id)));
  const shipsAtStar = $derived(ships.filter((s) =>
    (s.location_type === 'star' && s.location_id === starId)
    || (s.location_type === 'planet' && starPlanetIds.has(s.location_id)),
  ));

  /** Ships currently in transit whose origin is this star. */
  const shipsInTransit = $derived(ships.filter((s) =>
    s.location_type === 'transit' && s.location_id === starId,
  ));

  /** Default selected design to first available design. */
  $effect(() => {
    if (designs.length > 0) {
      if (selectedDesignId === null || !designs.some(d => d.id === selectedDesignId)) {
        selectedDesignId = designs[0].id;
      }
    } else {
      selectedDesignId = null;
    }
  });

  /** Auto-expand transit ship row when selected from map click. */
  $effect(() => {
    if (selectedShipId !== null && shipsInTransit.some(s => s.id === selectedShipId)) {
      if (!expandedTransitShipIds.has(selectedShipId)) {
        const next = new Set(expandedTransitShipIds);
        next.add(selectedShipId);
        expandedTransitShipIds = next;
      }
    }
  });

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

  /** Cancel a dispatched ship (only valid within the same turn it was launched). */
  async function handleCancelDispatched(ship: Ship) {
    loading = true;
    error = '';
    try {
      await api.cancelDispatchedShip({ currentPlayer, ship_id: ship.id });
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

  /** Whether all ships in the fleet can move to another star (every ship has FTL drive). */
  function canFleetMove(ships: Ship[]): boolean {
    return ships.length > 0 && ships.every((s) => canMove(s));
  }

  /**
   * True when the selected star has at least one planet owned by an opponent.
   * Retreat is only meaningful when combat could occur.
   */
  const atOpponentStar = $derived(
    starPlanets.some((p) => p.owner_id !== null && p.owner_id !== currentPlayer),
  );

  /** Queue a ship build at this star system. */
  async function handleBuildShip() {
    if (selectedDesignId === null) return;
    loading = true;
    error = '';
    try {
      await api.buildShip({
        currentPlayer,
        star_id: starId,
        design_id: selectedDesignId,
      });
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /** Remove a build queue item. */
  async function handleRemoveQueueItem(itemId: number) {
    loading = true;
    error = '';
    try {
      await api.removeBuildQueueItem({ currentPlayer, queue_item_id: itemId });
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  // Drag-and-drop state
  let draggedItemId = $state<number | null>(null);
  let dragOverItemId = $state<number | null>(null);

  function handleDragStart(itemId: number) {
    draggedItemId = itemId;
  }

  function handleDragOver(e: DragEvent, itemId: number) {
    e.preventDefault();
    dragOverItemId = itemId;
  }

  function handleDragLeave() {
    dragOverItemId = null;
  }

  async function handleDrop(targetItemId: number) {
    dragOverItemId = null;
    if (draggedItemId === null || draggedItemId === targetItemId) {
      draggedItemId = null;
      return;
    }
    const queue = starBuildQueue;
    const fromIdx = queue.findIndex((i) => i.id === draggedItemId);
    const toIdx = queue.findIndex((i) => i.id === targetItemId);
    draggedItemId = null;
    if (fromIdx === -1 || toIdx === -1) return;

    const reordered = [...queue];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);

    loading = true;
    error = '';
    try {
      await api.reorderBuildQueue({
        currentPlayer,
        star_id: starId,
        ordered_ids: reordered.map((i) => i.id),
      });
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  function handleDragEnd() {
    draggedItemId = null;
    dragOverItemId = null;
  }

  // ── Ship drag-and-drop (for fleet combination) ──
  let shipDraggedId = $state<number | null>(null);
  let shipDragOverId = $state<number | null>(null);

  /** Map of fleet_id -> fleet for display. */
  const fleetsById = $derived(new Map(fleets.map((f) => [f.id, f])));

  /** Ships at star grouped by fleet. Each fleet group has a fleet object and its ships. Solo ships listed separately. */
  const shipsAtStarByFleet = $derived({
    fleets: fleetsById.entries()
      .map(([fleetId, fleet]) => ({ fleet, ships: shipsAtStar.filter((s) => s.fleet_id === fleetId) }))
      .filter((group) => group.ships.length > 0),
    soloShips: shipsAtStar.filter((s) => s.fleet_id == null),
  });

  let expandedFleetIds = $state(new Set<number>());

  function toggleFleetExpanded(fleetId: number) {
    const next = new Set(expandedFleetIds);
    if (next.has(fleetId)) next.delete(fleetId); else next.add(fleetId);
    expandedFleetIds = next;
  }

  function handleShipDragStart(shipId: number) {
    shipDraggedId = shipId;
  }

  function handleShipDragOver(e: DragEvent) {
    e.preventDefault();
  }

  async function handleShipCombine(targetShip: Ship) {
    shipDragOverId = null;
    if (shipDraggedId === null || shipDraggedId === targetShip.id) {
      shipDraggedId = null;
      return;
    }
    loading = true;
    error = '';
    try {
      await api.combineShips({ currentPlayer, ship_ids: [shipDraggedId, targetShip.id] });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
      shipDraggedId = null;
    }
  }

  function handleShipDragEnd() {
    shipDraggedId = null;
    shipDragOverId = null;
  }

  async function handleCombineWithFleet(shipId: number, fleetId: number) {
    loading = true;
    error = '';
    try {
      await api.assignToFleet({ currentPlayer, ship_ids: [shipId], fleet_id: fleetId });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
      shipDraggedId = null;
      shipDragOverId = null;
    }
  }

  async function handleLeaveFleet(ship: Ship) {
    loading = true;
    error = '';
    try {
      await api.removeFromFleet({ currentPlayer, ship_id: ship.id });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /** Build queue for this star system (combined across all owned planets). */
  const starBuildQueue = $derived(shipBuildQueues[String(starId)] ?? []);

  /** Selected design object (for cost display). */
  const selectedDesign = $derived(
    selectedDesignId !== null ? designs.find(d => d.id === selectedDesignId) : undefined,
  );

  const hasProductionSection = $derived(ownedStarPlanets.length > 0);

  /**
   * Compute per-item ETA (turns remaining) for the star system's combined build queue.
   * Total ship output = sum of (shipResources% / 100) * current_gdp across all owned planets.
   * Uses live slider state (from PlanetPanel drag) if available, falling back to server state.
   */
  const starShipOutput = $derived(
    ownedStarPlanets.reduce((sum, planet) => {
      const liveSliders = livePlanetSliders[planet.id];
      const shipResourcesPct = liveSliders?.shipResources ?? planet.shipResources ?? 0;
      return sum + (shipResourcesPct / 100) * (planet.stats?.current_gdp ?? planet.industry ?? 0);
    }, 0),
  );

  const starBuildQueueETA = $derived((): number[] => {
    if (starBuildQueue.length === 0) return [];
    if (starShipOutput <= 0) return starBuildQueue.map(() => Infinity);

    const totalShipOutput = starShipOutput;

    const etas: number[] = [];
    let turn = 0;
    let pointsLeft = 0; // spillover PP from completions within the current turn
    for (const item of starBuildQueue) {
      const design = item.design ?? designsById.get(item.design_id);
      const totalCost = item.total_cost ?? (design ? computeShipCost(design.hull_size, design.components, hullSizes, shipComponents) : 0);
      let remaining = Math.max(0, totalCost - item.production_points_invested);
      // Apply any spillover from the previous item's completion first
      remaining = Math.max(0, remaining - pointsLeft);
      if (remaining === 0) {
        // Completes within the same turn as the previous item; spillover carries on
        pointsLeft = pointsLeft - (totalCost - item.production_points_invested);
        etas.push(turn);
      } else {
        // Needs additional turns; advance turn counter
        const additionalTurns = Math.ceil(remaining / totalShipOutput);
        turn += additionalTurns;
        // PP left after this item completes in its completing turn
        const usedInFinalTurn = remaining % totalShipOutput || totalShipOutput;
        pointsLeft = totalShipOutput - usedInFinalTurn;
        etas.push(turn);
      }
    }
    return etas;
  });



</script>

{#if shipsAtStar.length > 0 || shipsInTransit.length > 0 || hasProductionSection}
  <div class="ship-panel">
    <h3 class="section-title">Ship Designs</h3>
    {#if error}
      <p class="ship-error">{error}</p>
    {/if}
    {#if movingShipId !== null}
      <div class="move-prompt">
        <span class="move-prompt-text">Click a star on the map to move the ship there.</span>
        <button class="cancel-btn" onclick={() => onmovecancel?.()}>Cancel</button>
      </div>
    {/if}
    {#each shipsAtStarByFleet.fleets as group (group.fleet.id)}
      {@const isExpanded = expandedFleetIds.has(group.fleet.id)}
      {@const totalHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
      {@const totalMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
      <div class="fleet-group">
        <div
          class="fleet-header"
          class:collapsed={!isExpanded}
          onclick={() => toggleFleetExpanded(group.fleet.id)}
          ondragover={(e: DragEvent) => { handleShipDragOver(e); shipDragOverId = group.fleet.id; }}
          ondragleave={() => { shipDragOverId = null; }}
          ondrop={() => {
            if (shipDraggedId !== null && shipsAtStarByFleet.soloShips.some(s => s.id === shipDraggedId)) {
              handleCombineWithFleet(shipDraggedId, group.fleet.id);
            }
          }}
          role="button"
          tabindex="0"
          onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') toggleFleetExpanded(group.fleet.id); }}
        >
          <span class="expand-icon">{isExpanded ? '▾' : '▸'}</span>
          <InlineRename value={group.fleet.name} onSave={(n) => {
            api.fleetRename({ currentPlayer, fleet_id: group.fleet.id, name: n });
          }} />
          <span class="fleet-meta">
            {group.ships.length} ship{group.ships.length !== 1 ? 's' : ''} · HP {totalHp}/{totalMaxHp}
          </span>
          {#if canFleetMove(group.ships)}
            <button
              class="fleet-move-btn"
              class:active={movingShipId !== null && group.ships.some(s => s.id === movingShipId)}
              onclick={(e) => {
                e.stopPropagation();
                onmovestart?.(group.ships[0]);
              }}
              disabled={loading || (movingShipId !== null && !group.ships.some(s => s.id === movingShipId))}
              title="Move entire fleet to a star"
            >
              {movingShipId !== null && group.ships.some(s => s.id === movingShipId) ? 'Moving…' : 'Move Fleet'}
            </button>
          {/if}
        </div>
        {#if isExpanded}
          {#each group.ships as ship (ship.id)}
            {@const design = designsById.get(ship.design_id)}
            {@const isMoving = movingShipId === ship.id}
            <div
              class="ship-row fleet-member"
              class:moving={isMoving}
              class:selected={selectedShipId === ship.id}
              class:dragging={shipDraggedId === ship.id}
              draggable={ship.owner_id === $currentPlayerId}
              ondragstart={ship.owner_id === $currentPlayerId ? () => handleShipDragStart(ship.id) : undefined}
              ondragend={ship.owner_id === $currentPlayerId ? () => handleShipDragEnd() : undefined}
            >
              <div class="ship-info">
                <span class="ship-name">
                  {#if ship.owner_id === $currentPlayerId}<InlineRename value={ship.name} onSave={(n) => queueShipUpdate(ship.id, 'name', n)} />{:else}{ship.name}{/if}
                </span>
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
                  {#if ship.dispatched_this_turn === 1}
                    <button
                      class="cancel-dispatch-btn"
                      onclick={() => handleCancelDispatched(ship)}
                      disabled={loading}
                      title="Cancel this ship's dispatch (only available this turn)"
                    >Cancel</button>
                  {/if}
                  <button
                    class="leave-fleet-btn"
                    onclick={() => handleLeaveFleet(ship)}
                    disabled={loading}
                    title="Remove this ship from the fleet"
                  >Leave Fleet</button>
                </div>
              {/if}
            </div>
          {/each}
        {/if}
      </div>
    {/each}
    {#each shipsAtStarByFleet.soloShips as ship (ship.id)}
      {@const design = designsById.get(ship.design_id)}
      {@const isMoving = movingShipId === ship.id}
      <div
        class="ship-row"
        class:moving={isMoving}
        class:selected={selectedShipId === ship.id}
        class:dragging={shipDraggedId === ship.id}
        class:drag-over={shipDragOverId === ship.id}
        draggable={ship.owner_id === $currentPlayerId}
        ondragstart={ship.owner_id === $currentPlayerId ? () => handleShipDragStart(ship.id) : undefined}
        ondragover={ship.owner_id === $currentPlayerId ? (e: DragEvent) => { handleShipDragOver(e); shipDragOverId = ship.id; } : undefined}
        ondragleave={ship.owner_id === $currentPlayerId ? () => { shipDragOverId = null; } : undefined}
        ondrop={ship.owner_id === $currentPlayerId ? () => handleShipCombine(ship) : undefined}
        ondragend={ship.owner_id === $currentPlayerId ? () => handleShipDragEnd() : undefined}
      >
        <div class="ship-info">
          <span class="ship-name">
            {#if ship.owner_id === $currentPlayerId}<InlineRename value={ship.name} onSave={(n) => queueShipUpdate(ship.id, 'name', n)} />{:else}{ship.name}{/if}
          </span>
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
            {#if ship.dispatched_this_turn === 1}
              <button
                class="cancel-dispatch-btn"
                onclick={() => handleCancelDispatched(ship)}
                disabled={loading}
                title="Cancel this ship's dispatch (only available this turn)"
              >Cancel</button>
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
          {@const isExpanded = expandedTransitShipIds.has(ship.id)}
          <div class="ship-row transit" class:selected={selectedShipId === ship.id}>
            <div
              class="ship-info clickable"
              onclick={() => {
                const next = new Set(expandedTransitShipIds);
                if (next.has(ship.id)) next.delete(ship.id); else next.add(ship.id);
                expandedTransitShipIds = next;
              }}
              role="button"
              tabindex="0"
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  const next = new Set(expandedTransitShipIds);
                  if (next.has(ship.id)) next.delete(ship.id); else next.add(ship.id);
                  expandedTransitShipIds = next;
                }
              }}
              title="Click to expand ship details"
            >
              <span class="ship-name">{#if ship.owner_id === $currentPlayerId}<InlineRename value={ship.name} onSave={(n) => queueShipUpdate(ship.id, 'name', n)} />{:else}{ship.name}{/if} <span class="expand-icon">{isExpanded ? '▴' : '▾'}</span></span>
              <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
            </div>
            <div class="ship-hp">
              HP: {ship.hp}/{ship.max_hp}
            </div>
            {#if ship.owner_id === $currentPlayerId}
              <div class="ship-actions">
                <span class="transit-dest">→ {destStar != null ? (starsById.get(destStar)?.name ?? `#${destStar}`) : '?'}</span>
                {#if canRedirect && canMove(ship)}
                  <button
                    class="redirect-btn"
                    onclick={() => onmovestart?.(ship)}
                    disabled={loading || movingShipId !== null}
                    title="Redirect ship to a different star"
                  >Redirect</button>
                {/if}
                {#if canIntercept}
                  <button
                    class="redirect-btn"
                    onclick={() => onInterceptStart?.(ship.id)}
                    disabled={loading}
                    title="Use this ship to intercept an enemy ship in transit"
                  >Intercept</button>
                {/if}
                {#if ship.dispatched_this_turn === 1}
                  <button
                    class="cancel-dispatch-btn"
                    onclick={() => handleCancelDispatched(ship)}
                    disabled={loading}
                    title="Cancel this ship's dispatch (only available this turn)"
                  >Cancel</button>
                {/if}
              </div>
            {/if}
            {#if isExpanded && design}
              <div class="ship-details">
                <span class="detail-label">Components:</span>
                <span class="detail-value">{design.components.join(', ') || '—'}</span>
                <span class="detail-label">Progress:</span>
                <span class="detail-value">{Math.round(ship.transit_progress * 100)}%</span>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if hasProductionSection}
      <div class="production-section">
        {#if warnShipWaste}
          <div class="production-warn">⚠ Excess ship production is being wasted this turn.</div>
        {/if}
        <span class="production-label">Production</span>

        {#if ownedStarPlanets.length > 1}
          <div class="build-row">
            <label class="build-field-label">Building at</label>
            <span class="build-star-planets">{ownedStarPlanets.map(p => p.name).join(', ')}</span>
          </div>
        {/if}

        <div class="build-row">
          <label class="build-field-label" for="build-design-select">Design</label>
          <select
            id="build-design-select"
            class="build-select"
            bind:value={selectedDesignId}
            disabled={loading || designs.length === 0}
          >
            {#each designs as d (d.id)}
              <option value={d.id}>{d.name} ({d.hull_size})</option>
            {/each}
          </select>
        </div>

        {#if selectedDesign}
          <div class="build-cost">
            Cost: {computeShipCost(selectedDesign.hull_size, selectedDesign.components, hullSizes, shipComponents)} PP
          </div>
        {/if}

        <button
          class="build-btn"
          onclick={handleBuildShip}
          disabled={loading || ownedStarPlanets.length === 0 || selectedDesignId === null}
          title="Add ship to build queue"
        >
          Queue Build
        </button>

        {#if starBuildQueue.length > 0}
          <div class="queue-list">
            <div class="queue-header">
              <span class="queue-label">Queue</span>
              <span class="queue-output">{Math.round(starShipOutput)} PP/turn</span>
            </div>
            {#each starBuildQueue as item, idx (item.id)}
              {@const qDesign = item.design ?? designsById.get(item.design_id)}
              {@const eta = starBuildQueueETA()[idx]}
              <div
                class="queue-item"
                class:drag-over={dragOverItemId === item.id}
                class:dragging={draggedItemId === item.id}
                draggable={true}
                ondragstart={() => handleDragStart(item.id)}
                ondragover={(e) => handleDragOver(e, item.id)}
                ondragleave={handleDragLeave}
                ondrop={() => handleDrop(item.id)}
                ondragend={handleDragEnd}
                role="listitem"
              >
                <span class="queue-drag-handle" title="Drag to reorder">⠿</span>
                <span class="queue-pos">{item.position + 1}.</span>
                <span class="queue-name">{qDesign?.name ?? `Design #${item.design_id}`}</span>
                <span class="queue-progress">
                  {item.production_points_invested.toFixed(0)}/{item.total_cost ?? computeShipCost(qDesign?.hull_size ?? '', qDesign?.components ?? [], hullSizes, shipComponents)} PP
                  · {eta === Infinity ? '∞' : eta === 0 ? 'done' : eta + (eta === 1 ? ' turn' : ' turns')}
                </span>
                <button
                  class="queue-delete-btn"
                  onclick={() => handleRemoveQueueItem(item.id)}
                  disabled={loading}
                  title="Remove from queue"
                  aria-label="Remove from build queue"
                >×</button>
              </div>
            {/each}
          </div>
        {:else}
          <p class="queue-empty">No ships queued.</p>
        {/if}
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
    overflow: hidden;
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

  .ship-row.selected {
    background: #0d2e1a;
    border-radius: 3px;
    padding-left: 0.3rem;
    margin: 0 -0.3rem;
    outline: 1px solid #00ffcc44;
  }

  .ship-row.dragging {
    opacity: 0.4;
  }

  .ship-row.drag-over {
    outline: 2px solid #1f6feb;
    outline-offset: -2px;
    border-radius: 3px;
  }

  .fleet-badge {
    display: inline-block;
    margin-left: 0.4rem;
    padding: 0.05rem 0.3rem;
    background: #1a1a3a;
    border: 1px solid #3d3d8f;
    border-radius: 3px;
    font-size: 0.65rem;
    color: #79c0ff;
    white-space: nowrap;
  }

  .fleet-group {
    border-top: 1px solid #21262d;
  }

  .fleet-header {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.2rem;
    font-size: 0.8rem;
    color: #79c0ff;
    cursor: pointer;
    user-select: none;
    border-radius: 3px;
  }

  .fleet-header:hover {
    background: #0d1f38;
  }

  .fleet-header.collapsed {
    padding-left: 0;
  }

  .fleet-meta {
    margin-left: auto;
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .fleet-move-btn {
    background: #1f3d5a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .fleet-move-btn:hover:not(:disabled) {
    background: #1f4f80;
  }

  .fleet-move-btn.active {
    background: #1f6feb;
    color: #ffffff;
  }

  .fleet-move-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ship-row.fleet-member {
    padding-left: 1.2rem;
  }

  .leave-fleet-btn {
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

  .leave-fleet-btn:hover:not(:disabled) {
    background: #21262d;
    color: #f85149;
    border-color: #f85149;
  }

  .leave-fleet-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .ship-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    overflow: hidden;
  }

  .ship-name {
    color: #e6edf3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ship-design {
    font-size: 0.72rem;
    color: #8b949e;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

  .transit-dest {
    font-size: 0.72rem;
    color: #6e7681;
    white-space: nowrap;
  }

  .cancel-transit-btn,
  .redirect-btn {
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

  .cancel-transit-btn:hover:not(:disabled) {
    background: #21262d;
    color: #f85149;
    border-color: #f85149;
  }

  .redirect-btn:hover:not(:disabled) {
    background: #21262d;
    color: #58a6ff;
    border-color: #58a6ff;
  }

  .cancel-transit-btn:disabled,
  .redirect-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .cancel-dispatch-btn {
    background: transparent;
    border: 1px solid #f85149;
    border-radius: 3px;
    color: #f85149;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .cancel-dispatch-btn:hover:not(:disabled) {
    background: #3d1a1a;
  }

  .cancel-dispatch-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .ship-info.clickable {
    cursor: pointer;
    user-select: none;
  }

  .ship-info.clickable:hover {
    opacity: 0.85;
  }

  .expand-icon {
    font-size: 0.65rem;
    color: #6e7681;
    vertical-align: middle;
  }

  .ship-details {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.1rem 0.5rem;
    font-size: 0.7rem;
    color: #8b949e;
    padding: 0.25rem 0.1rem 0.1rem;
    border-top: 1px dotted #21262d;
    margin-top: 0.2rem;
  }

  .detail-label {
    color: #6e7681;
    white-space: nowrap;
  }

  .detail-value {
    color: #c9d1d9;
  }

  /* ── Production section ─────────────────────────────────────────────────── */

  .production-section {
    margin-top: 0.75rem;
    padding-top: 0.5rem;
    border-top: 1px solid #21262d;
  }

  .production-warn {
    margin-bottom: 0.4rem;
    padding: 0.3rem 0.5rem;
    background: rgba(210, 153, 34, 0.12);
    border: 1px solid #d29922;
    border-radius: 3px;
    font-size: 0.72rem;
    color: #d29922;
    animation: waste-pulse 2s ease-in-out infinite;
  }

  @keyframes waste-pulse {
    0%, 100% { background: rgba(210, 153, 34, 0.08); }
    50% { background: rgba(210, 153, 34, 0.18); }
  }

  .production-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    display: block;
    margin-bottom: 0.4rem;
  }

  .build-row {
    display: grid;
    grid-template-columns: 48px 1fr;
    align-items: center;
    gap: 0.35rem;
    margin-bottom: 0.3rem;
  }

  .build-field-label {
    font-size: 0.72rem;
    color: #8b949e;
  }

  .build-select {
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.2rem 0.3rem;
    font-family: monospace;
    font-size: 0.72rem;
    width: 100%;
  }

  .build-select:disabled {
    opacity: 0.5;
  }

  .build-cost {
    font-size: 0.72rem;
    color: #8b949e;
    margin-bottom: 0.4rem;
  }

  .build-btn {
    background: #1a3a1a;
    border: 1px solid #238636;
    border-radius: 3px;
    color: #3fb950;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.4rem;
  }

  .build-btn:hover:not(:disabled) {
    background: #1e4620;
  }

  .build-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .queue-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .queue-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.2rem;
  }

  .queue-output {
    font-size: 0.7rem;
    color: #58a6ff;
  }

  .queue-list {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .queue-item {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.72rem;
    padding: 0.15rem 0;
    border-top: 1px solid #21262d;
    cursor: grab;
    min-width: 0;
  }

  .queue-item.drag-over {
    border-top: 2px solid #1f6feb;
  }

  .queue-item.dragging {
    opacity: 0.4;
  }

  .queue-drag-handle {
    color: #6e7681;
    font-size: 0.8rem;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
  }

  .queue-pos {
    color: #6e7681;
    flex-shrink: 0;
  }

  .queue-name {
    flex: 1;
    color: #c9d1d9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .queue-progress {
    font-size: 0.68rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .queue-empty {
    font-size: 0.72rem;
    color: #6e7681;
    margin: 0.2rem 0 0;
  }

  .queue-delete-btn {
    background: none;
    border: none;
    color: #6e7681;
    cursor: pointer;
    font-size: 0.85rem;
    line-height: 1;
    padding: 0 0.1rem;
    flex-shrink: 0;
    margin-left: auto;
  }

  .queue-delete-btn:hover:not(:disabled) {
    color: #f85149;
  }

  .queue-delete-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
