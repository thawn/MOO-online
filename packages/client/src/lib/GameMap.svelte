<script lang="ts">
  import type {
    Star,
    PlanetWithStats,
    Player,
    PlayerPublic,
    Ship,
    ShipSpotted,
    ShipComponent,
  } from '@mooo/shared';
  import { starDistance, estimateEtaTurns, getBlockadingPlayerIds } from '@mooo/shared';
  import { computeEnemyShipEta } from './combat.js';
  import {
    aggregateGroupWarpStatus,
    DEEP_WARP_BUBBLE_BADGE,
    WARP_DISRUPTED_BADGE,
    type GroupWarpStatus,
  } from './warpStatus.js';
  import { onMount } from 'svelte';
  import {
    computeStarLabelPlacements,
    deriveVh,
    centerViewOnPoint,
    GALAXY_SIZE,
    computeStarOwners,
    getOwnerFractions,
    buildPieSegments,
    computeNameCharColors,
    type PieInput,
    type StarOwner,
  } from './mapView.js';
  // Extracted modules
  import {
    groupOwnShipsByStar,
    groupOwnShipsAllByStar,
    groupOwnShipsByStarCategory,
    buildCategoriesSetByStar,
    groupOwnShipsFirstByStar,
    groupDetectedShipsByStar,
    groupDetectedShipsByStarOwnerCat,
    buildDetectedCategoriesSetByStarOwner,
    groupSpottedShipsByStar,
    groupSpottedShipsByStarOwner,
    groupOwnTransitShips,
    groupDetectedTransitShips,
    getCategoryIndex,
    shipStarId as shipStarIdFn,
    type ShipCategory,
  } from './gameMap/shipCategories.js';
  import {
    createPanHandlers,
    saveViewState,
    loadViewState,
    type GestureState,
  } from './gameMap/gestureHandlers.js';
  import {
    createStarInteractionHandlers,
    starColor,
    type StarInteractionCtx,
  } from './gameMap/starInteraction.js';

  let {
    stars = [],
    ownedPlanets = [],
    exploredPlanets = [],
    players = [],
    ownShips = [],
    detectedShips = [],
    spottedShips = [],
    shipComponents = [],
    movingShipId = null,
    onselectstar,
    onselectship,
    onmovetostar,
    onmovecancel,
    onrightclickships,
    onselectenemyship,
    onhoverdeststar,
    ondeploytostar,
    ondeploycancel,
    onstarselect,
    deploymentSourceStarId = null,
    ftlSpeed = 0.01,
    opponents = [],
    speciesFtlSpeeds = {},
    maxShipRange = 0.1,
    selectedStar = null,
    reachableStarIds = null,
    mapCenterRequest = $bindable(null),
  }: {
    stars?: Star[];
    ownedPlanets?: PlanetWithStats[];
    exploredPlanets?: PlanetWithStats[];
    /** All players (current + opponents) so we can map owner_id → colour. */
    players?: Array<Pick<Player | PlayerPublic, 'id' | 'color' | 'name'>>;
    ownShips?: Ship[];
    detectedShips?: Ship[];
    spottedShips?: ShipSpotted[];
    shipComponents?: ShipComponent[];
    /** When non-null, the map enters move-destination-selection mode for the ship with this id. */
    movingShipId?: number | null;
    onselectstar?: (starId: number) => void;
    /** Called when a ship icon is clicked. */
    onselectship?: (shipId: number) => void;
    /** Called when the player picks a destination star during move mode. */
    onmovetostar?: (starId: number) => void;
    /** Called to cancel move mode (ESC key or clicking empty space). */
    onmovecancel?: () => void;
    onrightclickships?: (ships: Ship[], clientX: number, clientY: number) => void;
    /** Called when the player clicks a detected enemy ship diamond. */
    onselectenemyship?: (ship: Ship) => void;
    /** Called when the player hovers/unhovers a destination star in move mode. */
    onhoverdeststar?: (starId: number | null) => void;
    /** Called when the player picks a destination star during deployment mode. Pass null to cancel. */
    ondeploytostar?: (starId: number | null) => void;
    /** Called to cancel deployment mode (ESC key or clicking empty space). */
    ondeploycancel?: () => void;
    onstarselect?: (starId: number) => void;
    opponents?: PlayerPublic[];
    speciesFtlSpeeds?: Record<string, number>;
    ftlSpeed?: number;
    maxShipRange?: number;
    selectedStar?: number | null;
    reachableStarIds?: Set<number> | null;
    deploymentSourceStarId?: number | null;
    mapCenterRequest?: { starId: number } | null;
  } = $props();

  // ── State ────────────────────────────────────────────────────────────────────

  let hoveredDestStarId = $state<number | null>(null);
  let tooltipTarget = $state<{ x: number; y: number; content: string } | null>(null);
  let tooltipTimeout: ReturnType<typeof setTimeout> | null = null;
  let svgWidth = $state(0);
  let svgHeight = $state(0);
  let dragging = $state(false);
  let svgEl: SVGSVGElement; // oxlint-disable-line no-unassigned-vars

  // ── Derived: lookups ─────────────────────────────────────────────────────────

  const movingShipObj = $derived(
    movingShipId != null ? (ownShips.find((s) => s.id === movingShipId) ?? null) : null
  );

  const playerColors = $derived(
    players.reduce(
      (acc, p) => {
        acc[p.id] = p.color;
        return acc;
      },
      {} as Record<number, string>
    )
  );

  const playerNames = $derived(
    players.reduce(
      (acc, p) => {
        acc[p.id] = (p as any).name ?? 'Unknown';
        return acc;
      },
      {} as Record<number, string>
    )
  );

  const planetsByStar = $derived(
    [...ownedPlanets, ...exploredPlanets].reduce(
      (acc, p) => {
        (acc[p.star_id] ??= []).push(p);
        return acc;
      },
      {} as Record<number, PlanetWithStats[]>
    )
  );

  const planetStarByPlanetId = $derived(
    [...ownedPlanets, ...exploredPlanets].reduce(
      (acc, p) => {
        acc[p.id] = p.star_id;
        return acc;
      },
      {} as Record<number, number>
    )
  );

  const starsById = $derived(
    stars.reduce(
      (acc, s) => {
        acc[s.id] = s;
        return acc;
      },
      {} as Record<number, Star>
    )
  );

  // ── Derived: ship grouping (from extracted module) ──────────────────────────

  const ownShipsByStar = $derived(groupOwnShipsByStar(ownShips, planetStarByPlanetId));
  const ownShipsAllByStar = $derived(groupOwnShipsAllByStar(ownShips, planetStarByPlanetId));
  const ownShipsByStarCategory = $derived(
    groupOwnShipsByStarCategory(ownShips, planetStarByPlanetId, shipComponents)
  );
  const ownCategoriesSetByStar = $derived(buildCategoriesSetByStar(ownShipsByStarCategory));
  const ownShipsFirstByStar = $derived(groupOwnShipsFirstByStar(ownShips, planetStarByPlanetId));
  const detectedShipsByStar = $derived(
    groupDetectedShipsByStar(detectedShips, planetStarByPlanetId)
  );
  const detectedShipsByStarOwnerCat = $derived(
    groupDetectedShipsByStarOwnerCat(
      detectedShips,
      planetStarByPlanetId,
      playerColors,
      shipComponents
    )
  );
  const detectedCategoriesSetByStarOwner = $derived(
    buildDetectedCategoriesSetByStarOwner(detectedShipsByStarOwnerCat)
  );
  const spottedShipsByStar = $derived(groupSpottedShipsByStar(spottedShips, planetStarByPlanetId));
  const spottedShipsByStarOwner = $derived(
    groupSpottedShipsByStarOwner(spottedShips, planetStarByPlanetId)
  );
  const ownTransitGroups = $derived(groupOwnTransitShips(ownShips, shipComponents));
  const detectedTransitGroups = $derived(groupDetectedTransitShips(detectedShips, shipComponents));
  const spottedTransit = $derived(spottedShips.filter((s) => s.location_type === 'transit'));

  // ── Derived: mode state ──────────────────────────────────────────────────────

  const moveMode = $derived(movingShipId != null);
  const deploymentMode = $derived(deploymentSourceStarId != null);
  const targetSelectionMode = $derived(moveMode || deploymentMode);

  const originStarId = $derived(
    moveMode
      ? movingShipObj
        ? movingShipObj.location_type === 'transit'
          ? null
          : shipStarIdFn(movingShipObj, planetStarByPlanetId)
        : null
      : deploymentMode
        ? deploymentSourceStarId
        : null
  );

  const originStar = $derived(originStarId !== null ? (starsById[originStarId] ?? null) : null);

  const originPosition = $derived.by(() => {
    if (moveMode && movingShipObj?.location_type === 'transit') {
      return transitPoint(movingShipObj);
    }
    return originStar ? { x: originStar.x, y: originStar.y } : null;
  });

  const moveOwnedStarIds = $derived([...new Set(ownedPlanets.map((p) => p.star_id))]);

  const currentPlayerId = $derived(players[0]?.id ?? -1);
  const enemyBlockadedOwnedStarIds = $derived(
    new Set(
      moveOwnedStarIds.filter((starId) => {
        const blockaders = getBlockadingPlayerIds(detectedShips, starId, [...shipComponents]);
        blockaders.delete(currentPlayerId);
        return blockaders.size > 0;
      })
    )
  );

  const labelPlacements = $derived(computeStarLabelPlacements(stars));

  // ── Transit position helpers ─────────────────────────────────────────────────

  function transitPoint(ship: Ship): { x: number; y: number } | null {
    const originStar = starsById[ship.location_id];
    const destStar = ship.dest_star_id != null ? starsById[ship.dest_star_id] : null;
    if (!destStar) return null;
    const ox = ship.origin_x ?? originStar?.x;
    const oy = ship.origin_y ?? originStar?.y;
    if (ox == null || oy == null) return null;
    const t = ship.transit_progress ?? 0;
    return {
      x: ox + (destStar.x - ox) * t,
      y: oy + (destStar.y - oy) * t,
    };
  }

  function transitPos(ship: Ship): { x: number; y: number } | null {
    const point = transitPoint(ship);
    return point ? { x: point.x * 1000, y: point.y * 1000 } : null;
  }

  function spottedShipPos(ship: ShipSpotted): { x: number; y: number } | null {
    const originStar = starsById[ship.location_id];
    if (!originStar) return null;
    if (ship.transit_dest_x != null && ship.transit_dest_y != null) {
      const t = ship.transit_progress ?? 0;
      return {
        x: (originStar.x + (ship.transit_dest_x - originStar.x) * t) * 1000,
        y: (originStar.y + (ship.transit_dest_y - originStar.y) * t) * 1000,
      };
    }
    return { x: originStar.x * 1000, y: originStar.y * 1000 };
  }

  // ── Star interaction handlers (from extracted module) ────────────────────────

  const interactionCtx = {
    get targetSelectionMode() {
      return targetSelectionMode;
    },
    get deploymentMode() {
      return deploymentMode;
    },
    getOriginStarId: () => originStarId,
    getOriginPosition: () => originPosition,
    getMovingShipId: () => movingShipId,
    getDeploymentSourceStarId: () => deploymentSourceStarId,
    getHoveredDestStarId: () => hoveredDestStarId,
    setHoveredDestStarId: (id: number | null) => {
      hoveredDestStarId = id;
    },
    get starsById() {
      return starsById;
    },
    getFtlSpeed: () => ftlSpeed,
    get onselectstar() {
      return onselectstar;
    },
    get onmovetostar() {
      return onmovetostar;
    },
    get ondeploytostar() {
      return ondeploytostar;
    },
    get onmovecancel() {
      return onmovecancel;
    },
    get ondeploycancel() {
      return ondeploycancel;
    },
    get onstarselect() {
      return onstarselect;
    },
    get onhoverdeststar() {
      return onhoverdeststar;
    },
  };

  const interaction = createStarInteractionHandlers(interactionCtx);

  // ── Pan / zoom (from extracted module) ────────────────────────────────────────

  const savedView = loadViewState();
  let vx = $state(savedView.vx);
  let vy = $state(savedView.vy);
  let vw = $state(savedView.vw);

  $effect(() => {
    saveViewState(vx, vy, vw);
  });

  const vh = $derived(deriveVh(vw, svgWidth, svgHeight));
  const viewBox = $derived(`${vx} ${vy} ${vw} ${vh}`);

  let handledCenterRequest: { starId: number } | null = null;
  $effect(() => {
    const request = mapCenterRequest;
    if (!request || request === handledCenterRequest || svgWidth <= 0 || svgHeight <= 0) return;
    const star = starsById[request.starId];
    if (!star) return;
    handledCenterRequest = request;
    const centered = centerViewOnPoint(
      { vx, vy, vw },
      star.x * GALAXY_SIZE,
      star.y * GALAXY_SIZE,
      svgWidth,
      svgHeight
    );
    vx = centered.vx;
    vy = centered.vy;
    mapCenterRequest = null;
  });

  const gestureState: GestureState = {
    get vx() {
      return vx;
    },
    set vx(v: number) {
      vx = v;
    },
    get vy() {
      return vy;
    },
    set vy(v: number) {
      vy = v;
    },
    get vw() {
      return vw;
    },
    set vw(v: number) {
      vw = v;
    },
    get svgWidth() {
      return svgWidth;
    },
    get svgHeight() {
      return svgHeight;
    },
    get dragging() {
      return dragging;
    },
    set dragging(v: boolean) {
      dragging = v;
    },
    get svgEl() {
      return svgEl;
    },
  };

  const gestures = createPanHandlers(gestureState);

  onMount(() => {
    const ro = new ResizeObserver(([entry]) => {
      svgWidth = entry.contentRect.width;
      svgHeight = entry.contentRect.height;
    });
    ro.observe(svgEl);
    return () => ro.disconnect();
  });

  // ── Tooltip helpers (kept inline — tightly coupled to template) ───────────────

  function showShipTooltip(
    e: MouseEvent,
    names: string[],
    etaTurns: number | null = null,
    warpStatus: GroupWarpStatus | null = null
  ) {
    clearTimeout(tooltipTimeout ?? undefined);
    tooltipTimeout = setTimeout(() => {
      const eta = etaTurns != null ? `${etaTurns} turn${etaTurns !== 1 ? 's' : ''} · ` : '';
      const notes: string[] = [];
      if (warpStatus && warpStatus.disruptedCount > 0) {
        notes.push(
          warpStatus.disruptedCount > 1
            ? `${WARP_DISRUPTED_BADGE.label} ×${warpStatus.disruptedCount}`
            : WARP_DISRUPTED_BADGE.label
        );
      }
      if (warpStatus && warpStatus.bubbleCount > 0) {
        notes.push(
          warpStatus.bubbleCount > 1
            ? `${DEEP_WARP_BUBBLE_BADGE.label} ×${warpStatus.bubbleCount}`
            : DEEP_WARP_BUBBLE_BADGE.label
        );
      }
      const suffix = notes.length > 0 ? ` · ${notes.join(' · ')}` : '';
      tooltipTarget = { x: e.clientX, y: e.clientY, content: `${eta}${names.join(', ')}${suffix}` };
    }, 300);
  }

  function hideShipTooltip() {
    clearTimeout(tooltipTimeout ?? undefined);
    tooltipTimeout = null;
    tooltipTarget = null;
  }
