<script lang="ts">
  import type { Star, PlanetWithStats, Player, PlayerPublic } from '@mooo/shared';
  import { onMount } from 'svelte';
  import {
    deriveVh, maxVy, maxVx, applyDrag, applyZoom, pixelToSvg,
    MAX_VW,
    computeStarLabelPlacements,
    starOwnerColors,
    buildPieSegments,
  } from './mapView.js';

  let {
    stars = [],
    ownedPlanets = [],
    exploredPlanets = [],
    players = [],
    onselectstar,
  }: {
    stars?: Star[];
    ownedPlanets?: PlanetWithStats[];
    exploredPlanets?: PlanetWithStats[];
    /** All players (current + opponents) so we can map owner_id → colour. */
    players?: Array<Pick<Player | PlayerPublic, 'id' | 'color'>>;
    onselectstar?: (starId: number) => void;
  } = $props();

  // Build a lookup: playerId → color
  const playerColors = $derived(
    players.reduce((acc, p) => { acc[p.id] = p.color; return acc; }, {} as Record<number, string>)
  );

  // Build a lookup: starId → planets
  const planetsByStar = $derived([...ownedPlanets, ...exploredPlanets].reduce(
    (acc, p) => {
      (acc[p.star_id] ??= []).push(p);
      return acc;
    },
    {} as Record<number, PlanetWithStats[]>,
  ));

  const STAR_COLORS: Record<string, string> = {
    'red-dwarf': '#aa2222',
    red:         '#ff4444',
    orange:      '#ffaa44',
    yellow:      '#ffee44',
    white:       '#ffffff',
    blue:        '#6699ff',
    neutron:     '#cc88ff',
    blackhole:   '#444466',
  };

  /**
   * Resolve a rendered star color from a star type name.
   *
   * @param type - Star type identifier from backend data.
   * @returns Hex color string used for star and label rendering (`#ffffff` fallback for unknown types).
   */
  function starColor(type: string): string {
    return STAR_COLORS[type] ?? '#ffffff';
  }

  /**
   * Forward star selection events to the parent container.
   *
   * @param starId - Selected star id.
   * @returns {void}.
   */
  function handleStarClick(starId: number) {
    onselectstar?.(starId);
  }

  /**
   * Handle keyboard activation for focusable star groups.
   *
   * @param event - Keyboard event from the star group element.
   * @param starId - Selected star id.
   * @returns {void}.
   */
  function handleStarKeydown(event: KeyboardEvent, starId: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleStarClick(starId);
    }
  }

  const labelPlacements = $derived(computeStarLabelPlacements(stars));

  // ── Pan / zoom ────────────────────────────────────────────────────────────

  // viewBox state: origin (vx, vy) and viewport width (vw) in SVG-space units.
  // vh is derived from vw and the actual rendered aspect ratio of the SVG element.
  let vx = $state(0), vy = $state(0), vw = $state(MAX_VW);

  // Track the rendered size of the SVG element so we can derive vh
  let svgWidth = $state(0);
  let svgHeight = $state(0);

  const vh = $derived(deriveVh(vw, svgWidth, svgHeight));
  const viewBox = $derived(`${vx} ${vy} ${vw} ${vh}`);

  // Drag state
  let dragging = $state(false);
  let dragPending = false;  // pointer down but not yet committed to drag
  let pendingPointerId = -1;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartState = { vx: 0, vy: 0, vw: MAX_VW };
  const DRAG_THRESHOLD = 4; // pixels of movement before committing to a drag

  let svgEl: SVGSVGElement;

  onMount(() => {
    const ro = new ResizeObserver(([entry]) => {
      svgWidth = entry.contentRect.width;
      svgHeight = entry.contentRect.height;
    });
    ro.observe(svgEl);
    return () => ro.disconnect();
  });

  /**
   * Start a potential drag gesture from pointer-down.
   *
   * @param e - Pointer event from SVG map.
   * @returns {void}.
   */
  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    dragPending = true;
    pendingPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartState = { vx, vy, vw };
  }

  /**
   * Update map panning while dragging (after threshold is exceeded).
   *
   * @param e - Pointer move event from SVG map.
   * @returns {void}.
   */
  function onPointerMove(e: PointerEvent) {
    if (!dragPending && !dragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (!dragging) {
      // Commit to drag once movement exceeds threshold
      if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
      dragging = true;
      dragPending = false;
      (e.currentTarget as Element).setPointerCapture(pendingPointerId);
    }
    const next = applyDrag(dragStartState, dx, dy, svgWidth, svgHeight);
    vx = next.vx;
    vy = next.vy;
  }

  /**
   * Finish any active drag interaction.
   *
   * @returns {void}.
   */
  function onPointerUp() {
    dragging = false;
    dragPending = false;
  }

  /**
   * Apply wheel zoom around current cursor location.
   *
   * @param e - Wheel event from SVG map.
   * @returns {void}.
   */
  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const rect = svgEl.getBoundingClientRect();
    const cursor = pixelToSvg({ vx, vy, vw }, e.clientX - rect.left, e.clientY - rect.top, svgWidth, svgHeight);
    const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    const next = applyZoom({ vx, vy, vw }, factor, cursor.x, cursor.y, svgWidth, svgHeight);
    vx = next.vx;
    vy = next.vy;
    vw = next.vw;
  }
