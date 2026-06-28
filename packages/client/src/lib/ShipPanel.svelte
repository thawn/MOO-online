<script lang="ts">
  import type { Ship, ShipDesign, Star, PlanetWithStats, ShipBuildQueueItem, Player, ShipHullSize, ShipComponent, Fleet } from '@mooo/shared';
  import { designHasFTL, designHasTroopPods, computeShipCost, groupShipsByFleet, canAllShipsMove, isPlayerBlockadedAtStar, computeShipAttack, computePpBreakdown, computeFleetTroops, SHIP_UPKEEP_CONFIG } from '@mooo/shared';
  import type { SliderKey } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId, queueShipUpdate } from '../stores/gameStore.js';
  import InlineRename from './InlineRename.svelte';
  import ShipRow from './ShipRow.svelte';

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
    reachableStarIds,
    onmovestart,
    onmovecancel,
    warnShipWaste,
    onbuildcomplete,
    onInterceptStart,
    emergencyFundingPp = 0,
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
    reachableStarIds?: Set<number>;
    onmovestart?: (ship: Ship) => void;
    onmovecancel?: () => void;
    warnShipWaste?: boolean;
    onInterceptStart?: (shipId: number) => void;
    onbuildcomplete?: () => void;
    emergencyFundingPp?: number;
  } = $props();

  /** True when the player has the redirect research technology. */
  const canRedirect = $derived(!!player && player.can_redirect_ships === 1);
  /** True when the player has the FTL Interception technology. */
  const canIntercept = $derived(!!player && player.can_intercept === 1);

  let error = $state('');
  let loading = $state(false);
  let expandedTransitShipIds = $state(new Set<number>());
  let expandedTransitFleetIds = $state(new Set<number>());
  /** Track which transit ships are currently being cancelled. */
  let cancellingTransitShipIds = $state(new Set<number>());

  // Production UI state
  let selectedDesignId = $state<number | null>(null);

  const designsById = $derived((() => {
    const map = new Map(designs.map((d) => [d.id, d]));
    // Include server-denormalized designs for ships (e.g., surrendered ships).
    // Only fills gaps — existing keys are already the owner's own designs.
    for (const s of ships) {
      if (s.design && !map.has(s.design_id)) {
        map.set(s.design_id, s.design);
      }
    }
    return map;
  })());
  const starsById = $derived(new Map(stars.map((s) => [s.id, s])));
  const starPlanetIds = $derived(new Set(starPlanets.map((p) => p.id)));
  /** Ships at the star itself (not orbiting any planet). */
  const shipsAtStarLevel = $derived(ships.filter((s) =>
    s.location_type === 'star' && s.location_id === starId,
  ));

  /** Ships orbiting planets in this star system (location_type === 'planet'). */
  const shipsOrbitingPlanets = $derived(ships.filter((s) =>
    s.location_type === 'planet' && starPlanetIds.has(s.location_id),
  ));

  /** All ships at the star system (star-level + orbiting). Used for fleet ops and production visibility. */
  const shipsAtStar = $derived(shipsAtStarLevel.concat(shipsOrbitingPlanets));

  /** Ships currently in transit whose origin is this star. */
  const shipsInTransit = $derived(ships.filter((s) =>
    s.location_type === 'transit' && s.location_id === starId,
  ));

  /**
   * True when the current player has an active blockade at this star.
   * (At least one of their armed ships at the star has is_blockading=true.)
   */
  const isBlockadingThisStar = $derived(
    shipComponents.length > 0 &&
    shipsAtStar.some(
      (s) =>
        s.owner_id === currentPlayer &&
        s.location_type === 'star' &&
        s.is_blockading &&
        computeShipAttack(designsById.get(s.design_id)?.components ?? [], shipComponents) > 0,
    ),
  );

  /**
   * True when this star is blockaded by an opponent.
   */
  const isBlockadedByOpponent = $derived(
    shipComponents.length > 0 &&
    isPlayerBlockadedAtStar(
      shipsAtStar.map((s) => ({ ...s, design: designsById.get(s.design_id) })),
      starId,
      currentPlayer,
      shipComponents,
    ),
  );

  /** True when current player has armed ships at the star (not just in transit). */
  const hasArmedShipsAtStar = $derived(
    shipComponents.length > 0 &&
    shipsAtStar.some(
      (s) =>
        s.owner_id === currentPlayer &&
        s.location_type === 'star' &&
        computeShipAttack(designsById.get(s.design_id)?.components ?? [], shipComponents) > 0,
    ),
  );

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
    * Activate or deactivate a blockade/defense at this star system.
    * Affects all armed ships owned by the current player at this star.
   */
  async function handleToggleBlockade() {
    loading = true;
    error = '';
    try {
      await api.toggleBlockade({
        currentPlayer,
        star_id: starId,
        active: !isBlockadingThisStar,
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

  /** Cancel all fleet members in transit (works for both dispatched and in-transit ships). */
  async function handleCancelTransitFleet(ships: Ship[]) {
    loading = true;
    for (const s of ships) {
      await handleCancelTransitShip(s);
    }
    loading = false;
  }

  async function handleCancelTransitShip(ship: Ship) {
    const cancelling = new Set(cancellingTransitShipIds);
    cancelling.add(ship.id);
    cancellingTransitShipIds = cancelling;
    try {
      if (ship.dispatched_this_turn === 1) {
        await api.cancelDispatchedShip({ currentPlayer, ship_id: ship.id });
      } else {
        await api.cancelShipTransit({ currentPlayer, ship_id: ship.id });
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await gameStore.load(currentPlayer);
  }

  /** Cancel all orbiting troop ships for a planet. */
  async function handleCancelOrbitFleet(ships: Ship[]) {
    loading = true;
    for (const s of ships) {
      await handleCancelOrbitShip(s);
    }
    loading = false;
  }

  /** Recall a single orbiting troop ship back to the star. */
  async function handleCancelOrbitShip(ship: Ship) {
    loading = true;
    error = '';
    try {
      await api.cancelOrbit({ currentPlayer, ship_id: ship.id });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await gameStore.load(currentPlayer);
    loading = false;
  }

  /** Check if a ship can be cancelled in transit (owner + dispatched or full transit). */
  function canCancelTransit(ship: Ship): boolean {
    if (ship.owner_id !== currentPlayer) return false;
    if (ship.location_type !== 'transit') return false;
    return ship.dispatched_this_turn === 1 || ship.transit_progress >= 0;
  }

  function toggleTransitFleetExpanded(fleetId: number) {
    const next = new Set(expandedTransitFleetIds);
    if (next.has(fleetId)) next.delete(fleetId); else next.add(fleetId);
    expandedTransitFleetIds = next;
  }

  /** Whether this ship can move to another star (has FTL drive). */
  function canMove(ship: Ship): boolean {
    const design = designsById.get(ship.design_id);
    if (!design || !designHasFTL(design)) return false;
    if (reachableStarIds && ship.location_type === 'star' && !reachableStarIds.has(ship.location_id)) return false;
    return true;
  }

  /** Whether the ship is stranded at an unreachable system. */
  function isShipStranded(ship: Ship): boolean {
    if (!reachableStarIds || ship.location_type !== 'star') return false;
    return !reachableStarIds.has(ship.location_id);
  }

  /** Whether all ships in the fleet can move to another star (every ship has FTL drive). */
  function canFleetMove(ships: Ship[]): boolean {
    return canAllShipsMove(ships, canMove);
  }

  /**
    * True when the selected star has at least one planet owned by an opponent.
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

  // ── Pointer-based drag for build queue, fleet merge, ship combine ──
  // Build queue drag state
  let draggedItemId = $state<number | null>(null);
  let dragOverItemId = $state<number | 'end' | null>(null);

  // Fleet/ship drag state
  let shipDraggedId = $state<number | null>(null);
  let shipDragOverId = $state<number | null>(null);
  let fleetDraggedId = $state<number | null>(null);
  let fleetDragOverId = $state<number | null>(null);

  // Unified pointer drag tracking
  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragActive = false;
  const DRAG_THRESHOLD = 4;

  /** Element under point, filtered to the drag target class or null. May return 'end' for the queue end-zone. */
  function findDragTarget(className: string, x: number, y: number, excludeId: number | null) {
    const els = document.querySelectorAll(`.${className}[data-drag-id]`);
    for (const el of els) {
      const idAttr = el.getAttribute('data-drag-id');
      if (idAttr === null) continue;
      if (idAttr === 'end') {
        const rect = el.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          return 'end';
        }
        continue;
      }
      const parsed = parseInt(idAttr, 10);
      if (isNaN(parsed) || parsed === excludeId) continue;
      const rect = el.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return parsed;
      }
    }
    return null;
  }

  /** Ship row pointerdown — starts solo ship drag */
  function handleShipPointerDown(e: PointerEvent, shipId: number) {
    e.preventDefault();
    resetDrag();
    shipDraggedId = shipId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragActive = true;
    window.addEventListener('pointermove', handleDragPointerMove, { passive: true });
    window.addEventListener('pointerup', handleWindowPointerUp);
  }

  /** Fleet header pointerdown — starts fleet drag */
  function handleFleetPointerDown(e: PointerEvent, fleetId: number) {
    e.preventDefault();
    resetDrag();
    fleetDraggedId = fleetId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragActive = true;
    window.addEventListener('pointermove', handleDragPointerMove, { passive: true });
    window.addEventListener('pointerup', handleWindowPointerUp);
  }

  /** Build queue item pointerdown — starts queue item drag */
  function handleQueuePointerDown(e: PointerEvent, itemId: number) {
    e.preventDefault();
    resetDrag();
    draggedItemId = itemId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragActive = true;
    window.addEventListener('pointermove', handleDragPointerMove, { passive: true });
    window.addEventListener('pointerup', handleWindowPointerUp);
  }

  /** Container-level pointermove — tracks all drag types */
  function handleDragPointerMove(e: PointerEvent) {
    if (!dragActive) return;

    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (!isDragging) {
      if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
      isDragging = true;
    }
    if (!isDragging) return;

    if (draggedItemId !== null) {
      dragOverItemId = findDragTarget('queue-drag-target', e.clientX, e.clientY, draggedItemId);
    }
    if (fleetDraggedId !== null) {
      const fleetTarget = findDragTarget('fleet-header', e.clientX, e.clientY, fleetDraggedId);
      if (typeof fleetTarget === 'number') {
        fleetDragOverId = fleetTarget;
        shipDragOverId = null;
        return;
      }
    }
    if (shipDraggedId !== null) {
      const fleetTarget = findDragTarget('fleet-header', e.clientX, e.clientY, null);
      if (typeof fleetTarget === 'number') {
        fleetDragOverId = fleetTarget;
        shipDragOverId = null;
        return;
      }
      fleetDragOverId = null;
      const shipTarget = findDragTarget('ship-row', e.clientX, e.clientY, shipDraggedId);
      if (typeof shipTarget === 'number') {
        shipDragOverId = shipTarget;
      }
    }
  }

  function handleDragPointerUp() {
    if (isDragging) {
      if (draggedItemId !== null) {
        executeQueueReorder();
      } else if (fleetDraggedId !== null || (shipDraggedId !== null && fleetDragOverId !== null)) {
        executeMergeFleet();
      } else if (shipDraggedId !== null) {
        executeShipCombine();
      } else {
        resetDrag();
      }
    } else {
      resetDrag();
    }
  }

  /** Reset all drag state */
  function resetDrag() {
    window.removeEventListener('pointermove', handleDragPointerMove);
    window.removeEventListener('pointerup', handleDragPointerUp);
    draggedItemId = null;
    dragOverItemId = null;
    shipDraggedId = null;
    shipDragOverId = null;
    fleetDraggedId = null;
    fleetDragOverId = null;
    isDragging = false;
    dragActive = false;
  }

  /** Window-level pointerup — executes drag action and resets state. Single execution guard to prevent double-reset. */
  function handleWindowPointerUp() {
    if (dragActive) {
      handleDragPointerUp();
    }
    resetDrag();
  }

  /** Execute build queue reorder: move item to new position in the queue. */
  function executeQueueReorder() {
    if (draggedItemId === null || dragOverItemId === null) {
      resetDrag();
      return;
    }
    const queueItems = (shipBuildQueues as Record<string, any>)[`${starId}`] ?? [];
    const reordered = [...queueItems.map((item: any) => item.id)];
    const qi = reordered.indexOf(draggedItemId);
    if (qi !== -1) reordered.splice(qi, 1);
    if (dragOverItemId === 'end') {
      reordered.push(draggedItemId);
    } else {
      const targetIdx = reordered.indexOf(dragOverItemId);
      if (targetIdx !== -1) reordered.splice(targetIdx, 0, draggedItemId);
    }
    loading = true;
    error = '';
    (async () => {
      try {
        await api.reorderBuildQueue({
          currentPlayer,
          star_id: starId,
          ordered_ids: reordered,
        });
        await gameStore.load(currentPlayer);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      } finally {
        loading = false;
        resetDrag();
      }
    })();
  }

  /** Execute fleet merge: merge dragged fleet into target fleet. */
  async function executeMergeFleet() {
    if (fleetDraggedId === null && shipDraggedId === null) return;
    if (fleetDragOverId === null) {
      resetDrag();
      return;
    }
    loading = true;
    error = '';
    try {
      if (fleetDraggedId !== null) {
        await api.mergeFleets({
          currentPlayer,
          source_fleet_id: fleetDraggedId,
          target_fleet_id: fleetDragOverId,
        });
      } else if (shipDraggedId !== null) {
        await api.assignToFleet({
          currentPlayer,
          ship_ids: [shipDraggedId],
          fleet_id: fleetDragOverId,
        });
      }
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
      resetDrag();
    }
  }

  /** Execute ship combine: combine 2 solo ships into a fleet. */
  async function executeShipCombine() {
    if (shipDraggedId === null) {
      resetDrag();
      return;
    }
    const targetShip = shipsAtStar.find((s) => s.id === shipDragOverId);
    if (!targetShip) {
      resetDrag();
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
      resetDrag();
    }
  }

  /** Ships at star-level grouped by fleet. Each fleet group has a fleet object and its ships. Solo ships listed separately. */
  const shipsAtStarByFleet = $derived(groupShipsByFleet(shipsAtStarLevel, fleets));

  /** True when there are 2+ FTL ships at this star that are not all already in a single fleet. */
  const canMergeAllAtStar = $derived(
    (() => {
      const ftlShips = shipsAtStarLevel.filter((s) => canMove(s));
      if (ftlShips.length < 2) return false;
      const grouped = groupShipsByFleet(ftlShips, fleets);
      return grouped.fleets.length > 1 ||
        (grouped.fleets.length >= 1 && grouped.soloShips.length > 0) ||
        grouped.soloShips.length >= 2;
    })()
  );

  /** True when there are 2+ FTL-capable ships at this star. */
  const canMoveAllAtStar = $derived(shipsAtStarLevel.filter((s) => canMove(s)).length >= 2);

  const planetsByIdMap = $derived(new Map(starPlanets.map((p) => [p.id, p])));

  /** Orbiting ships grouped by planet, only those at enemy planets with troop pods. */
  const orbitingShipsByPlanet = $derived(
    (() => {
      const result: { planet: PlanetWithStats; ships: Ship[] }[] = [];
      for (const s of shipsOrbitingPlanets) {
        const planet = planetsByIdMap.get(s.location_id);
        if (!planet) continue;
        if (planet.owner_id == null || planet.owner_id === currentPlayer) continue;
        const design = designsById.get(s.design_id);
        if (!design || !designHasTroopPods(design)) continue;
        const existing = result.find((g) => g.planet.id === planet.id);
        if (existing) {
          existing.ships.push(s);
        } else {
          result.push({ planet, ships: [s] });
        }
      }
      return result;
    })()
  );

  /** All orbiting troop pod ships for enemy planets (flat list). */
  const orbitingEnemyShips = $derived(
    orbitingShipsByPlanet.flatMap((g) => g.ships)
  );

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

  async function handleMergeFleets(sourceFleetId: number, targetFleetId: number) {
    loading = true;
    error = '';
    try {
      await api.mergeFleets({ currentPlayer, source_fleet_id: sourceFleetId, target_fleet_id: targetFleetId });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
      fleetDraggedId = null;
      fleetDragOverId = null;
    }
  }

  /** Merge all FTL ships at this star into one fleet. */
  async function handleMergeAllAtStar() {
    loading = true;
    error = '';
    try {
      const ftlShipIds = shipsAtStarLevel.filter((s) => canMove(s)).map((s) => s.id);
      await api.combineShips({ currentPlayer, ship_ids: ftlShipIds });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /** Merge all FTL ships at this star into one fleet and enter move mode. */
  async function handleMoveAllAtStar() {
    const ftlShipIds = shipsAtStarLevel.filter((s) => canMove(s)).map((s) => s.id);
    if (ftlShipIds.length < 2) return;
    loading = true;
    error = '';
    try {
      await api.combineShips({ currentPlayer, ship_ids: ftlShipIds });
      await gameStore.load(currentPlayer);
      const firstShip = shipsAtStarLevel.filter((s) => canMove(s))[0];
      if (firstShip) onmovestart?.(firstShip);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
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

  /** Player credits (from the Player object passed in). */
  const playerCredits = $derived(player?.credits ?? 0);

  /** Whether this star already has a trade goods in the queue. */
  const hasTradeGoods = $derived(
    starBuildQueue.some((item) => item.is_trade_goods),
  );

  /** True when queue has at least one real (non-repeat, non-trade-goods) item to repeat. */
  const canRepeat = $derived(
    starBuildQueue.some((item) => !item.is_trade_goods && !item.is_repeat),
  );

  /** State for buy credits — tracks which item is being bought. */
  let buyerId = $state<number | null>(null);

  /** Compute credits needed to buy out a queue item (complete it via credits). */
  function creditsNeededForItem(item: ShipBuildQueueItem): number {
    const totalPp = item.total_cost ?? (item.design
      ? computeShipCost(item.design.hull_size, item.design.components, hullSizes, shipComponents)
      : 0);
    const creditsAlready = item.credits_allocated ?? 0;
    const ppFromCredits = creditsAlready * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
    const remaining = Math.max(0, totalPp - item.production_points_invested - ppFromCredits);
    return Math.ceil(remaining / SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO);
  }

  /** Queue a repeat item at this star system (clones the item immediately before it). */
  async function handleRepeatQueueItem() {
    loading = true;
    error = '';
    try {
      await api.repeatQueueItem({
        currentPlayer,
        star_id: starId,
      });
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleBuildTradeGoods() {
    loading = true;
    error = '';
    try {
      await api.buildTradeGoods({
        currentPlayer,
        star_id: starId,
      });
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleAllocateCredits(item: ShipBuildQueueItem) {
    loading = true;
    error = '';
    buyerId = null;
    try {
      await api.allocateCredits({
        currentPlayer,
        queue_item_id: item.id,
      });
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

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

  const tradeGoodsCount = $derived(
    starBuildQueue.filter((item) => item.is_trade_goods).length
  );

  const ppBreakdown = $derived(
    computePpBreakdown(starShipOutput, emergencyFundingPp, tradeGoodsCount)
  );

  const shipPp = $derived(ppBreakdown.shipPp);

  const systemCreditsPerTurn = $derived(
    Math.round((ppBreakdown.emergencyFundingPp + ppBreakdown.tradeGoodsPp) * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO)
  );

    const starBuildQueueETA = $derived((): number[] => {
        if (starBuildQueue.length === 0) return [];
        const shipQueue = starBuildQueue.filter((item) => !item.is_trade_goods && !item.is_repeat);
        if (shipQueue.length === 0) return starBuildQueue.map(() => Infinity);
        if (!shipPp || shipPp <= 0) return starBuildQueue.map((item) => item.is_trade_goods ? Infinity : Infinity);

        // Compute ETAs for ships only (repeat/trade-goods items are skipped)
        const shipEtas: number[] = [];
        let turn = 0;
        let pointsLeft = 0;
        for (const item of shipQueue) {
          const design = item.design ?? designsById.get(item.design_id);
          const totalCost = item.total_cost ?? (design ? computeShipCost(design.hull_size, design.components, hullSizes, shipComponents) : 0);
          const ppFromCredits = (item.credits_allocated ?? 0) * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
          let remaining = Math.max(0, totalCost - item.production_points_invested - ppFromCredits);
          remaining = Math.max(0, remaining - pointsLeft);
          if (remaining === 0) {
            pointsLeft = pointsLeft - (totalCost - item.production_points_invested - ppFromCredits);
            shipEtas.push(turn);
          } else {
            const additionalTurns = Math.ceil(remaining / shipPp);
            turn += additionalTurns;
            const usedInFinalTurn = remaining % shipPp || shipPp;
            pointsLeft = shipPp - usedInFinalTurn;
            shipEtas.push(turn);
          }
        }

        const result: number[] = [];
        let shipIdx = 0;
        for (const item of starBuildQueue) {
          if (item.is_trade_goods || item.is_repeat) {
            result.push(Infinity);
          } else {
            result.push(shipEtas[shipIdx] ?? Infinity);
            shipIdx++;
          }
        }
        return result;
      });



</script>

{#if shipsAtStar.length > 0 || orbitingShipsByPlanet.length > 0 || shipsInTransit.length > 0 || hasProductionSection}
  <div class="ship-panel">
    <h3 class="section-title">Ship Designs</h3>
    {#if error}
      <p class="ship-error">{error}</p>
    {/if}
    {#if isBlockadedByOpponent}
      <div class="blockade-warning">
        ⚠ This system is under enemy blockade — FTL departure blocked
      </div>
    {/if}
    {#if hasArmedShipsAtStar}
      {@const isOwnStar = ownedStarPlanets.length > 0}
      <div class="blockade-controls">
        <button
          class="blockade-btn"
          class:active={isBlockadingThisStar}
          onclick={handleToggleBlockade}
          disabled={loading}
          title={isBlockadingThisStar
            ? (isOwnStar
                ? 'Deactivate defend — allow opponents to colonize and leave'
                : 'Deactivate blockade — allow opponents to colonize and leave')
            : (isOwnStar
                ? 'Activate defend — prevent opponents from colonizing or leaving this system'
                : 'Activate blockade — prevent opponents from colonizing or leaving this system')}
        >
          {isBlockadingThisStar
            ? (isOwnStar ? '⊘ End Defend' : '⊘ End Blockade')
            : (isOwnStar ? '⊗ Defend' : '⊗ Blockade')}
        </button>
        {#if isBlockadingThisStar}
          <span class="blockade-active-label">{isOwnStar ? 'Defend active' : 'Blockade active'}</span>
        {/if}
      </div>
    {/if}
    {#if canMergeAllAtStar || canMoveAllAtStar}
      <div class="blockade-controls">
        {#if canMergeAllAtStar}
          <button
            class="blockade-btn"
            onclick={handleMergeAllAtStar}
            disabled={loading}
            title="Merge all FTL ships at this star into one fleet"
          >
            Combine All
          </button>
        {/if}
        {#if canMoveAllAtStar && movingShipId === null}
          <button
            class="blockade-btn"
            onclick={handleMoveAllAtStar}
            disabled={loading}
            title="Combine all FTL ships at this star into one fleet and move it"
          >
            Move All
          </button>
        {/if}
      </div>
    {/if}
    {#if movingShipId !== null}
      <div class="move-prompt">
        <span class="move-prompt-text">Click a star on the map to move the ship there.</span>
        <button class="cancel-btn" onclick={() => onmovecancel?.()}>Cancel</button>
      </div>
    {/if}
    <div class="ships-section" role="list">
    {#each shipsAtStarByFleet.fleets as group (group.fleet.id)}
      {@const isExpanded = expandedFleetIds.has(group.fleet.id)}
      {@const totalHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
      {@const totalMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
      <div class="fleet-group">
        <div
          class="fleet-header"
          data-drag-id={group.fleet.id}
          class:collapsed={!isExpanded}
          class:fleet-drag-over={fleetDragOverId === group.fleet.id}
          class:ship-drag-over={shipDragOverId === group.fleet.id}
          class:fleet-dragging={fleetDraggedId === group.fleet.id}
          role="button"
          tabindex="0"
          onclick={() => toggleFleetExpanded(group.fleet.id)}
          onkeydown={(e: KeyboardEvent) => {
            e.preventDefault();
            toggleFleetExpanded(group.fleet.id);
          }}
        >
          <span class="fleet-drag-handle" title="Drag to merge fleet" onpointerdown={(e) => handleFleetPointerDown(e, group.fleet.id)} onclick={(e) => e.stopPropagation()}>⠿</span>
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
            <ShipRow
              {ship}
              design={designsById.get(ship.design_id)}
              currentPlayerId={$currentPlayerId}
              {canMove}
               isStranded={isShipStranded(ship)}

               {movingShipId}
               {selectedShipId}
               isFleetMember={true}
               {shipDraggedId}
               {shipDragOverId}
               handleMoveStart={onmovestart!}
               handleMoveCancel={onmovecancel!}
               handleCancelDispatched={handleCancelDispatched}
               handleLeaveFleet={handleLeaveFleet}
            />
          {/each}
        {/if}
      </div>
    {/each}
    {#each shipsAtStarByFleet.soloShips as ship (ship.id)}
      <ShipRow
        {ship}
        design={designsById.get(ship.design_id)}
        currentPlayerId={$currentPlayerId}
        {canMove}
        isStranded={isShipStranded(ship)}
        {loading}
        {movingShipId}
        {selectedShipId}
        {shipDraggedId}
        {shipDragOverId}
        handleMoveStart={onmovestart!}
        handleMoveCancel={onmovecancel!}
        handleCancelDispatched={handleCancelDispatched}
        handleShipPointerDown={(e: PointerEvent) => handleShipPointerDown(e, ship.id)}
      />
              {/each}
           </div>
    {#if orbitingShipsByPlanet.length > 0}
      <div class="transit-section">
        <span class="transit-label">Orbiting</span>
        {#each orbitingShipsByPlanet as group (group.planet.id)}
          {@const totalHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
          {@const totalMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
          {@const troopCount = computeFleetTroops(group.ships, shipComponents)}
          {@const showShip = group.ships[0]}
          {@const showDesign = showShip ? designsById.get(showShip.design_id) : undefined}
          <div class="fleet-group fleet-group-orbiting">
            <div class="fleet-header fleet-header-orbiting">
              <span class="orbiting-planet" title="Target planet">⊕ {group.planet.name}</span>
              <span class="fleet-meta">
                {group.ships.length} ship{group.ships.length !== 1 ? 's' : ''} · HP {totalHp}/{totalMaxHp} · {troopCount} pod{(troopCount !== 1 ? 's' : '')}
              </span>
              <span class="orbiting-note">invade next turn</span>
              {#if group.ships[0]?.owner_id === currentPlayer}
                <button
                  class="cancel-dispatch-btn orbit-cancel-all"
                  onclick={(e) => { e.stopPropagation(); handleCancelOrbitFleet(group.ships); }}
                  disabled={loading}
                  title="Cancel all — move ships back to star"
                >Cancel All</button>
              {/if}
            </div>
            {#if showShip}
              <div class="ship-row fleet-member">
                <div class="ship-info">
                  <span class="ship-name">
                    {#if showShip.owner_id === currentPlayer}<InlineRename value={showShip.name} onSave={(n) => queueShipUpdate(showShip.id, 'name', n)} />{:else}{showShip.name}{/if}
                  </span>
                  <span class="ship-design">{showDesign?.hull_size ?? '?'} · {showDesign?.name ?? '?'}</span>
                </div>
                <div class="ship-hp">
                  HP: {showShip.hp}/{showShip.max_hp}
                </div>
                {#if showShip.owner_id === currentPlayer}
                  <div class="ship-actions">
                    <button
                      class="cancel-dispatch-btn"
                      onclick={() => handleCancelOrbitShip(showShip)}
                      disabled={loading}
                      title="Cancel invasion — move this ship back to star"
                    >Cancel</button>
                  </div>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
    {#if shipsInTransit.length > 0}
       {@const transitByFleet = groupShipsByFleet(shipsInTransit, fleets)}
       <div class="transit-section">
         <span class="transit-label">In transit</span>
       {#each transitByFleet.fleets as group (group.fleet.id)}
         {@const isFleetExpanded = expandedTransitFleetIds.has(group.fleet.id)}
         {@const totalFleetHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
         {@const totalFleetMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
         {@const allCancellable = group.ships.every(canCancelTransit)}
         {@const anyCancellable = group.ships.some(canCancelTransit)}
         {@const destStarId = group.ships[0].dest_star_id}
         <div class="fleet-group">
           <div
             class="fleet-header fleet-header-transit"
             class:collapsed={!isFleetExpanded}
             role="button"
             tabindex="0"
             onclick={() => toggleTransitFleetExpanded(group.fleet.id)}
             onkeydown={(e: KeyboardEvent) => {
               e.preventDefault();
               toggleTransitFleetExpanded(group.fleet.id);
             }}
           >
             <span class="expand-icon">{isFleetExpanded ? '▾' : '▸'}</span>
             <span class="fleet-name-transit">{group.fleet.name}</span>
             <span class="fleet-meta">
               {group.ships.length} ship{group.ships.length !== 1 ? 's' : ''} · HP {totalFleetHp}/{totalFleetMaxHp}
             </span>
             <span class="transit-dest">→ {destStarId != null ? (starsById.get(destStarId)?.name ?? `#${destStarId}`) : '?'}</span>
             {#if canRedirect && group.ships.some(s => canCancelTransit(s) && canMove(s))}
               <button
                 class="redirect-btn"
                 onclick={(e) => {
                   e.stopPropagation();
                   onmovestart?.(group.ships[0]);
                 }}
                 disabled={loading || movingShipId !== null}
                 title="Redirect fleet to a different star"
               >Redirect</button>
             {/if}
             {#if allCancellable}
               <button
                 class="cancel-dispatch-btn"
                 onclick={(e) => {
                   e.stopPropagation();
                   handleCancelTransitFleet(group.ships);
                 }}
                 disabled={loading}
                 title="Cancel entire fleet transit"
               >Cancel All</button>
             {/if}
           </div>
           {#if isFleetExpanded}
             {#each group.ships as ship (ship.id)}
               {@const design = designsById.get(ship.design_id)}
               {@const shipDestStar = ship.dest_star_id}
               {@const shipExpanded = expandedTransitShipIds.has(ship.id)}
               <div class="ship-row transit fleet-member">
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
                   <span class="ship-name">{#if ship.owner_id === $currentPlayerId}<InlineRename value={ship.name} onSave={(n) => queueShipUpdate(ship.id, 'name', n)} />{:else}{ship.name}{/if} <span class="expand-icon">{shipExpanded ? '▴' : '▾'}</span></span>
                   <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
                 </div>
                 <div class="ship-hp">
                   HP: {ship.hp}/{ship.max_hp}
                 </div>
                 {#if ship.owner_id === $currentPlayerId}
                   <div class="ship-actions">
                     <span class="transit-dest">→ {shipDestStar != null ? (starsById.get(shipDestStar)?.name ?? `#${shipDestStar}`) : '?'}</span>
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
                     {#if canCancelTransit(ship)}
                       <button
                         class="cancel-dispatch-btn"
                         onclick={() => handleCancelTransitShip(ship)}
                         disabled={loading || cancellingTransitShipIds.has(ship.id)}
                         title="Cancel this ship's transit"
                       >{cancellingTransitShipIds.has(ship.id) ? '...' : 'Cancel'}</button>
                     {/if}
                   </div>
                 {/if}
                 {#if shipExpanded && design}
                   <div class="ship-details">
                     <span class="detail-label">Components:</span>
                     <span class="detail-value">{design.components.join(', ') || '—'}</span>
                     <span class="detail-label">Progress:</span>
                     <span class="detail-value">{Math.round(ship.transit_progress * 100)}%</span>
                   </div>
                 {/if}
               </div>
             {/each}
           {/if}
         </div>
       {/each}
       {#each transitByFleet.soloShips as ship (ship.id)}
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
               {#if canCancelTransit(ship)}
                 <button
                   class="cancel-dispatch-btn"
                   onclick={() => handleCancelTransitShip(ship)}
                   disabled={loading || cancellingTransitShipIds.has(ship.id)}
                   title="Cancel this ship's transit"
                 >{cancellingTransitShipIds.has(ship.id) ? '...' : 'Cancel'}</button>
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
        <div class="production-header">
          <span class="production-label">Production</span>
          <span class="credits-display">+{systemCreditsPerTurn} cr/turn</span>
        </div>

        {#if ownedStarPlanets.length > 1}
          <div class="build-row">
            <label class="build-field-label" for="building-at-placeholder">Building at</label>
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

          <button
            class="repeat-btn"
            onclick={handleRepeatQueueItem}
            disabled={loading || !canRepeat}
            title="Add repeat — permanently clones the item before it each time it completes"
          >
            Repeat Previous
          </button>

          {#if !hasTradeGoods}
            <button
              class="build-gen-btn"
              onclick={handleBuildTradeGoods}
              disabled={loading}
              title="Add a trade goods — converts available PP into credits (2 PP = 1 credit/turn)"
            >
              Build Trade Goods (2PP = 1 credit)
            </button>
          {/if}

        {#if starBuildQueue.length > 0}
          <div class="queue-list" role="list">
            <div class="queue-header">
              <span class="queue-label">Queue</span>
               <span class="queue-output">
                 {Math.round(starShipOutput)} PP/turn · {(() => {
                   const parts: string[] = [];
                   const efCr = Math.round(ppBreakdown.emergencyFundingPp);
                   const tgCr = Math.round(ppBreakdown.tradeGoodsPp);
                   const shipVal = Math.round(ppBreakdown.shipPp);
                   if (efCr > 0) parts.push(`Emergency funding: ${efCr}`);
                   if (tgCr > 0) parts.push(`Trade Goods: ${tgCr}`);
                   parts.push(`Ships: ${shipVal}`);
                   return parts.join(' · ');
                 })()}
              </span>
            </div>
            {#each starBuildQueue as item, idx (item.id)}
                {@const qDesign = item.design ?? designsById.get(item.design_id)}
                {@const eta = starBuildQueueETA()[idx]}
                {@const isGen = item.is_trade_goods}
                {@const isRepeat = item.is_repeat}
                  <div
                    class="queue-item queue-drag-target"
                    data-drag-id={item.id}
                    draggable="true"
                    class:drag-over={dragOverItemId === item.id}
                    class:dragging={draggedItemId === item.id}
                    class:generator={isGen}
                    class:repeat={isRepeat}
                      role="listitem"
                    >
                     <span class="queue-drag-handle" title="Drag to reorder" onpointerdown={(e) => handleQueuePointerDown(e, item.id)}>⠿</span>
                 <span class="queue-pos">{idx + 1}.</span>
                 <span class="queue-name">{isGen ? 'Trade Goods' : isRepeat ? '↻ Repeat' : (qDesign?.name ?? `Design #${item.design_id}`)}</span>
                  {#if isGen}
                    <span class="queue-gen-info">Trade Goods</span>
                  {:else if isRepeat}
                    <span class="queue-gen-info">Repeat</span>
                 {:else}
                   <span class="queue-progress">
                     {(item.production_points_invested + ((item.credits_allocated ?? 0) * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO)).toFixed(0)}/{item.total_cost ?? computeShipCost(qDesign?.hull_size ?? '', qDesign?.components ?? [], hullSizes, shipComponents)} PP
                     · {eta === Infinity ? '∞' : eta === 0 ? 'done' : eta + (eta === 1 ? ' turn' : ' turns')}
                   </span>
                   {#if buyerId === item.id}
                     <span class="buying-label">Buying...</span>
                   {:else}
                     {@const needed = creditsNeededForItem(item)}
                     {#if needed > 0 && playerCredits >= needed}
                       <button
                         class="buy-btn"
                         onclick={() => handleAllocateCredits(item)}
                         disabled={loading}
                         title={`Spend ${needed} credits to complete immediately`}
                       >Buy ({needed})</button>
                     {/if}
                   {/if}
                 {/if}
                 <button
                   class="queue-delete-btn"
                   onclick={() => handleRemoveQueueItem(item.id)}
                   disabled={loading}
                   title="Remove from queue"
                   aria-label="Remove from build queue"
                 >×</button>
                </div>
             {/each}
             {#if starBuildQueue.length > 1}
               <div class="queue-end-zone queue-drag-target" data-drag-id="end" class:drag-over={dragOverItemId === 'end'}></div>
             {/if}
           </div>
        {:else}
          <p class="queue-empty">No items queued.</p>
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

  .fleet-header.ship-drag-over {
    outline: 2px solid #1f6feb;
    outline-offset: -2px;
    border-radius: 3px;
  }

  .fleet-header.fleet-drag-over {
    outline: 2px solid #3fb950;
    outline-offset: -2px;
    border-radius: 3px;
    background: #0d2e1a;
  }

  .fleet-header.fleet-dragging {
    opacity: 0.4;
  }

  .fleet-drag-handle {
    color: #6e7681;
    font-size: 0.8rem;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
    user-select: none;
    touch-action: none;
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

  .fleet-header-transit {
    background: #0d1f38;
    border-left: 2px solid #58a6ff;
  }

  .fleet-name-transit {
    color: #79c0ff;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ship-error {
    color: #f85149;
    font-size: 0.75rem;
    margin: 0 0 0.5rem;
  }

  .blockade-warning {
    margin-bottom: 0.4rem;
    padding: 0.3rem 0.5rem;
    background: rgba(248, 81, 73, 0.1);
    border: 1px solid #f85149;
    border-radius: 3px;
    font-size: 0.72rem;
    color: #f85149;
  }

  .blockade-controls {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.4rem;
  }

  .blockade-btn {
    background: #1a1a2e;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    white-space: nowrap;
  }

  .blockade-btn:hover:not(:disabled) {
    background: #2a1a1a;
    border-color: #f85149;
    color: #f85149;
  }

  .blockade-btn.active {
    background: rgba(248, 81, 73, 0.15);
    border-color: #f85149;
    color: #f85149;
  }

  .blockade-btn.active:hover:not(:disabled) {
    background: rgba(248, 81, 73, 0.25);
  }

  .blockade-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .blockade-active-label {
    font-size: 0.68rem;
    color: #f85149;
    animation: blockade-pulse 2s ease-in-out infinite;
  }

  @keyframes blockade-pulse {
    0%, 100% { opacity: 0.7; }
    50% { opacity: 1; }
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

  .transit-dest {
    font-size: 0.72rem;
    color: #6e7681;
    white-space: nowrap;
  }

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

  .redirect-btn:hover:not(:disabled) {
    background: #21262d;
    color: #58a6ff;
    border-color: #58a6ff;
  }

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

  .production-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.4rem;
  }

  .production-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .credits-display {
    font-size: 0.72rem;
    color: #d29922;
    white-space: nowrap;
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

  .repeat-btn {
    background: #1a1a3a;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.4rem;
  }

  .repeat-btn:hover:not(:disabled) {
    background: #1e1e46;
    border-color: #58a6ff;
    color: #79c0ff;
  }

  .repeat-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .build-gen-btn {
    background: #1a2a1a;
    border: 1px solid #d29922;
    border-radius: 3px;
    color: #d29922;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.4rem;
  }

  .build-gen-btn:hover:not(:disabled) {
    background: #1e3620;
  }

  .build-gen-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .queue-item.generator {
    background: rgba(210, 153, 34, 0.05);
    cursor: grab;
  }

  .queue-item.repeat {
    background: rgba(88, 166, 255, 0.05);
    cursor: grab;
  }

  .queue-gen-info {
    font-size: 0.68rem;
    color: #d29922;
    white-space: nowrap;
  }

  .buy-btn {
    background: transparent;
    border: 1px solid #d29922;
    border-radius: 3px;
    color: #d29922;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.65rem;
    padding: 0.1rem 0.3rem;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .buy-btn:hover:not(:disabled) {
    background: rgba(210, 153, 34, 0.1);
  }

  .buy-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .buying-label {
    color: #d29922;
    font-size: 0.65rem;
    font-style: italic;
    white-space: nowrap;
    flex-shrink: 0;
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

  .ships-section {
    position: relative;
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
    min-width: 0;
  }

  .queue-item.drag-over {
    border-top: 2px solid #1f6feb;
  }

  .queue-item.dragging {
    opacity: 0.4;
  }

  .queue-end-zone {
    height: 8px;
    min-height: 8px;
    padding: 0;
    cursor: default;
  }

  .queue-end-zone.drag-over {
    border-top: 2px solid #1f6feb;
  }

  .queue-drag-handle {
    color: #6e7681;
    font-size: 0.8rem;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
    user-select: none;
    touch-action: none;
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

  .fleet-group-orbiting {
    opacity: 0.85;
  }

  .fleet-header-orbiting {
    background: #2a1a1a;
    border-left-color: #da3633;
  }

  .orbiting-planet {
    font-family: monospace;
    font-size: 0.85rem;
    white-space: nowrap;
    font-weight: 600;
    color: #f0883e;
  }

  .orbiting-note {
    font-size: 0.68rem;
    font-style: italic;
    color: #da3633;
    white-space: nowrap;
  }
</style>
