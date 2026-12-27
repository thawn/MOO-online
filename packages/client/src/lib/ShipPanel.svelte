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
    groupShipsByFleet,
    canAllShipsMove,
    isPlayerBlockadedAtStar,
    computeShipAttack,
    computePpBreakdown,
    SHIP_UPKEEP_CONFIG,
  } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, queueShipUpdate } from '../stores/gameStore.js';
  import { buildTargetOptions, defaultTargetSelection, isDefendOnlyOwner } from './diplomacy.js';
  import { requestConfirmation, requestTargetSelection } from './confirmAction.js';
  import {
    isTreatyConflictError,
    normalizeBattleTargetConflict,
    runGameAction,
  } from './actions.js';
  import { computeCreditsNeededForQueueItem, computeStarBuildQueueETA } from './economy.js';
  import { Shield, Swords, TriangleExclamationPoint } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import FleetSection from './FleetSection.svelte';
  import TransitSection from './TransitSection.svelte';
  import { startShipMove } from '../stores/shipMoveState.js';
  import ProductionSection from './ProductionSection.svelte';
  import { canCancelTransit as canCancelTransitUtil } from './shipPanelUtils.js';
  import { computeLoadTroopsDonorIds } from './lookups.js';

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
    opponents = [],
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
    opponents?: PlayerPublic[];
  } = $props();

  const canRedirect = $derived(!!player && player.can_redirect_ships === 1);
  const canIntercept = $derived(!!player && player.can_intercept === 1);

  let error = $state('');
  let loading = $state(false);
  let scrapMenu = $state<{ ships: Ship[]; isFleet: boolean; x: number; y: number } | null>(null);

  function onScrapMenu(event: MouseEvent, selectedShips: Ship[], isFleet: boolean) {
    if (
      loading ||
      selectedShips.length === 0 ||
      selectedShips.some((s) => s.owner_id !== currentPlayer)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    scrapMenu = { ships: selectedShips, isFleet, x: event.clientX, y: event.clientY };
  }

  async function handleScrap() {
    const selection = scrapMenu;
    scrapMenu = null;
    if (!selection || loading) return;
    const label = selection.isFleet
      ? `this fleet and its ${selection.ships.length} ships`
      : `the ship "${selection.ships[0].name}"`;
    if (!(await requestConfirmation(`Scrap ${label}?`)) || loading) return;
    await runGameAction({
      call: async () => {
        try {
          for (const ship of selection.ships) {
            await api.scrapShip({ currentPlayer, ship_id: ship.id });
            if (movingShipId === ship.id) onmovecancel?.();
          }
        } finally {
          await gameStore.load(currentPlayer);
        }
      },
      currentPlayer: () => currentPlayer,
      reload: false,
      status: actionStatus,
    });
  }
  const actionStatus = {
    get loading() {
      return loading;
    },
    set loading(v: boolean) {
      loading = v;
    },
    get error() {
      return error;
    },
    set error(v: string) {
      error = v;
    },
  };

  async function runAction<T>(
    call: () => Promise<T>,
    onSuccess?: (result: T) => void | Promise<void>
  ): Promise<T | undefined> {
    return runGameAction({
      call,
      currentPlayer: () => currentPlayer,
      reloadGame: gameStore.load,
      status: actionStatus,
      onSuccess,
    });
  }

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
    isDefendOnlyOwner(
      stars.find((s) => s.id === starId),
      currentPlayer
    )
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
          computeShipAttack(designsById.get(s.design_id)?.components ?? [], shipComponents) > 0
      )
  );

  const shipsAtStarByFleet = $derived(groupShipsByFleet(shipsAtStarLevel, fleets));

  const planetsByIdMap = $derived(new Map(starPlanets.map((p) => [p.id, p])));

  const hasProductionSection = $derived(ownedStarPlanets.length > 0);

  const hasPDAtStar = $derived(
    starPlanets.some((p) => p.owner_id === currentPlayer && (p.defense ?? 0) > 0)
  );

  // ── Attack button logic ─────────────────────────────────────────────
  /** Opponent players present in this star system (planets or ships). */
  const opponentOwnersAtStar = $derived.by(() => {
    const owners = new Set<number>();
    for (const p of starPlanets) {
      if (p.owner_id != null && p.owner_id !== currentPlayer) owners.add(p.owner_id);
    }
    for (const s of detectedShips) {
      if (s.owner_id === currentPlayer || s.is_retreating) continue;
      const inSystem =
        (s.location_type === 'star' && s.location_id === starId) ||
        (s.location_type === 'planet' && starPlanetIds.has(s.location_id));
      if (inSystem) owners.add(s.owner_id);
    }
    return [...owners].sort((a, b) => a - b);
  });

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
    return runAction(async () => {
      await api.toggleBlockade({
        currentPlayer,
        star_id: starId,
        active: !isBlockadingThisStar,
      });
    });
  }

  async function handleToggleDefendOnly() {
    return runAction(async () => {
      await api.toggleDefendOnly({
        currentPlayer,
        star_id: starId,
        active: !isDefendOnlyThisStar,
      });
    });
  }

  async function handleCancelDispatched(ship: Ship) {
    return runAction(async () => {
      await api.cancelDispatchedShip({ currentPlayer, ship_id: ship.id });
    });
  }

  async function handleMergeAllAtStar() {
    return runAction(async () => {
      const ftlShipIds = shipsAtStarLevel.filter((s) => canMoveShip(s)).map((s) => s.id);
      await api.combineShips({ currentPlayer, ship_ids: ftlShipIds });
    });
  }

  async function handleMoveAllAtStar() {
    const ftlShipIds = shipsAtStarLevel.filter((s) => canMoveShip(s)).map((s) => s.id);
    if (ftlShipIds.length < 2) return;
    return runAction(
      async () => {
        await api.combineShips({ currentPlayer, ship_ids: ftlShipIds });
      },
      () => {
        const firstShip = shipsAtStarLevel.filter((s) => canMoveShip(s))[0];
        if (firstShip) startShipMove(firstShip.id);
      }
    );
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
    return runAction(async () => {
      await api.cancelSends({ currentPlayer, type: 'transit', fleet_id: fleetId });
    });
  }

  async function handleCancelTransitShip(ship: Ship) {
    return runAction(async () => {
      if (ship.dispatched_this_turn === 1) {
        await api.cancelDispatchedShip({ currentPlayer, ship_id: ship.id });
      } else {
        await api.cancelShipTransit({ currentPlayer, ship_id: ship.id });
      }
    });
  }

  async function handleCancelOrbitFleet(shipIds: number[]) {
    return runAction(async () => {
      await api.cancelSends({ currentPlayer, type: 'orbit', ship_ids: shipIds });
    });
  }

  async function handleCancelOrbitShip(ship: Ship) {
    return runAction(async () => {
      await api.cancelOrbit({ currentPlayer, ship_id: ship.id });
    });
  }

  // ── Fleet operations ──────────────────────────────────────────────────────

  async function handleLeaveFleet(ship: Ship) {
    return runAction(async () => {
      await api.removeFromFleet({ currentPlayer, ship_id: ship.id });
    });
  }

  async function handleFleetRename(fleetId: number, name: string) {
    return runAction(async () => {
      await api.fleetRename({ currentPlayer, fleet_id: fleetId, name });
    });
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
    return computeCreditsNeededForQueueItem(
      item,
      item.design ?? designsById.get(item.design_id),
      hullSizes,
      shipComponents
    );
  }

  async function handleBuildShip(quantity: number): Promise<boolean> {
    if (selectedDesignId === null || !Number.isSafeInteger(quantity) || quantity < 1) return false;
    const request: import('@mooo/shared').BuildShipRequest = {
      currentPlayer,
      star_id: starId,
      design_id: selectedDesignId,
    };
    loading = true;
    error = '';
    let queued = 0;
    try {
      for (let i = 0; i < quantity; i++) {
        if (!(await submitWithTargetSelection(request, () => api.buildShip(request)))) break;
        queued++;
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      try {
        if (queued > 0) {
          await gameStore.load(currentPlayer);
          onbuildcomplete?.();
        }
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      } finally {
        loading = false;
      }
    }
    return queued > 0;
  }

  async function submitWithTargetSelection(
    request: { target_owner_ids?: number[]; treaty_authorization?: TreatyAuthorization },
    submit: () => Promise<unknown>
  ): Promise<boolean> {
    while (true) {
      try {
        await submit();
        return true;
      } catch (e) {
        if (!isTreatyConflictError(e)) throw e;
        const conflict = normalizeBattleTargetConflict(e.body.treaty_conflict);
        if (!conflict) throw e;
        const targets = buildTargetOptions(diplomaticStates, opponents, conflict.present_owner_ids);
        const selected = await requestTargetSelection({
          title: 'Select deployment attack targets',
          message:
            'Choose which players this ship should attack when it deploys; unselected players will be left alone.',
          targets,
          defaultSelectedIds: defaultTargetSelection(targets),
          emptySelectionLabel: 'Deploy Without Attacking',
          confirmLabel: 'Confirm Deployment Targets',
        });
        if (selected === null) return false;
        request.target_owner_ids = selected;
        delete request.treaty_authorization;
      }
    }
  }

  async function handleRemoveQueueItem(itemId: number) {
    return runAction(
      async () => {
        await api.removeBuildQueueItem({ currentPlayer, queue_item_id: itemId });
      },
      () => {
        onbuildcomplete?.();
      }
    );
  }

  async function handleRepeatQueueItem() {
    const request: import('@mooo/shared').RepeatQueueItemRequest = {
      currentPlayer,
      star_id: starId,
    };
    loading = true;
    error = '';
    try {
      if (!(await submitWithTargetSelection(request, () => api.repeatQueueItem(request)))) return;
      await gameStore.load(currentPlayer);
      onbuildcomplete?.();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleBuildTradeGoods() {
    return runAction(
      async () => {
        await api.buildTradeGoods({
          currentPlayer,
          star_id: starId,
        });
      },
      () => {
        onbuildcomplete?.();
      }
    );
  }

  async function handleAllocateCredits(item: ShipBuildQueueItem) {
    return runAction(
      async () => {
        await api.allocateCredits({
          currentPlayer,
          queue_item_id: item.id,
        });
      },
      () => {
        onbuildcomplete?.();
      }
    );
  }

  async function handleAllocateAllCredits(items: ShipBuildQueueItem[]) {
    const playerId = currentPlayer;
    return runGameAction({
      call: async () => {
        try {
          for (const item of items) {
            await api.allocateCredits({ currentPlayer: playerId, queue_item_id: item.id });
          }
        } finally {
          await gameStore.load(playerId);
          onbuildcomplete?.();
        }
      },
      currentPlayer: () => playerId,
      reload: false,
      status: actionStatus,
    });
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

  const starBuildQueueETA = $derived(
    computeStarBuildQueueETA(starBuildQueue, shipPp, designsById, hullSizes, shipComponents)
  );

  /** IDs of loaded regular in-system troop transports at this star that can load troops onto a ship. */
  function loadTroopsDonorIdsFor(targetShip: Ship): number[] {
    if (targetShip.owner_id !== currentPlayer) return [];
    return computeLoadTroopsDonorIds(targetShip, shipsAtStar, designsById, shipComponents);
  }

  function canLoadTroops(ship: Ship): boolean {
    return loadTroopsDonorIdsFor(ship).length > 0;
  }

  async function handleLoadTroops(ship: Ship) {
    const donorIds = loadTroopsDonorIdsFor(ship);
    if (donorIds.length === 0) return;
    await runAction(() =>
      api.transferTroops({
        currentPlayer,
        target_ship_id: ship.id,
        donor_ship_ids: donorIds,
      })
    );
  }

  async function handleLoadAllTroops() {
    await runAction(() => api.transferAllTroops({ currentPlayer, star_id: starId }));
  }

  /** Select targets for ships and PD, break selected pacts, and deactivate defend-only. */
  async function handleAttackOpponents() {
    if (opponentOwnersAtStar.length === 0) return;
    const targets = buildTargetOptions(diplomaticStates, opponents, opponentOwnersAtStar);
    const selected = await requestTargetSelection({
      title: 'Select attack targets',
      message:
        'Choose which players at this star system your ships and planetary defense should attack. Unselected players will be left alone.',
      targets,
      defaultSelectedIds: defaultTargetSelection(targets),
      emptySelectionLabel: 'Attack No One',
      confirmLabel: 'Confirm Attack Targets',
    });
    if (selected === null) return;
    await runAction(
      async () => {
        await api.setAttackTargets({
          currentPlayer,
          star_id: starId,
          opponent_ids: selected,
        });
      },
      async () => {
        if (isDefendOnlyThisStar) {
          await handleToggleDefendOnly();
        }
      }
    );
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (event.key === 'Escape') scrapMenu = null;
  }}
/>

{#if scrapMenu}
  <div
    class="scrap-menu-backdrop"
    role="presentation"
    onclick={() => (scrapMenu = null)}
    oncontextmenu={(event) => {
      event.preventDefault();
      scrapMenu = null;
    }}
  >
    <div
      class="scrap-menu"
      role="menu"
      aria-label="Ship actions"
      style:left="min({scrapMenu.x}px, calc(100vw - 150px))"
      style:top="min({scrapMenu.y}px, calc(100vh - 45px))"
    >
      <button role="menuitem" onclick={handleScrap}>
        Scrap {scrapMenu.isFleet ? 'Fleet' : 'Ship'}
      </button>
    </div>
  </div>
{/if}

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
            ? 'Deactivate defend only — ships and planetary defense will engage in combat'
            : 'Activate defend only — ships and planetary defense will defend but not initiate combat'}
        >
          {#if isDefendOnlyThisStar}
            <Icon icon={Shield} size="1em" /> End Defend Only
          {:else}
            <Icon icon={Swords} size="1em" /> Activate Defend Only
          {/if}
        </button>
      </div>
    {/if}
    {#if opponentOwnersAtStar.length > 0 && (hasArmedShipsAtStar || hasPDAtStar)}
      <div class="attack-nag-controls">
        <button
          class="attack-nag-btn"
          onclick={handleAttackOpponents}
          disabled={loading}
          title="Select opponents for ships and planetary defense to attack in this system"
        >
          <Icon icon={TriangleExclamationPoint} size="1em" /> Attack {opponentOwnersAtStar.length >
          1
            ? 'Opponents'
            : 'Opponent'}
        </button>
      </div>
    {/if}
    {#if error}
      <p class="ship-error">{error}</p>
    {/if}
    {#if isBlockadedByOpponent}
      <div class="blockade-warning">
        <Icon icon={TriangleExclamationPoint} size="1em" /> This system is under enemy blockade — FTL
        departure blocked
      </div>
    {/if}

    {#if shipsAtStar.length > 0}
      <FleetSection
        {shipsAtStarByFleet}
        {designsById}
        {shipComponents}
        {canLoadTroops}
        {handleLoadTroops}
        canLoadAllTroops={shipsAtStarLevel.some(canLoadTroops)}
        {handleLoadAllTroops}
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
        {onmovecancel}
        ondeploycancel={handleDeploymentCancel}
        {handleCancelDispatched}
        {handleLeaveFleet}
        startFleetDrag={handleFleetPointerDown}
        startShipDrag={handleShipPointerDown}
        dragState={{ fleetDragOverId, fleetDraggedId, shipDragOverId, shipDraggedId }}
        onDragPointerUp={handleDragPointerUp}
        {handleFleetRename}
        {onScrapMenu}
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
        {onInterceptStart}
        {onScrapMenu}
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
          {handleAllocateAllCredits}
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

<style>
  .scrap-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2000;
  }

  .scrap-menu {
    position: fixed;
    padding: 0.3rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .scrap-menu button {
    padding: 0.5rem;
    border: 1px solid #30363d;
    border-radius: 4px;
    background: #21262d;
    color: #c9d1d9;
    cursor: pointer;
    font: inherit;
  }

  .scrap-menu button:hover {
    background: #30363d;
  }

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

  .defend-only-btn,
  .attack-nag-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .blockade-warning {
    display: flex;
    align-items: center;
    gap: 0.3rem;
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