</script>

{#snippet transitRouteLine(group, color: string, opacity: number)}
  {@const firstShip = group.ships[0]}
  {@const routeOriginStar = starsById[firstShip.location_id]}
  {@const routeDestStar = firstShip.dest_star_id != null ? starsById[firstShip.dest_star_id] : null}
  {@const lineOx = firstShip.origin_x ?? routeOriginStar?.x ?? 0}
  {@const lineOy = firstShip.origin_y ?? routeOriginStar?.y ?? 0}
  {#if routeDestStar}
    <line
      x1={lineOx * 1000}
      y1={lineOy * 1000}
      x2={routeDestStar.x * 1000}
      y2={routeDestStar.y * 1000}
      stroke={color}
      stroke-width="0.8"
      stroke-dasharray="4 3"
      {opacity}
    />
  {/if}
{/snippet}

<div class="map-container">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svgEl}
    {viewBox}
    xmlns="http://www.w3.org/2000/svg"
    class="galaxy-map"
    class:grabbing={dragging}
    class:move-mode={targetSelectionMode}
    role="img"
    aria-label={deploymentMode
      ? 'Galaxy map — click a deployment target'
      : moveMode
        ? 'Galaxy map — click a destination star'
        : 'Galaxy map'}
    onpointerdown={gestures.onPointerDown}
    onpointermove={gestures.onPointerMove}
    onpointerup={gestures.onPointerUp}
    onpointercancel={gestures.onPointerUp}
    onkeydown={interaction.handleMapKeydown}
    onwheel={gestures.onWheel}
  >
    {#snippet shipShape(
      x: number,
      y: number,
      category: ShipCategory,
      fill: string,
      opacity: number
    )}
      {@const s = 5}
      {#if category === 'colony'}
        <circle cx={x} cy={y} r={s} {fill} {opacity} />
      {:else if category === 'armed'}
        <polygon
          points={`${x},${y - s * 1.5} ${x + s},${y + s * 0.5} ${x},${y + s * 1.5} ${x - s},${y + s * 0.5}`}
          {fill}
          {opacity}
        />
      {:else}
        <polygon points={`${x},${y - s} ${x + s},${y + s} ${x - s},${y + s}`} {fill} {opacity} />
      {/if}
    {/snippet}

    {#snippet warpStatusRings(x: number, y: number, disrupted: boolean, bubbleActive: boolean)}
      {#if bubbleActive}
        <circle
          cx={x}
          cy={y}
          r="10"
          fill="rgba(88, 166, 255, 0.16)"
          stroke="#58a6ff"
          stroke-width="1.2"
          class="warp-bubble-ring"
          data-testid="map-warp-bubble"
        />
      {/if}
      {#if disrupted}
        <circle
          cx={x}
          cy={y}
          r="8"
          fill="none"
          stroke="#d29922"
          stroke-width="1.5"
          stroke-dasharray="2 2"
          class="warp-disrupted-ring"
          data-testid="map-warp-disrupted"
        />
      {/if}
    {/snippet}

    {#snippet spottedIcon(x: number, y: number, fill: string, opacity: number)}
      <line
        x1={x - 3}
        y1={y - 3}
        x2={x + 3}
        y2={y + 3}
        stroke={fill}
        stroke-width="8.4"
        {opacity}
      />
    {/snippet}

    <!-- Background image -->
    <image
      href="/galaxy_map.jpg"
      x="0"
      y="0"
      width="1000"
      height="1000"
      preserveAspectRatio="xMidYMid slice"
      pointer-events="none"
    />
    <!-- Dark overlay so stars remain legible -->
    <rect width="1000" height="1000" fill="#05050f" opacity="0.55" pointer-events="none" />
    <!-- Extra dim overlay in move/deployment mode so destination stars pop -->
    {#if targetSelectionMode}
      <rect
        width="1000"
        height="1000"
        fill="#000011"
        opacity="0.35"
        onclick={(e) => interaction.handleBackgroundClick(e, dragging)}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            interaction.handleBackgroundClick(e as any, dragging);
          }
        }}
        role="button"
        tabindex="0"
      />
    {/if}

    <!-- Range circles -->
    {#if targetSelectionMode && reachableStarIds && moveOwnedStarIds.length > 0 && maxShipRange < 1.42}
      {#each moveOwnedStarIds as ownedStarId}
        {@const rangeStar = starsById[ownedStarId]}
        {#if rangeStar}
          <circle
            cx={rangeStar.x * 1000}
            cy={rangeStar.y * 1000}
            r={maxShipRange * 1000}
            fill="none"
            stroke="#0088ff"
            stroke-width="1.2"
            stroke-dasharray="4 3"
            opacity="0.25"
          />
        {/if}
      {/each}
    {/if}

    <!-- Transit route lines -->
    {#each ownTransitGroups as group}
      {@render transitRouteLine(group, '#00ffcc', 0.45)}
    {/each}
    {#each detectedTransitGroups as group}
      {@const firstShip = group.ships[0]}
      {@render transitRouteLine(group, playerColors[firstShip.owner_id] ?? '#ff8800', 0.4)}
    {/each}

    <!-- Deployment route lines -->
    {#each stars.filter((s) => s.deployment_target_star_id != null && starsById[s.deployment_target_star_id!]) as src (src.id)}
      {@const tgt = starsById[src.deployment_target_star_id!]}
      <line
        x1={src.x * 1000}
        y1={src.y * 1000}
        x2={tgt.x * 1000}
        y2={tgt.y * 1000}
        stroke="#0033aa"
        stroke-width="1.2"
        stroke-dasharray="6 4"
        opacity="0.6"
      />
    {/each}

    {#each stars as star (star.id)}
      {@const cx = star.x * 1000}
      {@const cy = star.y * 1000}
      {@const color = starColor(star.type)}
      {@const planets = planetsByStar[star.id] ?? []}
      {@const owners = computeStarOwners(planets, playerColors)}
      {@const hasOwned = owners.length > 0}
      {@const label = labelPlacements[star.id] ?? { x: cx + 8, y: cy + 4, textAnchor: 'start' }}
      {@const ownerFractions = hasOwned ? getOwnerFractions(owners) : []}
      {@const pieInputs = hasOwned
        ? owners.map(
            (o: StarOwner, i: number) =>
              ({ color: o.color, fraction: ownerFractions[i] }) as PieInput
          )
        : []}
      {@const pieSegments = hasOwned ? buildPieSegments(pieInputs, 10) : []}
      {@const nameChars =
        hasOwned && owners.length > 1 ? computeNameCharColors(star.name, ownerFractions) : []}

      {@const ownCount = ownShipsByStar[star.id] ?? 0}
      {@const detCount = detectedShipsByStar[star.id] ?? 0}
      {@const spotCount = spottedShipsByStar[star.id] ?? 0}
      {@const detectedOwnersAtStar = Object.entries(detectedShipsByStarOwnerCat).filter(
        ([groupKey]) => groupKey.startsWith(`${star.id}_`)
      )}
      {@const spottedOwnersAtStar = Object.entries(spottedShipsByStarOwner).filter(([groupKey]) =>
        groupKey.startsWith(`${star.id}_`)
      )}
      {@const ownCategoriesAtStar = Object.entries(ownShipsByStarCategory).filter(([groupKey]) =>
        groupKey.startsWith(`${star.id}_`)
      )}

      {@const isOrigin = targetSelectionMode && star.id === originStarId}
      {@const isDestination = targetSelectionMode && star.id !== originStarId}
      {@const inRange = reachableStarIds != null ? reachableStarIds.has(star.id) : true}
      {@const isSelected = !targetSelectionMode && selectedStar === star.id}
      {@const destEta =
        hoveredDestStarId === star.id && isDestination && inRange
          ? interaction.etaToStar(star.id)
          : null}

      <g
        class="star-group"
        class:destination={isDestination}
        class:origin={isOrigin}
        class:selected={isSelected}
        data-star-id={star.id}
        role="button"
        tabindex="0"
        aria-label={isDestination
          ? deploymentMode
            ? `Set deployment target to ${star.name}`
            : `Move ship to ${star.name}`
          : isOrigin
            ? `${star.name} (origin — cannot select)`
            : `Select star ${star.name}`}
        onclick={(e) => {
          e.stopPropagation();
          if (!interaction.touchHandled) interaction.handleStarClick(star.id);
        }}
        oncontextmenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onstarselect?.(star.id);
        }}
        ondblclick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onkeydown={(event) => interaction.handleStarKeydown(event, star.id)}
        onpointerdown={(e) => {
          if (e.button === 0) {
            if (e.pointerType === 'touch' && window.innerWidth <= 900) {
              e.preventDefault();
              interaction.handleTouchTap(e, star.id);
            } else interaction.startLongPress(star.id);
          }
        }}
        onpointerup={(e) => {
          if (e.button === 0) {
            if (e.pointerType === 'touch') e.preventDefault();
            else interaction.cancelLongPress();
          }
        }}
        onmouseleave={() => {
          if (hoveredDestStarId === star.id) {
            hoveredDestStarId = null;
            onhoverdeststar?.(null);
          }
          interaction.cancelLongPress();
          interaction.cancelSingleTap();
        }}
        onmouseenter={() => {
          if (isDestination) {
            hoveredDestStarId = star.id;
            onhoverdeststar?.(star.id);
          }
        }}
      >
        {#if isDestination}
          <circle {cx} {cy} r="12" fill="rgba(0,0,0,0.01)" />
          <circle
            {cx}
            {cy}
            r="12"
            fill="none"
            stroke={!inRange ? '#f85149' : '#1f6feb'}
            stroke-width="1.5"
            stroke-dasharray="4 2"
            opacity={!inRange ? 0.4 : 0.8}
            class="dest-ring"
            class:dest-ring-unreachable={!inRange}
            pointer-events="none"
          />
          {#if destEta !== null}
            <rect
              x={cx - 14}
              y={cy - 26}
              width="28"
              height="12"
              rx="3"
              fill="#0d1f38"
              stroke="#1f6feb"
              stroke-width="0.8"
              opacity="0.95"
            />
            <text
              x={cx}
              y={cy - 20}
              text-anchor="middle"
              dominant-baseline="middle"
              font-size="7"
              font-family="monospace"
              fill="#79c0ff">{destEta} turn{destEta === 1 ? '' : 's'}</text
            >
          {/if}
        {/if}
        {#if isOrigin}
          <circle {cx} {cy} r="12" fill="none" stroke="#d29922" stroke-width="1.5" opacity="0.9" />
        {/if}

        {#if hasOwned}
          {#if owners.length === 1}
            <circle {cx} {cy} r="10" fill={owners[0].color} opacity="0.25" />
          {:else}
            <g transform={`translate(${cx} ${cy})`} opacity="0.25">
              {#each pieSegments as seg}
                <path d={seg.d} fill={seg.color} />
              {/each}
            </g>
          {/if}
        {/if}

        <circle
          {cx}
          {cy}
          r="5"
          fill={color}
          stroke={hasOwned ? '#ffffff' : 'none'}
          stroke-width="1"
          opacity={targetSelectionMode && isOrigin
            ? 0.5
            : targetSelectionMode && !inRange
              ? 0.25
              : 1}
        />

        {#if isSelected}
          <circle {cx} {cy} r="12" fill="none" stroke="#4fc3f7" stroke-width="2" opacity="0.9" />
        {/if}

        {#if hasOwned && owners.length === 1}
          <text
            x={label.x}
            y={label.y}
            text-anchor={label.textAnchor}
            dominant-baseline="middle"
            fill={owners[0].color}
            font-size="9"
            font-family="monospace"
            opacity="0.9"
          >
            {star.name}
          </text>
        {:else if hasOwned && owners.length > 1}
          <text
            x={label.x}
            y={label.y}
            text-anchor={label.textAnchor}
            dominant-baseline="middle"
            font-size="9"
            font-family="monospace"
            opacity="0.9"
          >
            {#each nameChars as charInfo}
              <tspan fill={owners[charInfo.colorIdx].color}>{charInfo.ch}</tspan>
            {/each}
          </text>
        {:else}
          <text
            x={label.x}
            y={label.y}
            text-anchor={label.textAnchor}
            dominant-baseline="middle"
            fill={color}
            font-size="9"
            font-family="monospace"
            opacity="0.8"
          >
            {star.name}
          </text>
        {/if}

        <!-- Ship presence indicators -->
        {#each ownCategoriesAtStar as [catKey, catGroup]}
          {@const firstCatShip = catGroup.ships[0]}
          {@const allShipsAtStar = ownShipsAllByStar[star.id] ?? []}
          {@const firstShipAtStar = ownShipsFirstByStar[star.id]}
          {@const stranded =
            firstShipAtStar &&
            firstShipAtStar.location_type === 'star' &&
            !reachableStarIds?.has(firstShipAtStar.location_id)}
          {@const catShipColor = stranded ? '#ffaa00' : '#00ffcc'}
          {@const presentCats = ownCategoriesSetByStar[star.id] ?? new Set<ShipCategory>()}
          {@const iconIndex = getCategoryIndex(catGroup.category, presentCats)}
          {@const iconSpacing = 12.5}
          {@const [catX, catY] = [cx, cy + iconSpacing + iconIndex * iconSpacing]}
          <g
            style="cursor: pointer"
            role="button"
            tabindex="0"
            aria-label="Select {catGroup.category} ship at {star.name}"
            onclick={(e) => {
              e.stopPropagation();
              onselectship?.(firstCatShip.id);
            }}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                onselectship?.(firstCatShip.id);
              }
            }}
            oncontextmenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onrightclickships?.(allShipsAtStar, e.clientX, e.clientY);
            }}
            onmouseenter={(e) =>
              showShipTooltip(
                e as MouseEvent,
                catGroup.ships.map((s) => s.name).concat(stranded ? ['(Stranded)'] : [])
              )}
            onmouseleave={hideShipTooltip}
          >
            {@render shipShape(catX, catY, catGroup.category, catShipColor, 0.9)}
          </g>
          {#if catGroup.ships.length > 1}
            <text
              x={catX + 6}
              y={catY}
              dominant-baseline="middle"
              font-size="7"
              font-family="monospace"
              fill={catShipColor}>{catGroup.ships.length}</text
            >
          {/if}
        {/each}
        {#each detectedOwnersAtStar as [key, group] (key)}
          {@const firstDetShip = group.ships[0]}
          {@const detCatsSet =
            detectedCategoriesSetByStarOwner[key.substring(0, key.lastIndexOf('_'))] ??
            new Set<ShipCategory>()}
          {@const detCatIdx = getCategoryIndex(group.category, detCatsSet)}
          {@const detX = cx + 10 + detCatIdx * 5}
          {@const detY = cy + 14}
          <g
            style="cursor: pointer"
            role="button"
            tabindex="0"
            aria-label="View detected enemy ship"
            onclick={(e) => {
              e.stopPropagation();
              onselectenemyship?.(firstDetShip);
            }}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                onselectenemyship?.(firstDetShip);
              }
            }}
            onmouseenter={(e) =>
              showShipTooltip(
                e as MouseEvent,
                group.ships.map((s) => s.name)
              )}
            onmouseleave={hideShipTooltip}
          >
            {@render shipShape(detX, detY, group.category, group.color, 0.7)}
          </g>
          {#if group.ships.length > 1}
            <text
              x={detX + 6}
              y={detY}
              dominant-baseline="middle"
              font-size="7"
              font-family="monospace"
              fill={group.color}>{group.ships.length}</text
            >
          {/if}
        {/each}
        {#each spottedOwnersAtStar as [skey, sgroup]}
          {@const sX = cx + 10}
          {@const sY = cy + 14}
          {@render spottedIcon(sX, sY, '#888888', 0.5)}
        {/each}
      </g>
    {/each}

    <!-- Transit ship icons -->
    {#each ownTransitGroups as group}
      {@const firstShip = group.ships[0]}
      {@const pos = transitPos(firstShip)}
      {@const warpStatus = aggregateGroupWarpStatus(group.ships)}
      {#if pos}
        <g
          style="cursor: pointer"
          role="button"
          tabindex="0"
          aria-label="Select transit ship {firstShip.name}{warpStatus.disruptedCount > 0
            ? ' — warp disrupted'
            : ''}{warpStatus.bubbleCount > 0 ? ' — inside deep warp bubble' : ''}"
          onclick={(e) => {
            e.stopPropagation();
            onselectship?.(firstShip.id);
          }}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.stopPropagation();
              onselectship?.(firstShip.id);
            }
          }}
          onmouseenter={(e) => {
            const eta =
              estimateEtaTurns(
                firstShip,
                starsById[firstShip.location_id],
                starsById[firstShip.dest_star_id!],
                ftlSpeed
              ) ?? null;
            showShipTooltip(
              e as MouseEvent,
              group.ships.map((s) => s.name),
              eta,
              warpStatus
            );
          }}
          onmouseleave={hideShipTooltip}
        >
          {@render warpStatusRings(
            pos.x,
            pos.y,
            warpStatus.disruptedCount > 0,
            warpStatus.bubbleCount > 0
          )}
          {@render shipShape(pos.x, pos.y, group.category, '#00ffcc', 0.9)}
        </g>
        {#if group.ships.length > 1}
          <text
            x={pos.x + 6}
            y={pos.y}
            dominant-baseline="middle"
            font-size="7"
            font-family="monospace"
            fill="#00ffcc">{group.ships.length}</text
          >
        {/if}
      {/if}
    {/each}
    {#each detectedTransitGroups as group}
      {@const firstShip = group.ships[0]}
      {@const pos = transitPos(firstShip)}
      {@const warpStatus = aggregateGroupWarpStatus(group.ships)}
      {#if pos}
        {@const dColor = playerColors[firstShip.owner_id] ?? '#ff8800'}
        <g
          style="cursor: pointer"
          role="button"
          tabindex="0"
          aria-label="View detected enemy ship {firstShip.name}{warpStatus.disruptedCount > 0
            ? ' — warp disrupted'
            : ''}{warpStatus.bubbleCount > 0 ? ' — inside deep warp bubble' : ''}"
          onclick={(e) => {
            e.stopPropagation();
            onselectenemyship?.(firstShip);
          }}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.stopPropagation();
              onselectenemyship?.(firstShip);
            }
          }}
          onmouseenter={(e) => {
            const eta = computeEnemyShipEta(firstShip, stars, opponents, speciesFtlSpeeds) ?? null;
            showShipTooltip(
              e as MouseEvent,
              group.ships.map((s) => s.name),
              eta,
              warpStatus
            );
          }}
          onmouseleave={hideShipTooltip}
        >
          {@render warpStatusRings(
            pos.x,
            pos.y,
            warpStatus.disruptedCount > 0,
            warpStatus.bubbleCount > 0
          )}
          {@render shipShape(pos.x, pos.y, group.category, dColor, 0.7)}
        </g>
        {#if group.ships.length > 1}
          <text
            x={pos.x + 6}
            y={pos.y}
            dominant-baseline="middle"
            font-size="7"
            font-family="monospace"
            fill={dColor}>{group.ships.length}</text
          >
        {/if}
      {/if}
    {/each}
    {#each spottedTransit as ship (ship.id)}
      {@const pos = spottedShipPos(ship)}
      {#if pos}
        {@render warpStatusRings(
          pos.x,
          pos.y,
          !!ship.warp_disrupted,
          !!ship.deep_warp_bubble_active
        )}
        {@render spottedIcon(pos.x, pos.y, '#888888', 0.5)}
      {/if}
    {/each}
  </svg>

  <!-- Hover tooltip for ship diamonds -->
  {#if tooltipTarget}
    <div class="ship-tooltip" style="left: {tooltipTarget.x + 12}px; top: {tooltipTarget.y - 8}px">
      {tooltipTarget.content}
    </div>
  {/if}
</div>

<style>
  .map-container {
    width: 100%;
    height: 100%;
    background: #05050f;
    border: 1px solid #223;
    overflow: hidden;
  }

  .galaxy-map {
    width: 100%;
    height: 100%;
    cursor: grab;
    user-select: none;
    touch-action: none;
  }

  .galaxy-map.grabbing {
    cursor: grabbing;
  }

  .star-group {
    cursor: pointer;
  }

  .star-group:hover circle {
    opacity: 0.9;
  }

  .ship-tooltip {
    position: fixed;
    z-index: 999;
    background: #0d1117;
    color: #c9d1d9;
    font-family: monospace;
    font-size: 11px;
    padding: 4px 8px;
    border-radius: 4px;
    border: 1px solid #30363d;
    pointer-events: none;
    white-space: nowrap;
  }

  .warp-disrupted-ring {
    animation: warp-disruptor-pulse 1.2s ease-in-out infinite;
  }

  .warp-bubble-ring {
    animation: warp-bubble-sheen 2.4s ease-in-out infinite;
  }

  @keyframes warp-disruptor-pulse {
    0%,
    100% {
      opacity: 0.55;
      stroke-width: 1.35;
    }
    50% {
      opacity: 1;
      stroke-width: 1.9;
    }
  }

  @keyframes warp-bubble-sheen {
    0%,
    100% {
      opacity: 0.65;
    }
    50% {
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .warp-disrupted-ring,
    .warp-bubble-ring {
      animation: none;
    }
  }

  @keyframes deploy-target-pulse {
    0%,
    100% {
      opacity: 0.8;
      stroke: #d2a8ff;
    }
    50% {
      opacity: 1;
      stroke: #e0b0ff;
    }
  }
</style>
