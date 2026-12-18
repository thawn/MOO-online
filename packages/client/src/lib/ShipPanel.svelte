<script lang="ts">
  import type {
    Ship,
    ShipDesign,
    Star,
    PlanetWithStats,
    ShipBuildQueueItem,
    Player,
    ShipHullSize,
    ShipComponent,
    Fleet,
    SliderKey,
    DiplomaticState,
    PlayerPublic,
    TreatyAuthorization,
  } from '@mooo/shared';
  import {
    designHasFTL,
    computeShipCost,
    groupShipsByFleet,
    canAllShipsMove,
    isPlayerBlockadedAtStar,
    computeShipAttack,
    treatyAllowsCombat,
    computePpBreakdown,
    SHIP_UPKEEP_CONFIG,
  } from '@mooo/shared';
  import { api, ApiError } from '../api/client.js';
  import { gameStore, currentPlayerId, queueShipUpdate } from '../stores/gameStore.js';
  import FleetSection from './FleetSection.svelte';
  import TransitSection from './TransitSection.svelte';
  import ProductionSection from './ProductionSection.svelte';
  import ConfirmModal from './ConfirmModal.svelte';
  import { canCancelTransit as canCancelTransitUtil } from './shipPanelUtils.js';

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
    deploymentSourceStarId = null,
    onDeploymentStart,
    onDeploymentCancel,
    changeAllForStarId = null,
    isChangeAllMode = false,
    onChangeAllStart,
    onChangeAllCancel,
    starsDeployingHere = 0,
    detectedShips = [],
    diplomaticStates = [],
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
    deploymentSourceStarId?: number | null;
    onDeploymentStart?: (starId: number) => void;
    onDeploymentCancel?: () => void;
    changeAllForStarId?: number | null;
    isChangeAllMode?: boolean;
    onChangeAllStart?: (starId: number) => void;
    onChangeAllCancel?: () => void;
    starsDeployingHere?: number;
    detectedShips?: Ship[];
    diplomaticStates?: DiplomaticState[];
  } = $props();

  const canRedirect = $derived(!!player && player.can_redirect_ships === 1);
  const canIntercept = $derived(!!player && player.can_intercept === 1);

  let error = $state('');
  let loading = $state(false);
  let confirmPending = $state<{ message: string; resolve: (confirmed: boolean) => void } | null>(
    null
  );

  // Design selection
  let selectedDesignId = $state<number | null>(null);

  $effect(() => {
    // Only set default when designs array is available and no design is selected
    // Do NOT reset user's selection when designs array changes
    if (designs.length > 0 && selectedDesignId === null) {
      selectedDesignId = designs[0].id;
    }
  });

  // ── Derived data ──────────────────────────────────────────────────────────

  const designsById = $derived(
    (() => {
      const map = new Map(designs.map((d) => [d.id, d]));
      for (const s of ships) {
        if (s.design && !map.has(s.design_id)) {
          map.set(s.design_id, s.design);
        }
      }
      return map;
    })()
  );
  const starsById = $derived(new Map(stars.map((s) => [s.id, s])));

  const deploymentTargetStarId = $derived(
    stars.find((s) => s.id === starId)?.deployment_target_star_id ?? null
  );

  const starPlanetIds = $derived(new Set(starPlanets.map((p) => p.id)));

  const shipsAtStarLevel = $derived(
    ships.filter((s) => s.location_type === 'star' && s.location_id === starId)
  );

  const shipsOrbitingPlanets = $derived(
    ships.filter((s) => s.location_type === 'planet' && starPlanetIds.has(s.location_id))
  );

  const shipsAtStar = $derived(shipsAtStarLevel.concat(shipsOrbitingPlanets));

  const shipsInTransit = $derived(
    ships.filter((s) => s.location_type === 'transit' && s.location_id === starId)
  );

  const isBlockadingThisStar = $derived(
    shipComponents.length > 0 &&
      shipsAtStar.some(
        (s) =>
          s.owner_id === currentPlayer &&
          s.location_type === 'star' &&
          s.is_blockading &&
          computeShipAttack(designsById.get(s.design_id)?.components ?? [], shipComponents) > 0
      )
  );

  const isDefendOnlyThisStar = $derived(
    (() => {
      const doOwners = stars.find((s) => s.id === starId)?.defend_only_owners ?? '';
      return doOwners.split(',').filter(Boolean).map(Number).includes(currentPlayer);
    })()
  );

  const isBlockadedByOpponent = $derived(
    shipComponents.length > 0 &&
      isPlayerBlockadedAtStar(
        shipsAtStar.map((s) => ({ ...s, design: designsById.get(s.design_id) })),
        starId,
        currentPlayer,
        shipComponents
      )
  );

  const hasArmedShipsAtStar = $derived(
    shipComponents.length > 0 &&
      shipsAtStar.some(
        (s) =>
          s.owner_id === currentPlayer &&
          s.location_type === 'star' &&
          computeShipAttack(designsById.get(s.design_id)?.components ?? [], shipComponents) > 0
      )
  );

  const atOpponentStar = $derived(
    starPlanets.some((p) => p.owner_id !== null && p.owner_id !== currentPlayer)
  );

  const shipsAtStarByFleet = $derived(groupShipsByFleet(shipsAtStarLevel, fleets));

  const planetsByIdMap = $derived(new Map(starPlanets.map((p) => [p.id, p])));

  const hasProductionSection = $derived(ownedStarPlanets.length > 0);

  const hasPDAtStar = $derived(
    starPlanets.some((p) => p.owner_id === currentPlayer && (p.defense ?? 0) > 0)
  );

  // ── Attack button logic ─────────────────────────────────────────────
  /** Opponent ships in this star system that have a NAG+ treaty preventing combat. */
  const nagAtStar = $derived(
    (() => {
      const result = new Map<number, DiplomaticState>();
      for (const ds of diplomaticStates) {
        if (!ds.treaty || treatyAllowsCombat(ds.treaty)) continue;
        const hasShipAtStar = detectedShips.some(
          (s) => s.owner_id === ds.opponentId && s.location_id === starId && !s.is_retreating
        );
        if (hasShipAtStar) {
          result.set(ds.opponentId, ds);
        }
      }
      return result;
    })()
  );

  // ── Ship capability helpers ────────────────────────────────────────────────────────

  function canMoveShip(ship: Ship): boolean {
    const design = designsById.get(ship.design_id);
    if (!design || !designHasFTL(design)) return false;
    if (
      reachableStarIds &&
      ship.location_type === 'star' &&
      !reachableStarIds.has(ship.location_id)
    )
      return false;
    return true;
  }

  function isShipStranded(ship: Ship): boolean {
    if (!reachableStarIds || ship.location_type !== 'star') return false;
    return !reachableStarIds.has(ship.location_id);
  }

  function canFleetMove(ships: Ship[]): boolean {
    return canAllShipsMove(ships, canMoveShip);
  }

  // ── Blockade & merge all ─────────────────────────────────────────────────────────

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

  async function handleToggleDefendOnly() {
    loading = true;
    error = '';
    try {
      await api.toggleDefendOnly({
        currentPlayer,
        star_id: starId,
        active: !isDefendOnlyThisStar,
      });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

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

  async function handleMergeAllAtStar() {
    loading = true;
    error = '';
    try {
      const ftlShipIds = shipsAtStarLevel.filter((s) => canMoveShip(s)).map((s) => s.id);
      await api.combineShips({ currentPlayer, ship_ids: ftlShipIds });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleMoveAllAtStar() {
    const ftlShipIds = shipsAtStarLevel.filter((s) => canMoveShip(s)).map((s) => s.id);
    if (ftlShipIds.length < 2) return;
    loading = true;
    error = '';
    try {
      await api.combineShips({ currentPlayer, ship_ids: ftlShipIds });
      await gameStore.load(currentPlayer);
      const firstShip = shipsAtStarLevel.filter((s) => canMoveShip(s))[0];
      if (firstShip) onmovestart?.(firstShip);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  const canMergeAllAtStar = $derived(
    (() => {
      const ftlShips = shipsAtStarLevel.filter((s) => canMoveShip(s));
      if (ftlShips.length < 2) return false;
      const grouped = groupShipsByFleet(ftlShips, fleets);
      return (
        grouped.fleets.length > 1 ||
        (grouped.fleets.length >= 1 && grouped.soloShips.length > 0) ||
        grouped.soloShips.length >= 2
      );
    })()
  );

  const canMoveAllAtStar = $derived(shipsAtStarLevel.filter((s) => canMoveShip(s)).length >= 2);

  const isOwnStar = $derived(ownedStarPlanets.length > 0);

  // ── Transit cancellation ──────────────────────────────────────────────────

  async function handleCancelTransitFleet(fleetId: number) {
    loading = true;
    error = '';
    try {
      await api.cancelSends({ currentPlayer, type: 'transit', fleet_id: fleetId });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleCancelTransitShip(ship: Ship) {
    loading = true;
    error = '';
    try {
      if (ship.dispatched_this_turn === 1) {
        await api.cancelDispatchedShip({ currentPlayer, ship_id: ship.id });
      } else {
        await api.cancelShipTransit({ currentPlayer, ship_id: ship.id });
      }
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleCancelOrbitFleet(shipIds: number[]) {
    loading = true;
    error = '';
    try {
      await api.cancelSends({ currentPlayer, type: 'orbit', ship_ids: shipIds });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleCancelOrbitShip(ship: Ship) {
    loading = true;
    error = '';
    try {
      await api.cancelOrbit({ currentPlayer, ship_id: ship.id });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  // ── Fleet operations ──────────────────────────────────────────────────────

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

  async function handleFleetRename(fleetId: number, name: string) {
    loading = true;
    error = '';
    try {
      await api.fleetRename({ currentPlayer, fleet_id: fleetId, name });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  // ── Drag system ──────────────────────────────────────────────────────────────────

  let draggedItemId = $state<number | null>(null);
  let dragOverItemId = $state<number | 'end' | null>(null);
  let shipDraggedId = $state<number | null>(null);
  let shipDragOverId = $state<number | null>(null);
  let fleetDraggedId = $state<number | null>(null);
  let fleetDragOverId = $state<number | null>(null);

  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragActive = false;
  const DRAG_THRESHOLD = 4;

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

  function resetDrag() {
    window.removeEventListener('pointermove', handleDragPointerMove);
    window.removeEventListener('pointerup', handleWindowPointerUp);
    draggedItemId = null;
    dragOverItemId = null;
    shipDraggedId = null;
    shipDragOverId = null;
    fleetDraggedId = null;
    fleetDragOverId = null;
    isDragging = false;
    dragActive = false;
  }

  function handleWindowPointerUp() {
    if (dragActive) {
      handleDragPointerUp();
    }
    resetDrag();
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

  // ── Drag execution ────────────────────────────────────────────────────────

  async function executeQueueReorder() {
    if (draggedItemId === null || dragOverItemId === null) {
      resetDrag();
      return;
    }
    const queueItems = (shipBuildQueues as Record<string, any>)[`${starId}`] ?? [];
    const reordered = queueItems.map((item: any) => item.id);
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
  }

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

  // ── Production ────────────────────────────────────────────────────────────

  const starBuildQueue = $derived(shipBuildQueues[String(starId)] ?? []);
  const playerCredits = $derived(player?.credits ?? 0);

  const hasTradeGoods = $derived(starBuildQueue.some((item) => item.is_trade_goods));

  const canRepeat = $derived(
    starBuildQueue.some((item) => !item.is_trade_goods && !item.is_repeat)
  );

  function creditsNeededForItem(item: ShipBuildQueueItem): number {
    const totalPp =
      item.total_cost ??
      (item.design
        ? computeShipCost(item.design.hull_size, item.design.components, hullSizes, shipComponents)
        : 0);
    const creditsAlready = item.credits_allocated ?? 0;
    const ppFromCredits = creditsAlready * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
    const remaining = Math.max(0, totalPp - item.production_points_invested - ppFromCredits);
    return Math.ceil(remaining / SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO);
  }

  async function handleBuildShip() {
    if (selectedDesignId === null) return;
    const request: import('@mooo/shared').BuildShipRequest = {
      currentPlayer,
      star_id: starId,
      design_id: selectedDesignId,
    };
    loading = true;
    error = '';
    try {
      if (!(await submitWithTreatyConfirmation(request, () => api.buildShip(request)))) return;
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function submitWithTreatyConfirmation(
    request: { treaty_authorization?: TreatyAuthorization },
    submit: () => Promise<unknown>
  ): Promise<boolean> {
    while (true) {
      try {
        await submit();
        return true;
      } catch (e) {
        if (
          !(e instanceof ApiError) ||
          e.status !== 409 ||
          !e.body ||
          typeof e.body !== 'object' ||
          !('treaty_conflict' in e.body) ||
          !('message' in e.body) ||
          typeof e.body.message !== 'string'
        )
          throw e;
        const conflict = e.body.treaty_conflict as TreatyAuthorization;
        const confirmed = await new Promise<boolean>((resolve) => {
          confirmPending = { message: (e.body as { message: string }).message, resolve };
        });
        if (!confirmed) return false;
        request.treaty_authorization = conflict;
      }
    }
  }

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

  async function handleRepeatQueueItem() {
    const request: import('@mooo/shared').RepeatQueueItemRequest = {
      currentPlayer,
      star_id: starId,
    };
    loading = true;
    error = '';
    try {
      if (!(await submitWithTreatyConfirmation(request, () => api.repeatQueueItem(request))))
        return;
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

  function handleDeploymentStart() {
    onDeploymentStart?.(starId);
  }

  function handleDeploymentCancel() {
    onDeploymentCancel?.();
  }

  function handleChangeAllStart() {
    onChangeAllStart?.(starId);
  }

  function handleChangeAllCancel() {
    onChangeAllCancel?.();
  }

  const starShipOutput = $derived(
    ownedStarPlanets.reduce((sum, planet) => {
      const liveSliders = livePlanetSliders[planet.id];
      const shipResourcesPct = liveSliders?.shipResources ?? planet.shipResources ?? 0;
      return sum + (shipResourcesPct / 100) * (planet.stats?.current_gdp ?? planet.industry ?? 0);
    }, 0)
  );

  const tradeGoodsCount = $derived(starBuildQueue.filter((item) => item.is_trade_goods).length);

  const ppBreakdown = $derived(
    computePpBreakdown(starShipOutput, emergencyFundingPp, tradeGoodsCount)
  );

  const shipPp = $derived(ppBreakdown.shipPp);

  const systemCreditsPerTurn = $derived(
    Math.round(
      (ppBreakdown.emergencyFundingPp + ppBreakdown.tradeGoodsPp) *
        SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO
    )
  );

  const starBuildQueueETA = $derived((): number[] => {
    if (starBuildQueue.length === 0) return [];
    const shipQueue = starBuildQueue.filter((item) => !item.is_trade_goods && !item.is_repeat);
    if (shipQueue.length === 0) return starBuildQueue.map(() => Infinity);
    if (!shipPp || shipPp <= 0)
      return starBuildQueue.map((item) => (item.is_trade_goods ? Infinity : Infinity));

    const shipEtas: number[] = [];
    let turn = 0;
    let pointsLeft = 0;
    for (const item of shipQueue) {
      const design = item.design ?? designsById.get(item.design_id);
      const totalCost =
        item.total_cost ??
        (design
          ? computeShipCost(design.hull_size, design.components, hullSizes, shipComponents)
          : 0);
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
    let blocked = false;
    for (const item of starBuildQueue) {
      if (item.is_trade_goods || item.is_repeat) {
        blocked = true;
        result.push(Infinity);
      } else if (blocked) {
        result.push(Infinity);
      } else {
        result.push(shipEtas[shipIdx] ?? Infinity);
        shipIdx++;
      }
    }
    return result;
  });

  /** Called via callback to break treaty + deactivate defend-only for an opponent. */
  async function handleAttackNagOpponent() {
    const firstOpponent = nagAtStar.keys().next().value;
    if (firstOpponent == null) return;
    const ds = nagAtStar.get(firstOpponent);
    if (!ds) return;
    // Break the treaty
    loading = true;
    error = '';
    try {
      await api.breakTreaty({
        currentPlayer: currentPlayer,
        opponentId: firstOpponent,
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
    // Deactivate defend-only if active
    if (isDefendOnlyThisStar) {
      await handleToggleDefendOnly();
    }
    await gameStore.load(currentPlayer);
  }
</script>

{#if isOwnStar || shipsAtStar.length > 0 || shipsInTransit.length > 0 || hasProductionSection || shipsOrbitingPlanets.length > 0}
  <div class="ship-panel">
    <h3 class="section-title">Ships</h3>
    {#if ships.length > 0}
      <div class="defend-only-controls">
        <button
          class="defend-only-btn"
          class:active={isDefendOnlyThisStar}
          onclick={handleToggleDefendOnly}
          disabled={loading}
          title={isDefendOnlyThisStar
            ? 'Deactivate defend only — ships will engage in combat'
            : 'Activate defend only — ships will defend but not initiate combat'}
        >
          {isDefendOnlyThisStar ? '🛡 End Defend Only' : '⚔ Activate Defend Only'}
        </button>
      </div>
    {/if}
    {#if nagAtStar.size > 0 && (hasArmedShipsAtStar || hasPDAtStar)}
      <div class="attack-nag-controls">
        <button
          class="attack-nag-btn"
          onclick={handleAttackNagOpponent}
          disabled={loading}
          title="Break treaty and attack opponent ships in this system"
        >
          ⚠ Attack {nagAtStar.size > 1 ? 'Opponents' : 'Opponent'}
        </button>
      </div>
    {/if}
    {#if error}
      <p class="ship-error">{error}</p>
    {/if}
    {#if isBlockadedByOpponent}
      <div class="blockade-warning">
        ⚠ This system is under enemy blockade — FTL departure blocked
      </div>
    {/if}

    {#if shipsAtStar.length > 0}
      <FleetSection
        {shipsAtStarByFleet}
        {designsById}
        {canMergeAllAtStar}
        {canMoveAllAtStar}
        {isBlockadingThisStar}
        {isOwnStar}
        {hasArmedShipsAtStar}
        {movingShipId}
        {deploymentSourceStarId}
        {selectedShipId}
        {loading}
        canMove={canMoveShip}
        {isShipStranded}
        {canFleetMove}
        {handleToggleBlockade}
        {handleMergeAllAtStar}
        {handleMoveAllAtStar}
        {onmovestart}
        {onmovecancel}
        ondeploycancel={handleDeploymentCancel}
        {handleCancelDispatched}
        {handleLeaveFleet}
        startFleetDrag={handleFleetPointerDown}
        startShipDrag={handleShipPointerDown}
        dragState={{ fleetDragOverId, fleetDraggedId, shipDragOverId, shipDraggedId }}
        onDragPointerUp={handleDragPointerUp}
        {handleFleetRename}
      />
    {/if}

    {#if shipsInTransit.length > 0 || shipsOrbitingPlanets.length > 0}
      <TransitSection
        {shipsInTransit}
        {shipsOrbitingPlanets}
        {planetsByIdMap}
        {designsById}
        {starsById}
        {fleets}
        {currentPlayer}
        {shipComponents}
        {canRedirect}
        {canIntercept}
        canMove={canMoveShip}
        canCancelTransit={(s) => canCancelTransitUtil(s, currentPlayer, canRedirect)}
        {loading}
        {movingShipId}
        {deploymentSourceStarId}
        {selectedShipId}
        {handleCancelTransitFleet}
        {handleCancelTransitShip}
        {handleCancelOrbitFleet}
        {handleCancelOrbitShip}
        {onmovestart}
        {onInterceptStart}
      />
    {/if}

    {#if hasProductionSection}
      <div class="production-section">
        <ProductionSection
          {designs}
          {selectedDesignId}
          setSelectedDesignId={(id: number | null) => (selectedDesignId = id)}
          {starBuildQueue}
          {hullSizes}
          {shipComponents}
          {ownedStarPlanets}
          {livePlanetSliders}
          {stars}
          {starId}
          {deploymentTargetStarId}
          {emergencyFundingPp}
          {playerCredits}
          {warnShipWaste}
          {canRepeat}
          {hasTradeGoods}
          {loading}
          {creditsNeededForItem}
          {starShipOutput}
          {systemCreditsPerTurn}
          {starBuildQueueETA}
          {handleBuildShip}
          {handleRepeatQueueItem}
          {handleBuildTradeGoods}
          {handleRemoveQueueItem}
          {handleAllocateCredits}
          startQueueDrag={handleQueuePointerDown}
          dragState={{ draggedItemId, dragOverItemId }}
          {deploymentSourceStarId}
          onDeploymentStart={handleDeploymentStart}
          onDeploymentCancel={handleDeploymentCancel}
          {changeAllForStarId}
          {isChangeAllMode}
          onChangeAllStart={handleChangeAllStart}
          onChangeAllCancel={handleChangeAllCancel}
          {starsDeployingHere}
        />
      </div>
    {/if}
  </div>
{/if}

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

  .ship-error {
    color: #f85149;
    font-size: 0.75rem;
    margin: 0 0 0.5rem;
  }

  .defend-only-controls {
    width: 100%;
    margin-bottom: 0.4rem;
  }

  .defend-only-btn {
    background: #0d2a2a;
    border: 1px solid #39d2c0;
    border-radius: 3px;
    color: #39d2c0;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.4rem;
    white-space: nowrap;
  }

  .defend-only-btn:hover:not(:disabled) {
    background: #0d3d3d;
    border-color: #92f0e7;
    color: #92f0e7;
  }

  .defend-only-btn.active {
    background: rgba(57, 210, 192, 0.15);
    border-color: #39d2c0;
    color: #39d2c0;
  }

  .defend-only-btn.active:hover:not(:disabled) {
    background: rgba(57, 210, 192, 0.25);
  }

  .defend-only-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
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

  .attack-nag-controls {
    margin-top: 0.3rem;
    margin-bottom: 0.4rem;
  }

  .attack-nag-btn {
    background: #2d0d0d;
    border: 1px solid #da3633;
    border-radius: 3px;
    color: #da3633;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    white-space: nowrap;
  }

  .attack-nag-btn:hover:not(:disabled) {
    background: #3d0d0d;
    border-color: #f85149;
    color: #f85149;
  }

  .attack-nag-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .production-section {
    margin-top: 0.75rem;
    padding-top: 0.5rem;
    border-top: 1px solid #21262d;
  }
</style>