</script>

<div class="map-container">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={svgEl}
    viewBox={viewBox}
    xmlns="http://www.w3.org/2000/svg"
    class="galaxy-map"
    class:grabbing={dragging}
    role="img"
    aria-label="Galaxy map"
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    onwheel={onWheel}
  >
    <!-- Background image -->
    <image
      href="/galaxy_map.jpg"
      x="0" y="0"
      width="1000" height="1000"
      preserveAspectRatio="xMidYMid slice"
    />
    <!-- Dark overlay so stars remain legible -->
    <rect width="1000" height="1000" fill="#05050f" opacity="0.55" />

    {#each stars as star (star.id)}
      {@const cx = star.x * 1000}
      {@const cy = star.y * 1000}
      {@const color = starColor(star.type)}
      {@const planets = planetsByStar[star.id] ?? []}
      {@const owners = starOwnerColors(planets, playerColors)}
      {@const hasOwned = owners.length > 0}
      {@const label = labelPlacements[star.id] ?? { x: cx + 8, y: cy + 4, textAnchor: 'start' }}
      {@const pieSegments = hasOwned ? buildPieSegments(owners.map((o: { id: number; color: string }) => o.color), 10) : []}

      <g
        class="star-group"
        role="button"
        tabindex="0"
        aria-label={`Select star ${star.name}`}
        onclick={(e) => { e.stopPropagation(); handleStarClick(star.id); }}
        onkeydown={(event) => handleStarKeydown(event, star.id)}
      >
        {#if hasOwned}
          {#if owners.length === 1}
            <!-- Single owner: coloured transparent circle -->
            <circle cx={cx} cy={cy} r="10" fill={owners[0].color} opacity="0.25" />
          {:else}
            <!-- Multiple owners: pie chart -->
            <g transform={`translate(${cx} ${cy})`} opacity="0.25">
              {#each pieSegments as seg}
                <path d={seg.d} fill={seg.color} />
              {/each}
            </g>
          {/if}
        {/if}

        <circle
          cx={cx}
          cy={cy}
          r="5"
          fill={color}
          stroke={hasOwned ? '#ffffff' : 'none'}
          stroke-width="1"
        />

        {#if hasOwned && owners.length === 1}
          <!-- Single owner: whole name in owner colour -->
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
          <!-- Multiple owners: split name characters across owner colours -->
          {@const chars = star.name.split('')}
          <text
            x={label.x}
            y={label.y}
            text-anchor={label.textAnchor}
            dominant-baseline="middle"
            font-size="9"
            font-family="monospace"
            opacity="0.9"
          >
            {#each chars as ch, i}
              <tspan fill={owners[i % owners.length].color}>{ch}</tspan>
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
      </g>
    {/each}
  </svg>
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
</style>
