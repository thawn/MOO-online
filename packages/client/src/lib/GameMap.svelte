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
  import {
    starDistance,
    computeShipAttack,
    designHasColonyBase,
    estimateEtaTurns,
  } from '@mooo/shared';
  import { computeEnemyShipEta } from './combat.js';
  import { onMount } from 'svelte';
  import {
    deriveVh,
    maxVy,
    maxVx,
    applyDrag,
    applyZoom,
    pixelToSvg,
    MAX_VW,
    MIN_VW,
    GALAXY_SIZE,
    computeStarLabelPlacements,
    starOwnerColors,
    recountStarOwners,
    getOwnerFractions,
    buildPieSegments,
    computeNameCharColors,
    type PieInput,
    type StarOwner,
  } from './mapView.js';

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
    /**
     * Called when the player right-clicks the own-ship diamond at a star.
     * Receives the list of ships at that star plus the pointer position so
     * the caller can open a context menu / picker at the right place.
     */
    onrightclickships?: (ships: Ship[], clientX: number, clientY: number) => void;
    /** Called when the player clicks a detected enemy ship diamond. */
    onselectenemyship?: (ship: Ship) => void;
    /** Called when the player hovers/unhovers a destination star in move mode. */
    onhoverdeststar?: (starId: number | null) => void;
    /** Called when the player picks a destination star during deployment mode. Pass null to cancel. */
    ondeploytostar?: (starId: number | null) => void;
    /** Called to cancel deployment mode (ESC key or clicking empty space). */
    ondeploycancel?: () => void;
    /** Called to start deployment mode for a star system. */
    ondeploymentstart?: (starId: number) => void;
    /** Called when the user right-clicks or long-presses a star (switch-to-sidebar action). */
    onstarselect?: (starId: number) => void;
    /** Opponent players for enemy ship ETA calculation. */
    opponents?: PlayerPublic[];
    /** Species FTL speeds map for enemy ship ETA calculation. */
    speciesFtlSpeeds?: Record<string, number>;
    /** Player's FTL speed (turns per distance unit) used for ETA calculation. */
    ftlSpeed?: number;
    /** Maximum ship travel range (map units). Stars beyond this range from owned systems are unreachable. */
    maxShipRange?: number;
    /** Currently selected star system id (from sidebar). Used to render a highlight ring. */
    selectedStar?: number | null;
    /** Pre-computed reachable star IDs from App.svelte (avoids duplicate computeReachableStars call). */
    reachableStarIds?: Set<number> | null;
    /** When non-null, the map enters deployment-target-selection mode for the star with this id. */
    deploymentSourceStarId?: number | null;
  } = $props();

  // Derive the ship object from ownShips using the non-reactive id
  const movingShipObj = $derived(
    movingShipId != null ? (ownShips.find((s) => s.id === movingShipId) ?? null) : null
  );

  // Build a lookup: playerId → color
  const playerColors = $derived(
    players.reduce(
      (acc, p) => {
        acc[p.id] = p.color;
        return acc;
      },
      {} as Record<number, string>
    )
  );

  // Build a lookup: playerId → player name
  const playerNames = $derived(
    players.reduce(
      (acc, p) => {
        acc[p.id] = (p as any).name ?? 'Unknown';
        return acc;
      },
      {} as Record<number, string>
    )
  );

  type ShipCategory = 'colony' | 'armed' | 'unarmed';

  /** Category priority for grouped transit icons: higher = wins. */
  const categoryPriority: Record<ShipCategory, number> = {
    armed: 3,
    colony: 2,
    unarmed: 1,
  };

  function getShipCategory(ship: Ship): ShipCategory {
    const design = ship.design;
    if (!design) return 'unarmed';
    if (designHasColonyBase(design)) return 'colony';
    if (computeShipAttack(design.components, shipComponents) > 0) return 'armed';
    return 'unarmed';
  }

  const categoryOrder: ShipCategory[] = ['colony', 'armed', 'unarmed'];

  function computeCategoryOffset(cat: ShipCategory, presentCategories: Set<ShipCategory>): number {
    const catIndex = categoryOrder.indexOf(cat);
    let offset = 0;
    for (const c of categoryOrder) {
      if (!presentCategories.has(c)) continue;
      if (categoryOrder.indexOf(c) <= catIndex) offset++;
    }
    return offset;
  }

  interface OwnShipCategoryGroup {
    ships: Ship[];
    category: ShipCategory;
  }

  interface DetectedShipGroup {
    ships: Ship[];
    color: string;
  }

  // Detected ships grouped by (starId, owner_id, category) for per-owner, per-category rendering
  const detectedShipsByStarOwnerCat = $derived(
    detectedShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId === null) return acc;
          const cat = getShipCategory(s);
          const key = `${starId}_${s.owner_id}_${cat}`;
          (acc[key] ??= {
            ships: [],
            color: playerColors[s.owner_id] ?? '#ff8800',
            category: cat,
          }).ships.push(s);
          return acc;
        },
        {} as Record<string, DetectedShipGroup & { category: ShipCategory }>
      )
  );

  // Detected ship category sets per (starId, owner_id) for dynamic offset
  const detectedCategoriesSetByStarOwner = $derived(
    Object.values(detectedShipsByStarOwnerCat).reduce(
      (acc, group) => {
        const starIdKey = Object.keys(detectedShipsByStarOwnerCat).find(
          (k) => detectedShipsByStarOwnerCat[k] === group
        );
        if (starIdKey) {
          const parts = starIdKey.split('_');
          const starId = Number(parts[0]);
          const ownerId = Number(parts[1]);
          const groupKey = `${starId}_${ownerId}`;
          if (!(groupKey in acc)) acc[groupKey] = new Set() as Set<ShipCategory>;
          acc[groupKey].add(group.category);
        }
        return acc;
      },
      {} as Record<string, Set<ShipCategory>>
    )
  );

  // Spotted ships grouped by (starId, owner_id) for per-owner rendering
  const spottedShipsByStarOwner = $derived(
    spottedShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId === null) return acc;
          const key = `${starId}_${s.owner_id}`;
          (acc[key] ??= { ships: [], color: '#888888' }).ships.push(s);
          return acc;
        },
        {} as Record<string, { ships: ShipSpotted[]; color: string }>
      )
  );

  // State for hover tooltip on ship diamonds
  let tooltipTarget = $state<{ x: number; y: number; content: string } | null>(null);
  let tooltipTimeout: ReturnType<typeof setTimeout> | null = null;

  function showShipTooltip(e: MouseEvent, names: string[], etaTurns: number | null = null) {
    clearTimeout(tooltipTimeout ?? undefined);
    tooltipTimeout = setTimeout(() => {
      const eta = etaTurns != null ? `${etaTurns} turn${etaTurns !== 1 ? 's' : ''} · ` : '';
      tooltipTarget = { x: e.clientX, y: e.clientY, content: `${eta}${names.join(', ')}` };
    }, 300);
  }

  function hideShipTooltip() {
    clearTimeout(tooltipTimeout ?? undefined);
    tooltipTimeout = null;
    tooltipTarget = null;
  }

  // Build a lookup: starId → planets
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

  function shipStarId(
    ship: Pick<Ship | ShipSpotted, 'location_type' | 'location_id'> & { star_id?: number | null }
  ): number | null {
    if (ship.location_type === 'star' || ship.location_type === 'transit') return ship.location_id;
    // Prefer the server-provided star_id (always accurate).
    // Fall back to client-side planet lookup for backward compatibility.
    if (ship.star_id != null) return ship.star_id;
    return planetStarByPlanetId[ship.location_id] ?? null;
  }

  const STAR_COLORS: Record<string, string> = {
    'red-dwarf': '#aa2222',
    red: '#ff4444',
    orange: '#ffaa44',
    yellow: '#ffee44',
    white: '#ffffff',
    blue: '#6699ff',
    neutron: '#cc88ff',
    blackhole: '#444466',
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
   * Forward star selection or move-destination events to the parent container.
   *
   * In move mode, clicking the origin star is a no-op; all other stars fire onmovetostar.
   * Outside move mode, fires onselectstar normally.
   *
   * @param starId - Clicked star id.
   * @returns {void}.
   */
  function handleStarClick(starId: number) {
    if (targetSelectionMode) {
      if (starId !== originStarId) {
        if (movingShipId != null) {
          onmovetostar?.(starId);
        } else {
          ondeploytostar?.(starId);
        }
      } else {
        if (movingShipId != null) {
          // Clicking origin in move mode is a no-op
        } else {
          ondeploytostar?.(null);
        }
      }
    } else {
      onselectstar?.(starId);
    }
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

  // Build lookups: starId → ship counts/categories (only ships at star/planet, not in transit)
  const ownShipsByStar = $derived(
    ownShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId !== null) acc[starId] = (acc[starId] ?? 0) + 1;
          return acc;
        },
        {} as Record<number, number>
      )
  );
  // All own ships at each star (for right-click picker)
  const ownShipsAllByStar = $derived(
    ownShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId !== null) (acc[starId] ??= []).push(s);
          return acc;
        },
        {} as Record<number, Ship[]>
      )
  );
  // Own ships grouped by (starId, category) for per-category icon rendering
  const ownShipsByStarCategory = $derived(
    ownShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId !== null) {
            const cat = getShipCategory(s);
            const key = `${starId}_${cat}`;
            (acc[key] ??= { ships: [], category: cat }).ships.push(s);
          }
          return acc;
        },
        {} as Record<string, OwnShipCategoryGroup>
      )
  );
  // Category sets per star for dynamic offset computation
  const ownCategoriesSetByStar = $derived(
    Object.values(ownShipsByStarCategory).reduce(
      (acc, group) => {
        const starIdKey = Object.keys(ownShipsByStarCategory).find(
          (k) => ownShipsByStarCategory[k] === group
        );
        if (starIdKey) {
          const starId = Number(starIdKey.split('_')[0]);
          if (!(starId in acc)) acc[starId] = new Set() as Set<ShipCategory>;
          acc[starId].add(group.category);
        }
        return acc;
      },
      {} as Record<number, Set<ShipCategory>>
    )
  );
  // First own ship at each star (for stranded detection check)
  const ownShipsFirstByStar = $derived(
    ownShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId !== null && !(starId in acc)) acc[starId] = s;
          return acc;
        },
        {} as Record<number, Ship>
      )
  );
  const detectedShipsByStar = $derived(
    detectedShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId !== null) acc[starId] = (acc[starId] ?? 0) + 1;
          return acc;
        },
        {} as Record<number, number>
      )
  );
  const spottedShipsByStar = $derived(
    spottedShips
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .reduce(
        (acc, s) => {
          const starId = shipStarId(s);
          if (starId !== null) acc[starId] = (acc[starId] ?? 0) + 1;
          return acc;
        },
        {} as Record<number, number>
      )
  );

  // Build a lookup: starId → Star for quick coordinate access
  const starsById = $derived(
    stars.reduce(
      (acc, s) => {
        acc[s.id] = s;
        return acc;
      },
      {} as Record<number, Star>
    )
  );

  /**
   * Compute the SVG x,y position of a ship in transit by linearly interpolating
   * between origin star and destination star using transit_progress.
   * For spotted ships the destination is unknown, so only the origin is returned.
   */
  function transitPos(ship: Ship): { x: number; y: number } | null {
    const originStar = starsById[ship.location_id];
    const destStar = ship.dest_star_id != null ? starsById[ship.dest_star_id] : null;
    if (!destStar) return null;
    const ox = ship.origin_x ?? originStar?.x;
    const oy = ship.origin_y ?? originStar?.y;
    if (ox == null || oy == null) return null;
    const t = ship.transit_progress ?? 0;
    return {
      x: (ox + (destStar.x - ox) * t) * 1000,
      y: (oy + (destStar.y - oy) * t) * 1000,
    };
  }

  /**
   * For spotted ships, interpolate using destination coordinates (not star id).
   */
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
  interface TransitShipGroup {
    ships: Ship[];
    category: ShipCategory;
  }

  /** Key for grouping ships that travel together: same origin, dest, progress. */
  function transitGroupKey(ship: Ship): string {
    return `${ship.location_id}_${ship.dest_star_id ?? -1}_${ship.transit_progress}`;
  }

  // Own transit ships grouped by route — one icon per group, highest-priority category wins
  const ownTransitGroups = $derived.by(() => {
    const groups = new Map<string, TransitShipGroup>();
    for (const s of ownShips) {
      if (s.location_type !== 'transit') continue;
      const key = transitGroupKey(s);
      const existing = groups.get(key);
      const cat = getShipCategory(s);
      if (!existing || categoryPriority[cat] > categoryPriority[existing.category]) {
        if (existing) {
          existing.category = cat;
        } else {
          groups.set(key, { ships: [], category: cat });
        }
      }
      const group = groups.get(key)!;
      group.ships.push(s);
    }
    return Array.from(groups.values());
  });

  // Detected transit ships grouped by (owner, route) — one icon per group, highest-priority category wins
  const detectedTransitGroups = $derived.by(() => {
    const groups = new Map<string, TransitShipGroup>();
    for (const s of detectedShips) {
      if (s.location_type !== 'transit') continue;
      const key = `${s.owner_id}_${transitGroupKey(s)}`;
      const existing = groups.get(key);
      const cat = getShipCategory(s);
      if (!existing || categoryPriority[cat] > categoryPriority[existing.category]) {
        if (existing) {
          existing.category = cat;
        } else {
          groups.set(key, { ships: [], category: cat });
        }
      }
      const group = groups.get(key)!;
      group.ships.push(s);
    }
    return Array.from(groups.values());
  });

  const spottedTransit = $derived(spottedShips.filter((s) => s.location_type === 'transit'));

  /** True when in target-selection mode (moving a ship or setting deployment target). */
  const moveMode = $derived(movingShipId != null);
  const deploymentMode = $derived(deploymentSourceStarId != null);
  const targetSelectionMode = $derived(moveMode || deploymentMode);
  /** Star id of the origin (where the ship departs or star being configured for deployment). */
  const originStarId = $derived(
    moveMode
      ? movingShipObj
        ? shipStarId(movingShipObj)
        : null
      : deploymentMode
        ? deploymentSourceStarId
        : null
  );
  /** Star object at the origin (for distance calc). */
  const originStar = $derived(originStarId !== null ? (starsById[originStarId] ?? null) : null);

  /** Id of star being hovered in target selection mode (for ETA display). */
  let hoveredDestStarId = $state<number | null>(null);

  /** Owned star system IDs (stars where the player owns at least one planet). */
  const moveOwnedStarIds = $derived([...new Set(ownedPlanets.map((p) => p.star_id))]);

  /**
   * Star IDs that are owned by the player but under enemy blockade.
   * These are excluded from range computation because ships can't depart them.
   */
  const currentPlayerId = $derived(players[0]?.id ?? -1);
  const enemyBlockadedOwnedStarIds = $derived(
    new Set(
      moveOwnedStarIds.filter((starId) =>
        detectedShips.some(
          (s) =>
            s.owner_id !== currentPlayerId &&
            s.location_type === 'star' &&
            s.location_id === starId &&
            s.is_blockading
        )
      )
    )
  );

  /**
   * Compute ETA in turns from the origin (ship location or deployment source star) to a destination star.
   * Returns null if not in target selection mode or origin/dest unknown.
   */
  function etaToStar(destStarId: number): number | null {
    if (!originStar) return null;
    const destStar = starsById[destStarId];
    if (!destStar) return null;
    const dist = starDistance(originStar, destStar);
    if (dist === 0) return 0;
    return Math.ceil(dist / (ftlSpeed ?? 0.01));
  }

  // ── Pan / zoom ────────────────────────────────────────────────────────────

  const mapViewKey = 'mooo_map_view';

  /** Restore persisted viewBox from localStorage or use defaults. */
  function loadViewState(): { vx: number; vy: number; vw: number } {
    try {
      const raw = localStorage.getItem(mapViewKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          typeof parsed.vx === 'number' &&
          typeof parsed.vy === 'number' &&
          typeof parsed.vw === 'number'
        ) {
          return {
            vx: Math.max(0, Math.min(GALAXY_SIZE, parsed.vx)),
            vy: Math.max(0, Math.min(GALAXY_SIZE, parsed.vy)),
            vw: Math.max(MIN_VW, Math.min(MAX_VW, parsed.vw)),
          };
        }
      }
    } catch {
      /* ignore */
    }
    return { vx: 0, vy: 0, vw: MAX_VW };
  }

  /** Persist viewBox to localStorage. */
  function saveViewState(vx_: number, vy_: number, vw_: number) {
    try {
      localStorage.setItem(mapViewKey, JSON.stringify({ vx: vx_, vy: vy_, vw: vw_ }));
    } catch {
      /* ignore */
    }
  }

  // viewBox state: origin (vx, vy) and viewport width (vw) in SVG-space units.
  // vh is derived from vw and the actual rendered aspect ratio of the SVG element.
  const savedView = loadViewState();
  let vx = $state(savedView.vx),
    vy = $state(savedView.vy),
    vw = $state(savedView.vw);

  // Persist whenever the view changes
  $effect(() => {
    saveViewState(vx, vy, vw);
  });

  // Track the rendered size of the SVG element so we can derive vh
  let svgWidth = $state(0);
  let svgHeight = $state(0);

  const vh = $derived(deriveVh(vw, svgWidth, svgHeight));
  const viewBox = $derived(`${vx} ${vy} ${vw} ${vh}`);

  // Drag state
  let dragging = $state(false);
  let dragPending = false; // pointer down but not yet committed to drag
  let pendingPointerId = -1;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartState = { vx: 0, vy: 0, vw: MAX_VW };
  const DRAG_THRESHOLD = 4; // pixels of movement before committing to a drag

  // Pinch zoom state
  let pinchActive = false;
  let pinchPointerIds = new Set<number>();
  let pinchPointerPositions = new Map<number, { x: number; y: number }>();
  let pinchStartDist = 0;
  let pinchStartVw = MAX_VW;
  let pinchCenterSvg = { x: 0, y: 0 };

  let svgEl: SVGSVGElement; // oxlint-disable-line no-unassigned-vars — assigned via Svelte bind:this

  onMount(() => {
    const ro = new ResizeObserver(([entry]) => {
      svgWidth = entry.contentRect.width;
      svgHeight = entry.contentRect.height;
    });
    ro.observe(svgEl);
    return () => ro.disconnect();
  });

  /** Calculate distance between two points. */
  function pointerDistance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /** Calculate the center point between two pointers. */
  function pointerCenter(
    p1: { x: number; y: number },
    p2: { x: number; y: number }
  ): { x: number; y: number } {
    return {
      x: (p1.x + p2.x) / 2,
      y: (p1.y + p2.y) / 2,
    };
  }

  /**
   * Start a potential drag gesture or begin pinch zoom from pointer-down.
   *
   * @param e - Pointer event from SVG map.
   * @returns {void}.
   */
  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 && e.pointerType !== 'touch') return;

    const rect = svgEl.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const pos = { x: px, y: py };

    pinchPointerPositions.set(e.pointerId, pos);

    if (pinchPointerIds.size === 1) {
      // Second finger down — start pinch
      const firstId = [...pinchPointerIds][0];
      const firstPos = pinchPointerPositions.get(firstId)!;
      pinchStartDist = pointerDistance(firstPos, pos);
      pinchStartVw = vw;
      const center = pointerCenter(firstPos, pos);
      pinchCenterSvg = pixelToSvg({ vx, vy, vw }, center.x, center.y, svgWidth, svgHeight);
      pinchActive = true;
      pinchPointerIds.add(e.pointerId);
      dragging = false;
      dragPending = false;
      return;
    }

    dragPending = true;
    pendingPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartState = { vx, vy, vw };
    pinchPointerIds.add(e.pointerId);
  }

  /**
   * Update map panning while dragging or pinch zoom.
   *
   * @param e - Pointer move event from SVG map.
   * @returns {void}.
   */
  function onPointerMove(e: PointerEvent) {
    const rect = svgEl.getBoundingClientRect();
    pinchPointerPositions.set(e.pointerId, { x: e.clientX - rect.left, y: e.clientY - rect.top });

    if (pinchActive && pinchPointerIds.size === 2) {
      // Pinch zoom — log-based, screen-size normalized
      const ids = [...pinchPointerIds];
      const p1 = pinchPointerPositions.get(ids[0])!;
      const p2 = pinchPointerPositions.get(ids[1])!;
      const currentDist = pointerDistance(p1, p2);
      const logDelta = Math.log(pinchStartDist / currentDist);
      const dampedFactor = Math.exp((logDelta * 200) / svgWidth);
      const next = applyZoom(
        { vx, vy, vw },
        dampedFactor,
        pinchCenterSvg.x,
        pinchCenterSvg.y,
        svgWidth,
        svgHeight
      );
      vx = next.vx;
      vy = next.vy;
      vw = next.vw;
      pinchStartDist = currentDist;
      return;
    }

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
   * Handle pointer release — may transition between drag and pinch state.
   *
   * @param e - Pointer event from SVG map.
   * @returns {void}.
   */
  function onPointerUp(e: PointerEvent) {
    pinchPointerIds.delete(e.pointerId);
    pinchPointerPositions.delete(e.pointerId);

    if (pinchActive && pinchPointerIds.size <= 1) {
      pinchActive = false;
      if (pinchPointerIds.size === 1) {
        const remainingId = [...pinchPointerIds][0];
        const remainingPos = pinchPointerPositions.get(remainingId)!;
        const rect = svgEl.getBoundingClientRect();
        dragPending = true;
        pendingPointerId = remainingId;
        dragging = false;
        dragStartX = remainingPos.x + rect.left;
        dragStartY = remainingPos.y + rect.top;
        dragStartState = { vx, vy, vw };
      } else {
        dragging = false;
        dragPending = false;
      }
    } else if (!pinchActive) {
      dragging = false;
      dragPending = false;
    }
  }

  /**
   * Handle keyboard events on the map (ESC to cancel move mode).
   *
   * @param e - Keyboard event from SVG map.
   * @returns {void}.
   */
  function handleMapKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && targetSelectionMode) {
      e.preventDefault();
      if (movingShipId != null) onmovecancel?.();
      if (deploymentSourceStarId != null) ondeploycancel?.();
    }
  }

  /**
   * Cancel move mode when the player clicks empty space on the map.
   *
   * @param e - Click event from the map background.
   * @returns {void}.
   */
  function handleBackgroundClick(_e: MouseEvent | KeyboardEvent) {
    if (!dragging && targetSelectionMode) {
      if (movingShipId != null) onmovecancel?.();
      if (deploymentSourceStarId != null) ondeploycancel?.();
    }
  }

  /** Track active long-press timer for star selection. */
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  const LONG_PRESS_MS = 400;

  /** Fired on pointer-down on a star to start the long-press timer. */
  function startLongPress(starId: number) {
    if (longPressTimer !== null) clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      onstarselect?.(starId);
    }, LONG_PRESS_MS);
  }

  /** Fired on pointer-up/leave to cancel the long-press timer. */
  function cancelLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  // Double-tap tracking for touch devices
  let lastTapTime: number = 0;
  let lastTapStarId: number | null = null;
  const DOUBLE_TAP_MS = 350;
  let singleTapTimer: ReturnType<typeof setTimeout> | null = null;
  let touchHandled = false;

  /**
   * Handle touch tap on a star with double-tap detection.
   * A double-tap on the same star fires onstarselect (switch to sidebar).
   * A single tap fires onselectstar after a short delay to allow for double-tap.
   */
  function handleTouchTap(e: PointerEvent, starId: number) {
    if (singleTapTimer !== null) {
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
    }

    const now = Date.now();
    if (now - lastTapTime < DOUBLE_TAP_MS && lastTapStarId === starId) {
      onstarselect?.(starId);
      lastTapTime = 0;
      lastTapStarId = null;
      touchHandled = true;
      return;
    }

    lastTapTime = now;
    lastTapStarId = starId;
    touchHandled = true;
    singleTapTimer = setTimeout(() => {
      singleTapTimer = null;
      lastTapTime = 0;
      lastTapStarId = null;
      touchHandled = false;
      handleStarClick(starId);
    }, DOUBLE_TAP_MS);
  }

  /** Cancel pending single-tap timer (e.g. on pointer leave). */
  function cancelSingleTap() {
    if (singleTapTimer !== null) {
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
    }
    touchHandled = false;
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
    const cursor = pixelToSvg(
      { vx, vy, vw },
      e.clientX - rect.left,
      e.clientY - rect.top,
      svgWidth,
      svgHeight
    );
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
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerUp}
    onkeydown={handleMapKeydown}
    onwheel={onWheel}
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
        onclick={handleBackgroundClick}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            handleBackgroundClick(e as any);
          }
        }}
        role="button"
        tabindex="0"
      />
    {/if}

    <!-- Range circles: rendered below star groups so they appear behind stars -->
    <!-- Skipped when range >= 1.42 (galaxy diagonal) to avoid rendering huge circles that freeze the browser -->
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

    <!-- Transit route lines: one per group (same origin+dest) -->
    {#each ownTransitGroups as group}
      {@const firstShip = group.ships[0]}
      {@const originStar = starsById[firstShip.location_id]}
      {@const destStar = firstShip.dest_star_id != null ? starsById[firstShip.dest_star_id] : null}
      {@const lineOx = firstShip.origin_x ?? originStar?.x ?? 0}
      {@const lineOy = firstShip.origin_y ?? originStar?.y ?? 0}
      {#if destStar}
        <line
          x1={lineOx * 1000}
          y1={lineOy * 1000}
          x2={destStar.x * 1000}
          y2={destStar.y * 1000}
          stroke="#00ffcc"
          stroke-width="0.8"
          stroke-dasharray="4 3"
          opacity="0.45"
        />
      {/if}
    {/each}
    {#each detectedTransitGroups as group}
      {@const firstShip = group.ships[0]}
      {@const originStar = starsById[firstShip.location_id]}
      {@const destStar = firstShip.dest_star_id != null ? starsById[firstShip.dest_star_id] : null}
      {@const lineOx = firstShip.origin_x ?? originStar?.x ?? 0}
      {@const lineOy = firstShip.origin_y ?? originStar?.y ?? 0}
      {#if destStar}
        <line
          x1={lineOx * 1000}
          y1={lineOy * 1000}
          x2={destStar.x * 1000}
          y2={destStar.y * 1000}
          stroke={playerColors[firstShip.owner_id] ?? '#ff8800'}
          stroke-width="0.8"
          stroke-dasharray="4 3"
          opacity="0.4"
        />
      {/if}
    {/each}

    <!-- Deployment route lines: one per star with active deployment target -->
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
      {@const rawOwners = starOwnerColors(planets, playerColors)}
      {@const owners = recountStarOwners(rawOwners, planets)}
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
        hoveredDestStarId === star.id && isDestination && inRange ? etaToStar(star.id) : null}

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
          if (!touchHandled) handleStarClick(star.id);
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
        onkeydown={(event) => handleStarKeydown(event, star.id)}
        onpointerdown={(e) => {
          if (e.button === 0) {
            if (e.pointerType === 'touch' && window.innerWidth <= 900) {
              e.preventDefault();
              handleTouchTap(e, star.id);
            } else startLongPress(star.id);
          }
        }}
        onpointerup={(e) => {
          if (e.button === 0) {
            if (e.pointerType === 'touch') e.preventDefault();
            else cancelLongPress();
          }
        }}
        onmouseleave={() => {
          if (hoveredDestStarId === star.id) {
            hoveredDestStarId = null;
            onhoverdeststar?.(null);
          }
          cancelLongPress();
          cancelSingleTap();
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
          <!-- Origin ring: solid yellow circle showing origin location -->
          <circle {cx} {cy} r="12" fill="none" stroke="#d29922" stroke-width="1.5" opacity="0.9" />
        {/if}

        {#if hasOwned}
          {#if owners.length === 1}
            <!-- Single owner: coloured transparent circle -->
            <circle {cx} {cy} r="10" fill={owners[0].color} opacity="0.25" />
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
          <!-- Multiple owners: split name characters proportionally by planet count -->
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

        <!-- Ship presence indicators: per-category icons offset below the star -->
        {#each ownCategoriesAtStar as [catKey, catGroup]}
          {@const firstCatShip = catGroup.ships[0]}
          {@const allShipsAtStar = ownShipsAllByStar[star.id] ?? []}
          {@const firstShipAtStar = ownShipsFirstByStar[star.id]}
          {@const stranded =
            firstShipAtStar &&
            firstShipAtStar.location_type === 'star' &&
            !reachableStarIds?.has(firstShipAtStar.location_id)}
          {@const shipColor = stranded ? '#ffaa00' : '#00ffcc'}
          {@const presentCats = ownCategoriesSetByStar[star.id] ?? new Set<ShipCategory>()}
          {@const iconIndex = computeCategoryOffset(catGroup.category, presentCats) - 1}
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
            {@render shipShape(catX, catY, catGroup.category, shipColor, 0.9)}
          </g>
          {#if catGroup.ships.length > 1}
            <text
              x={catX + 6}
              y={catY}
              dominant-baseline="middle"
              font-size="7"
              font-family="monospace"
              fill={shipColor}>{catGroup.ships.length}</text
            >
          {/if}
        {/each}
        {#each detectedOwnersAtStar as [key, group] (key)}
          {@const firstDetShip = group.ships[0]}
          {@const detCatsSet =
            detectedCategoriesSetByStarOwner[key.substring(0, key.lastIndexOf('_'))] ??
            new Set<ShipCategory>()}
          {@const detCatIdx =
            computeCategoryOffset(
              (group as DetectedShipGroup & { category: ShipCategory }).category,
              detCatsSet
            ) - 1}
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
            {@render shipShape(
              detX,
              detY,
              (group as DetectedShipGroup & { category: ShipCategory }).category,
              group.color,
              0.7
            )}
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
          <!-- Spotted enemy ship: dim grey cross (generic) -->
          {@const sX = cx + 10}
          {@const sY = cy + 14}
          {@render spottedIcon(sX, sY, '#888888', 0.5)}
        {/each}
      </g>
    {/each}

    <!-- Transit ship icons: one per group of ships traveling together -->
    {#each ownTransitGroups as group}
      {@const firstShip = group.ships[0]}
      {@const pos = transitPos(firstShip)}
      {#if pos}
        <g
          style="cursor: pointer"
          role="button"
          tabindex="0"
          aria-label="Select transit ship {firstShip.name}"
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
            const originStar = starsById[firstShip.location_id];
            const destStar =
              firstShip.dest_star_id != null ? starsById[firstShip.dest_star_id] : null;
            const eta =
              originStar && destStar
                ? estimateEtaTurns(firstShip, originStar, destStar, ftlSpeed)
                : null;
            showShipTooltip(
              e as MouseEvent,
              group.ships.map((s) => s.name),
              eta ?? null
            );
          }}
          onmouseleave={hideShipTooltip}
        >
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
      {#if pos}
        {@const dColor = playerColors[firstShip.owner_id] ?? '#ff8800'}
        <g
          style="cursor: pointer"
          role="button"
          tabindex="0"
          aria-label="View detected enemy ship {firstShip.name}"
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
              eta
            );
          }}
          onmouseleave={hideShipTooltip}
        >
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
