<script lang="ts">
  // ── Imports ──────────────────────────────────────────────────────────────────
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
    battles,
    gameOver,
    victoryType,
    winner,
    currentPlayerId,
    selectPlanet,
    getSelectedPlanetForStar,
    queueStarUpdate,
    queuePlanetUpdate,
    pendingPlanetUpdates,
    replayStore,
    ownShips,
    turn,
    detectedShips,
    spottedShips,
    fleets,
    diplomaticStates as diplomaticStatesStore,
    tradeIncomeByPlanet,
    treatyBreakEvents as treatyBreakEventsStore,
    pendingTreatyOffers as pendingTreatyOffersStore,
    treatyOfferResolution as treatyOfferResolutionStore,
  } from './stores/gameStore.js';
  import { activeShipMove, clearShipMove } from './stores/shipMoveState.js';
  import GameMap from './lib/GameMap.svelte';
  import DetectedShipWrapper from './lib/DetectedShipWrapper.svelte';
  import DetectedShipModal from './lib/DetectedShipModal.svelte';
  import BattleModals from './lib/BattleModals.svelte';
  import PlayersModal from './lib/PlayersModal.svelte';
  import Toast from './lib/Toast.svelte';
  import ResearchModal from './lib/ResearchModal.svelte';
  import VictoryScreen from './lib/VictoryScreen.svelte';
  import TechTreeModal from './lib/TechTreeModal.svelte';
  import PlanetsModal from './lib/PlanetsModal.svelte';
  import ShipListModal from './lib/ShipsModal.svelte';
  import FinancesModal from './lib/FinancesModal.svelte';
  import ReplayOverlay from './lib/ReplayOverlay.svelte';
  import AppHeader from './lib/AppHeader.svelte';
  import SettingsModal from './lib/SettingsModal.svelte';
  import WasteModal from './lib/WasteModal.svelte';
  import DiplomacyModal from './lib/DiplomacyModal.svelte';
  import TreatyBreakToast from './lib/TreatyBreakToast.svelte';
  import TreatyOfferModal from './lib/TreatyOfferModal.svelte';
  import ShipPickerMenu from './lib/ShipPickerMenu.svelte';
  import InterceptModal from './lib/InterceptModal.svelte';
  import ConfirmHost from './lib/ConfirmHost.svelte';
  import GovernorTutorial from './lib/GovernorTutorial.svelte';
  import { hasSeenGovernorTutorial } from './lib/governorTutorial.js';
  import StarSidebar from './lib/StarSidebar.svelte';
  import {
    computeExploredStarIds,
    computeStarPlanets,
    computeSidebarStar,
    computeOwnedStarIds,
    computeReachableStarIdsForPlayer,
    computeNearestOwnedDistStr,
  } from './lib/starSystem.js';
  import {
    computeColonyShipAtStar,
    computeColonyPodShipsAtStar,
    computeTroopPodShipsAtStar,
    computeEnemyCombatPlanetIds,
    computePlayerColors,
  } from './lib/lookups.js';
  import {
    computeCreditsIncomePerTurn,
    computeTradeGoodsIncome,
    computeEmergencyFundingPpByStarMap,
    computeLiveResearchBreakdown,
    computeIsColonizable,
  } from './lib/economy.js';
  import { computeInterceptTargets, computeSelectedTroopCountFn } from './lib/combat.js';
  import {
    buildEffectivePlanetAllocations,
    governedPlanetIdsFromAllocations,
    slidersMapFromAllocations,
  } from './lib/effectiveAllocations.js';
  import * as movementActions from './lib/app/movementActions.js';
  import * as wasteActions from './lib/app/wasteActions.js';
  import * as navActions from './lib/app/navActions.js';
  import * as colonizationActions from './lib/app/colonizationActions.js';
  import { ensureDifficultySelectionsLogic, ensureSpeciesSelectionsLogic } from './lib/settings.js';
  import {
    computeFleetTroops,
    designHasFTL,
    estimateEtaTurns,
    parseReplayFile,
  } from '@mooo/shared';
  import type {
    PlanetWithStats,
    Ship,
    TechCategory,
    BattleResult,
    BattleReport,
    Player,
    PlayerPublic,
    Fleet,
  } from '@mooo/shared';
  import type { WasteWarning, ShipMenuEntry } from '@mooo/shared';
  import type { SliderKey } from '@mooo/shared';
  import { api } from './api/client.js';

  // ── Constants ────────────────────────────────────────────────────────────────
  const MIN_PLAYERS = 2;
  const MAX_COMBAT_PLAYERS = 8;
  const MAX_STARS = 200;
  const MIN_STARS_PER_PLAYER = 5;
  const sidebarScrollKeyPrefix = 'mooo_sidebar_scroll:';

  // ── Reactive State ───────────────────────────────────────────────────────────
  let loading = $state(false);
  let error = $state('');
  let selectedStar = $state<number | null>(null);
  let selectedPlanetId = $state<number | null>(null);
  let mapCenterRequest = $state<{ starId: number } | null>(null);

  // Modal visibility
  let settingsOpen = $state(false);
  let planetsOpen = $state(false);
  let showPlanetList = $state(false);
  let shipsListOpen = $state(false);
  let financesOpen = $state(false);
  let playersModalOpen = $state(false);
  let researchOpen = $state(false);
  let wasteModalOpen = $state(false);
  let battlesListOpen = $state(false);
  let menuOpen = $state(false);

  // Modal state
  let diplomacyModalOpponent = $state<import('@mooo/shared').PlayerPublic | null>(null);
  let diplomacyModalTreatyBreak = $state<import('@mooo/shared').TreatyBreakEvent | null>(null);
  let resolvingTreatyOffer = $state(false);
  let selectedBattle = $state<BattleReport | null>(null);
  let selectedEnemyShip = $state<Ship | null>(null);
  let selectedTransitShipId = $state<number | null>(null);
  const selectedTransitShip = $derived(
    $ownShips.find((s) => s.id === selectedTransitShipId && s.location_type === 'transit') ?? null
  );
  let techTreeCategory = $state<TechCategory | null>(null);
  let victoryDismissed = $state(false);
  let governorTutorialOpen = $state(false);
  let tutorialForcePlayersFocus = $state(false);
  let tutorialPrevSelection = $state<{
    star: number | null;
    planet: number | null;
  } | null>(null);

  // Navigation & focus
  let systemFocusSaving = $state(false);
  let empireFocusSaving = $state(false);
  let activeTab = $state<'map' | 'sidebar'>('map');

  // Galaxy settings
  let settingsNumStars = $state(60);
  let settingsNumPlayers = $state(8);
  let settingsGalaxyAge = $state('average');
  let settingsAvgPlanets = $state(5);
  let settingsAdvancedEmpire = $state(false);
  let settingsAutoFixEcology = $state(
    (() => {
      try {
        const v = localStorage.getItem('mooo_auto_fix_ecology');
        if (v === '1' || v === 'true') return true;
        if (v === '0' || v === 'false') return false;
      } catch {
        /* ignore */
      }
      return true;
    })()
  );
  let selectedSpecies = $state<string[]>([]);
  let selectedDifficulties = $state<import('@mooo/shared').PlayerControlOption[]>([]);

  // Ship movement & deployment
  const movingShipId = $derived($activeShipMove?.shipId ?? null);
  let hoverDestStar = $state<number | null>(null);
  let deploymentSourceStarId = $state<number | null>(null);
  let changeAllForStarId = $state<number | null>(null);
  let selectedShipId = $state<number | null>(null);
  let shipPickerMenu = $state<{ ships: ShipMenuEntry[]; x: number; y: number } | null>(null);

  // Interception
  let interceptingShipId = $state<number | null>(null);
  let interceptTargetShipId = $state<number | null>(null);

  // Waste warnings
  let wasteWarnings = $state<WasteWarning[]>([]);
  let wasteHighlightCat = $state<TechCategory | null>(null);

  // Slider state
  let livePlanetSliders = $state<Record<number, Record<SliderKey, number>>>({});

  // Colonization counts
  let landPodCounts = $state<Record<number, number>>({});
  let invadeCounts = $state<Record<number, number>>({});

  // DOM refs
  let sidebarEl: HTMLElement | null = $state(null);
  let replayFileInput: HTMLInputElement | undefined; // oxlint-disable-line no-unassigned-vars — assigned via Svelte bind:this

  // Turn tracking
  let prevTurn = $state(0);

  // Signature of the research-completion toasts already handled (auto-open / battle close)
  let lastToastSignature = '';

  // ── Derived State ────────────────────────────────────────────────────────────
  const diplomacyModalState = $derived.by(() => {
    const opp = diplomacyModalOpponent;
    if (!opp) return null;
    return (
      $diplomaticStatesStore.find(
        (d: import('@mooo/shared').DiplomaticState) => d.opponentId === opp.id
      ) ?? null
    );
  });

  const pendingTreatyOffer = $derived($pendingTreatyOffersStore[0] ?? null);

  const blockingModalForTutorial = $derived(
    settingsOpen ||
      planetsOpen ||
      shipsListOpen ||
      financesOpen ||
      playersModalOpen ||
      researchOpen ||
      wasteModalOpen ||
      battlesListOpen ||
      menuOpen ||
      diplomacyModalOpponent !== null ||
      selectedBattle !== null ||
      selectedEnemyShip !== null ||
      selectedTransitShipId !== null ||
      interceptingShipId !== null ||
      pendingTreatyOffer !== null
  );

  $effect(() => {
    if (loading || governorTutorialOpen) return;
    if (blockingModalForTutorial) return;
    const player = $currentPlayerData;
    if (!player || (player.governors_enabled ?? 0) <= 0) return;
    if (hasSeenGovernorTutorial()) return;
    tutorialPrevSelection = { star: selectedStar, planet: selectedPlanetId };
    governorTutorialOpen = true;
  });

  function ensureTutorialSidebar() {
    navActions.selectHomeworld(session);
    activeTab = 'sidebar';
  }

  function setTutorialPlayersOpen(open: boolean) {
    tutorialForcePlayersFocus = open;
    playersModalOpen = open;
  }

  function finishGovernorTutorial() {
    governorTutorialOpen = false;
    tutorialForcePlayersFocus = false;
    const previous = tutorialPrevSelection;
    tutorialPrevSelection = null;
    if (previous?.star != null) {
      navActions.handleSelectStar(session, previous.star);
      if (previous.planet != null) {
        const planet =
          $ownedPlanets.find((p) => p.id === previous.planet) ??
          $exploredPlanets.find((p) => p.id === previous.planet);
        if (planet) navActions.handleSelectPlanet(session, planet);
      }
    }
  }

  async function handleResolveTreatyOffer(
    offerId: number,
    action: 'accept' | 'decline' | 'acknowledge' | 'counter',
    counter?: import('@mooo/shared').CounterTreatyOffer
  ) {
    if (resolvingTreatyOffer) return;
    resolvingTreatyOffer = true;
    error = '';
    try {
      await gameStore.resolveTreatyOffer($currentPlayerId, offerId, action, counter);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      resolvingTreatyOffer = false;
    }
  }

  // Set of star ids that have at least one explored or owned planet
  const exploredStarIds = $derived(computeExploredStarIds($ownedPlanets, $exploredPlanets));

  // Planets in the currently selected star system
  const starPlanets = $derived(computeStarPlanets(selectedStar, $ownedPlanets, $exploredPlanets));

  // Effective star for sidebar: hovered dest in move mode, otherwise selected star
  const sidebarStar = $derived(
    computeSidebarStar(movingShipId, deploymentSourceStarId, hoverDestStar, selectedStar)
  );

  const sidebarStarData = $derived(
    sidebarStar !== null ? ($stars.find((s) => s.id === sidebarStar) ?? null) : null
  );

  const sidebarStarPlanets = $derived(
    computeStarPlanets(sidebarStar, $ownedPlanets, $exploredPlanets)
  );

  // Selected star object
  const selectedStarData = $derived(
    selectedStar !== null ? ($stars.find((s) => s.id === selectedStar) ?? null) : null
  );

  // Owned star ids (where current player has at least one planet)
  const ownedStarIds = $derived(computeOwnedStarIds($ownedPlanets));

  // Star IDs reachable from player territory for stranded ship detection
  const reachableStarIds = $derived.by(() => {
    const maxRange = $currentPlayerData?.max_ship_range ?? 0;
    return computeReachableStarIdsForPlayer(
      $stars,
      ownedStarIds,
      maxRange,
      $detectedShips,
      $currentPlayerId,
      $gameConfig.shipComponents
    );
  });

  /** Whether the current player owns at least one planet in the sidebar star system. */
  const sidebarStarIsOwned = $derived(
    sidebarStarData !== null && ownedStarIds.has(sidebarStarData.id)
  );

  // Distance to nearest owned star system, in kpc. Null if selected star IS owned by current player.
  const nearestOwnedDistStr = $derived(
    computeNearestOwnedDistStr(selectedStarData, ownedStarIds, $stars, $gameConfig.galaxyScale)
  );

  // Always the live/fresh planet object from the store — auto-updates after end turn
  const selectedPlanet = $derived(
    selectedPlanetId !== null ? (starPlanets.find((p) => p.id === selectedPlanetId) ?? null) : null
  );

  /**
   * The first own colony ship present at the selected star (or null).
   * Used to show the Colonize button on unowned planets.
   */
  const colonyShipAtStar = $derived(
    computeColonyShipAtStar(selectedStar, $ownedPlanets, $exploredPlanets, $ownShips)
  );

  /** Whether the selected planet's environment is colonizable by the current player */
  const isColonizable = $derived(computeIsColonizable(selectedPlanet, $currentPlayerData));

  /** Colony pod ships at the selected star owned by the current player. */
  const colonyPodShipsAtStar = $derived(
    computeColonyPodShipsAtStar(
      selectedStar,
      $ownedPlanets,
      $exploredPlanets,
      $ownShips,
      $gameConfig.shipDesigns,
      $gameConfig.shipComponents
    )
  );

  /** Troop pod ships at the selected star owned by the current player. */
  const troopPodShipsAtStar = $derived(
    computeTroopPodShipsAtStar(
      selectedStar,
      $ownedPlanets,
      $exploredPlanets,
      $ownShips,
      $gameConfig.shipDesigns
    )
  );

  /** Troop ships already orbiting the currently selected planet. */
  const troopPodShipsOnSelectedPlanet = $derived(
    (() => {
      if (selectedPlanet === null || troopPodShipsAtStar.length === 0) return [];
      return troopPodShipsAtStar.filter(
        (s) =>
          s.location_type === 'planet' &&
          s.location_id === selectedPlanet.id &&
          (s.troops == null || s.troops > 0)
      );
    })()
  );

  /** Troop ships at the star but not yet orbiting any planet. */
  const troopPodShipsNotOnSelectedPlanet = $derived(
    (() => {
      if (selectedPlanet === null) return [];
      return troopPodShipsAtStar.filter(
        (s) => s.location_type !== 'planet' && (s.troops == null || s.troops > 0)
      );
    })()
  );

  /** Total troop count across all troop pod ships at the selected star. */
  const selectedStarTroopCount = $derived(
    computeFleetTroops(troopPodShipsAtStar, $gameConfig.shipComponents)
  );

  /** Set of planet IDs whose star systems contain opponent combat ships (blocks invasion). */
  const enemyCombatPlanetIds = $derived(
    computeEnemyCombatPlanetIds(
      $ownedPlanets,
      $exploredPlanets,
      $detectedShips,
      $gameConfig.shipComponents,
      $ownShips,
      $currentPlayerId,
      $diplomaticStatesStore
    )
  );

  /** Enemy ships in transit that are detected AND within the interceptor's detection range. */
  const interceptTargets = $derived.by(() => {
    return computeInterceptTargets(
      interceptingShipId,
      $ownShips,
      $detectedShips,
      $fleets,
      $stars,
      $currentPlayerId,
      $currentPlayerData?.detection_range ?? 0,
      $currentPlayerData?.ship_detection_range ?? 0
    );
  });

  // Effective allocation derived
  const effectivePlanetAllocations = $derived.by(() => {
    if (!$currentPlayerData) return {};
    return buildEffectivePlanetAllocations({
      planets: $ownedPlanets,
      stars: $stars,
      player: $currentPlayerData,
      planetSpecials: $gameConfig.planetSpecials,
      planetEnvironments: $gameConfig.planetEnvironments,
      planetSizes: $gameConfig.planetSizes,
      techBonuses: $gameConfig.techBonuses,
      livePlanetSliders,
      pendingPlanetUpdates: $pendingPlanetUpdates,
    });
  });
  const effectivePlanetSliders = $derived(slidersMapFromAllocations(effectivePlanetAllocations));
  const governedPlanetIds = $derived(governedPlanetIdsFromAllocations(effectivePlanetAllocations));
  const effectiveOwnedPlanets = $derived(
    $ownedPlanets.map((planet) => {
      const allocation = effectivePlanetAllocations[planet.id];
      return allocation ? { ...planet, ...allocation.sliders, focus: allocation.focus } : planet;
    })
  );

  // Economy derived
  const allPlanetsForEconomy = $derived([...effectiveOwnedPlanets, ...$exploredPlanets]);

  const tradeIncomePerTurn = $derived(
    Object.values($tradeIncomeByPlanet).reduce((sum, income) => sum + income, 0)
  );

  const creditsIncomePerTurn = $derived(
    computeCreditsIncomePerTurn(
      $currentPlayerData,
      effectiveOwnedPlanets,
      allPlanetsForEconomy,
      $ownShips,
      $gameConfig.planetSpecials,
      $gameConfig.hullSizes,
      $gameConfig.shipComponents,
      $researchState
    ) + tradeIncomePerTurn
  );

  /** Per-star PP consumed by emergency funding (from shared, matches server logic). */
  const emergencyFundingPpByStar = $derived(
    computeEmergencyFundingPpByStarMap(
      $currentPlayerData,
      creditsIncomePerTurn,
      effectiveOwnedPlanets,
      $gameConfig.planetSpecials,
      $researchState
    )
  );

  /** Credits per turn from trade goods across owned stars. */
  const tradeGoodsIncomePerTurn = $derived(
    computeTradeGoodsIncome(
      $currentPlayerData,
      effectiveOwnedPlanets,
      $ownShips,
      $gameConfig.shipBuildQueues,
      $gameConfig.planetSpecials,
      $gameConfig.hullSizes,
      $gameConfig.shipComponents,
      $researchState,
      emergencyFundingPpByStar
    )
  );

  /** Net income accounting for active tribute payments where we are the payer, including trade goods. */
  const effectiveCreditsIncome = $derived.by(() => {
    const tributeOutgoing = $diplomaticStatesStore
      .filter(
        (d: import('@mooo/shared').DiplomaticState) =>
          d.activeTribute?.payerId === $currentPlayerData?.id
      )
      .reduce(
        (sum: number, d: import('@mooo/shared').DiplomaticState) =>
          sum + (d.activeTribute?.amountPerTurn ?? 0),
        0
      );
    return creditsIncomePerTurn + tradeGoodsIncomePerTurn - tributeOutgoing;
  });

  /** Live research output incorporating manual and governor allocations */
  const liveResearchBreakdown = $derived(
    computeLiveResearchBreakdown(
      $currentPlayerData,
      $ownedPlanets,
      effectivePlanetSliders,
      $gameConfig.planetSpecials,
      $researchState
    )
  );
  const liveResearchPerTurn = $derived(liveResearchBreakdown.total);

  /** Map player id -> empire color */
  const playerColors = $derived(computePlayerColors($currentPlayerData, $opponents));

  // ── Session Object ───────────────────────────────────────────────────────────

  const session = {
    // Shared mutable UI state
    get selectedStar() {
      return selectedStar;
    },
    set selectedStar(v) {
      selectedStar = v;
    },
    get selectedPlanetId() {
      return selectedPlanetId;
    },
    set selectedPlanetId(v) {
      selectedPlanetId = v;
    },
    get sidebarEl() {
      return sidebarEl;
    },
    set sidebarEl(v) {
      sidebarEl = v;
    },
    get systemFocusSaving() {
      return systemFocusSaving;
    },
    set systemFocusSaving(v) {
      systemFocusSaving = v;
    },
    get empireFocusSaving() {
      return empireFocusSaving;
    },
    set empireFocusSaving(v) {
      empireFocusSaving = v;
    },
    get deploymentSourceStarId() {
      return deploymentSourceStarId;
    },
    set deploymentSourceStarId(v) {
      deploymentSourceStarId = v;
    },
    get changeAllForStarId() {
      return changeAllForStarId;
    },
    set changeAllForStarId(v) {
      changeAllForStarId = v;
    },
    get hoverDestStar() {
      return hoverDestStar;
    },
    set hoverDestStar(v) {
      hoverDestStar = v;
    },
    get activeTab() {
      return activeTab;
    },
    set activeTab(v) {
      activeTab = v;
      if (v === 'map') showPlanetList = false;
    },
    get shipPickerMenu() {
      return shipPickerMenu;
    },
    set shipPickerMenu(v) {
      shipPickerMenu = v;
    },
    get interceptingShipId() {
      return interceptingShipId;
    },
    set interceptingShipId(v) {
      interceptingShipId = v;
    },
    get interceptTargetShipId() {
      return interceptTargetShipId;
    },
    set interceptTargetShipId(v) {
      interceptTargetShipId = v;
    },
    get loading() {
      return loading;
    },
    set loading(v) {
      loading = v;
    },
    get error() {
      return error;
    },
    set error(v) {
      error = v;
    },
    get wasteWarnings() {
      return wasteWarnings;
    },
    set wasteWarnings(v) {
      wasteWarnings = v;
    },
    get wasteModalOpen() {
      return wasteModalOpen;
    },
    set wasteModalOpen(v) {
      wasteModalOpen = v;
    },
    get wasteHighlightCat() {
      return wasteHighlightCat;
    },
    set wasteHighlightCat(v) {
      wasteHighlightCat = v;
    },
    get livePlanetSliders() {
      return livePlanetSliders;
    },
    set livePlanetSliders(v) {
      livePlanetSliders = v;
    },
    get planetAllocations() {
      return effectivePlanetAllocations;
    },
    get governedPlanetIds() {
      return governedPlanetIds;
    },
    get researchOpen() {
      return researchOpen;
    },
    set researchOpen(v) {
      researchOpen = v;
    },
    get landPodCounts() {
      return landPodCounts;
    },
    set landPodCounts(v) {
      landPodCounts = v;
    },
    get invadeCounts() {
      return invadeCounts;
    },
    set invadeCounts(v) {
      invadeCounts = v;
    },
    // Read-only store values
    get settingsAutoFixEcology() {
      return settingsAutoFixEcology;
    },
    get currentPlayerId() {
      return $currentPlayerId;
    },
    get currentPlayerData() {
      return $currentPlayerData;
    },
    get ownedPlanets() {
      return $ownedPlanets;
    },
    get exploredPlanets() {
      return $exploredPlanets;
    },
    get ownShips() {
      return $ownShips;
    },
    get diplomaticStatesStore() {
      return $diplomaticStatesStore;
    },
    get opponents() {
      return $opponents;
    },
    get gameConfig() {
      return $gameConfig;
    },
    get fleets() {
      return $fleets ?? [];
    },
    get detectedShips() {
      return $detectedShips;
    },
    get researchState() {
      return $researchState;
    },
    get colonyPodShipsAtStar() {
      return colonyPodShipsAtStar;
    },
    get troopPodShipsNotOnSelectedPlanet() {
      return troopPodShipsNotOnSelectedPlanet;
    },
    // Shared actions / store methods
    gameStoreLoad: gameStore.load,
    gameStoreEndTurn: gameStore.endTurn,
    queuePlanetUpdate,
    selectPlanet,
    getSelectedPlanetForStar,
    sidebarScrollKeyPrefix,
    handleSelectStar: (starId: number) => navActions.handleSelectStar(session, starId),
    handleSelectPlanet: (planet: PlanetWithStats) => navActions.handleSelectPlanet(session, planet),
    centerMapOnStar: (starId: number) => (mapCenterRequest = { starId }),
    onOpenBattle: openBattle,
  };

  // ── Derived (needs ctx) ────────────────────────────────────────────────────────────

  /** Whether the currently selected star has ship production waste warnings. */
  const shipWaste = $derived(wasteActions.shipWaste(session));

  const computedSelectedTroopCount = (planetId: number): number => {
    return computeSelectedTroopCountFn(
      planetId,
      invadeCounts,
      troopPodShipsNotOnSelectedPlanet,
      $gameConfig.shipComponents
    );
  };

  // ── Effects ──────────────────────────────────────────────────────────────────

  // Persist settingsAutoFixEcology to localStorage on change
  $effect(() => {
    try {
      localStorage.setItem('mooo_auto_fix_ecology', settingsAutoFixEcology ? '1' : '0');
    } catch {
      /* ignore */
    }
  });

  // Initialise/clamp pod count selection when colony pod availability or planets changes.
  $effect(() => {
    const max = colonyPodShipsAtStar.length;
    const current = untrack(() => landPodCounts);
    const next: Record<number, number> = {};
    if (selectedStar !== null) {
      const owned = starPlanets.filter((p) => p.owner_id === $currentPlayerId);
      for (const p of owned) {
        const existing = current[p.id] ?? 1;
        next[p.id] = Math.min(Math.max(1, existing), max > 0 ? max : 1);
      }
    }
    landPodCounts = next;
  });

  $effect(() => {
    ensureSpeciesSelections($gameConfig.species, settingsNumPlayers);
  });

  $effect(() => {
    ensureDifficultySelections(settingsNumPlayers);
  });

  $effect(() => {
    maybeAutoOpenResearch();
  });

  // Reset livePlanetSliders when the turn advances so that ship production
  // calculations use server slider values (which may have been auto-shifted).
  $effect(() => {
    if ($turn !== prevTurn) {
      prevTurn = $turn;
      livePlanetSliders = {};
      navActions.restoreSidebarScroll(session);
      const hasOwnUnread = $battles.some((b) => !b.read && !b.observed);
      if (hasOwnUnread) {
        openBattlesView();
      }
    }
  });

  $effect(() => {
    if ($activeShipMove) {
      activeTab = 'map';
      shipPickerMenu = null;
    } else {
      hoverDestStar = null;
    }
  });

  $effect(() => {
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape' && movingShipId != null && !settingsOpen && !researchOpen) {
        e.preventDefault();
        movementActions.handleMoveCancel(session);
      }
    }
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  });

  $effect(() => {
    function onClickOutside(e: MouseEvent) {
      if (menuOpen) {
        const target = e.target as Element;
        const hamburger = (target as HTMLElement).closest('.hamburger-btn');
        const menu = (target as HTMLElement).closest('.mobile-menu');
        if (!hamburger && !menu) {
          menuOpen = false;
        }
      }
    }
    window.addEventListener('click', onClickOutside);
    return () => window.removeEventListener('click', onClickOutside);
  });

  // ── Inline Functions ─────────────────────────────────────────────────────

  // Sidebar scroll
  const onSidebarScroll = () => navActions.saveSidebarScroll(session);

  // Battle management
  function openBattle(battle: BattleReport) {
    gameStore.markBattleRead(battle.dbRowId ?? 0);
    selectedBattle = battle;
    if ($battles.every((b) => b.read)) {
      battlesListOpen = false;
    }
  }

  function openPartialBattle(battle: BattleReport) {
    gameStore.markBattleRead(battle.dbRowId ?? 0);
    if ($battles.every((b) => b.read)) {
      closeBattlesList();
    }
  }

  function maybeAutoOpenResearch() {
    const signature = $toasts.map((t) => `${t.id}:${t.message}`).join('\n');
    if (!signature) {
      lastToastSignature = '';
      return;
    }
    if (signature !== lastToastSignature) {
      lastToastSignature = signature;
      researchOpen = true;
    }
  }

  function closeBattlesList() {
    battlesListOpen = false;
    if (selectedBattle === null) {
      maybeAutoOpenResearch();
    }
  }

  function closeBattle() {
    selectedBattle = null;
    if ($battles.every((b) => b.read)) {
      closeBattlesList();
    }
  }

  function openBattles() {
    if (
      $battles.length === 1 &&
      !($battles[0] as import('@mooo/shared').BattleResult).partialObservation
    ) {
      openBattle($battles[0]);
    } else {
      battlesListOpen = true;
    }
  }

  /** Open battle modals without marking any as read (used for auto-open at turn start). */
  function openBattlesView() {
    if (
      $battles.length === 1 &&
      !($battles[0] as import('@mooo/shared').BattleResult).partialObservation
    ) {
      selectedBattle = $battles[0];
    } else {
      battlesListOpen = true;
    }
  }

  // Replay
  function triggerReplayLoad() {
    replayFileInput?.click();
  }

  async function handleReplayFile(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snapshots = parseReplayFile(text);
      // First load the game state, then activate replay
      const firstPlayerId = snapshots[0]?.players?.[0]?.id ?? 1;
      settingsOpen = false;
      await gameStore.loadSnapshot(snapshots[0], firstPlayerId);
      currentPlayerId.set(firstPlayerId);
      replayStore.loadSnapshots(snapshots);
      navActions.selectHomeworld(session);
    } catch (err) {
      console.error('[replay] ERROR:', err);
      error = 'Failed to load replay: ' + (err instanceof Error ? err.message : String(err));
    }
    if (replayFileInput) replayFileInput.value = '';
  }

  // Species
  function ensureSpeciesSelections(speciesPool: string[], playerCount: number) {
    if (speciesPool.length === 0) return;
    const current = untrack(() => selectedSpecies);
    const next = ensureSpeciesSelectionsLogic(speciesPool, playerCount, current);
    selectedSpecies = next;
  }

  function setSpeciesSelection(index: number, speciesName: string) {
    const next = [...selectedSpecies];
    next[index] = speciesName;
    selectedSpecies = next;
  }

  // AI difficulty selections
  function ensureDifficultySelections(playerCount: number) {
    const current = untrack(() => selectedDifficulties);
    const next = ensureDifficultySelectionsLogic(playerCount, current);
    if (next.length !== current.length || next.some((d, i) => d !== current[i])) {
      selectedDifficulties = next;
    }
  }

  function setDifficultySelection(index: number, difficulty: string) {
    const next = [...selectedDifficulties];
    next[index] = difficulty;
    selectedDifficulties = next;
  }

  // Settings
  function toggleSettings(open: boolean) {
    settingsOpen = open;
  }

  // Galaxy creation — shared helper
  async function createGalaxy(params: {
    stars: number;
    players: number;
    speciesNames?: string[];
    difficulties?: import('@mooo/shared').PlayerControlOption[];
    galaxyAge?: string;
    avgPlanets?: number;
    mode?: 'combat_arena' | 'advanced_empire';
  }) {
    victoryDismissed = false;
    loading = true;
    error = '';
    try {
      settingsNumPlayers = params.players;
      ensureSpeciesSelections($gameConfig.species, params.players);
      ensureDifficultySelections(params.players);
      const speciesNames = params.speciesNames ?? selectedSpecies.slice(0, params.players);
      const difficulties = params.difficulties ?? selectedDifficulties.slice(0, params.players);
      await gameStore.newGalaxy(
        params.stars,
        params.players,
        $currentPlayerId,
        speciesNames.length > 0 ? speciesNames : undefined,
        params.galaxyAge,
        params.avgPlanets,
        difficulties,
        params.mode
      );
      selectedStar = null;
      selectedPlanetId = null;
      settingsOpen = false;
      navActions.selectHomeworld(session);
      try {
        localStorage.removeItem(sidebarScrollKeyPrefix + selectedStar);
      } catch {
        /* ignore */
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  async function handleNewGalaxy() {
    const clampedStars = Math.max(
      MIN_PLAYERS * MIN_STARS_PER_PLAYER,
      Math.min(MAX_STARS, Math.floor(settingsNumStars || 50))
    );
    const maxPlayers = Math.max(MIN_PLAYERS, Math.floor(clampedStars / 5));
    const players = Math.max(
      MIN_PLAYERS,
      Math.min(maxPlayers, Math.floor(settingsNumPlayers || MIN_PLAYERS))
    );
    const stars = Math.max(players * MIN_STARS_PER_PLAYER, clampedStars);
    settingsNumPlayers = players;
    settingsNumStars = stars;
    await createGalaxy({
      stars,
      players,
      galaxyAge: settingsGalaxyAge,
      avgPlanets: settingsAvgPlanets,
      mode: settingsAdvancedEmpire ? 'advanced_empire' : undefined,
    });
  }

  async function handleCombatArena() {
    const players = Math.max(
      MIN_PLAYERS,
      Math.min(MAX_COMBAT_PLAYERS, Math.floor(settingsNumPlayers || MIN_PLAYERS))
    );
    await createGalaxy({
      stars: 1,
      players,
      galaxyAge: 'average',
      avgPlanets: 1,
      mode: 'combat_arena',
    });
  }

  // Ship selection
  function handleSelectShip(shipId: number) {
    selectedShipId = shipId;
    const ship = $ownShips.find((s) => s.id === shipId);
    if (ship) {
      if (ship.location_type === 'transit') selectedTransitShipId = ship.id;
      const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
      const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
      const starId =
        ship.location_type === 'planet'
          ? (planetsById.get(ship.location_id)?.star_id ?? null)
          : ship.location_id;
      if (starId !== null) {
        navActions.handleSelectStar(session, starId);
      }
    }
  }

  function handleSelectEnemyShip(ship: Ship) {
    selectedEnemyShip = ship;
  }

  function getHighlightForPlanetFn(planetId: number): SliderKey | null {
    return wasteActions.getHighlightForPlanetFn(session, planetId);
  }

  function refreshWasteWarnings() {
    wasteActions.refreshWasteWarnings(session);
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────────

  onMount(async () => {
    // Expose test hooks for E2E tests
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__selectStar = (id: number) => {
      flushSync(() => navActions.handleSelectStar(session, id));
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__reloadGameState = async (currentPlayer: number) => {
      await gameStore.load(currentPlayer);
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__getDebugState = () => ({
      selectedStar,
      changeAllForStarId,
      deploymentSourceStarId,
      starsCount: $stars.length,
      ownedPlanetsCount: $ownedPlanets.length,
      exploredPlanetsCount: $exploredPlanets.length,
      starPlanetsCount: starPlanets.length,
      ownedPlanetStarIds: $ownedPlanets.map((p) => p.star_id),
      battlesCount: $battles.length,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__debugBattles = () => $battles;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__updateBattlesForTest = (newBattles: any[]) => {
      gameStore.updateBattles(newBattles as any);
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__openBattlesListForTest = () => {
      battlesListOpen = true;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__closeBattle = () => {
      selectedBattle = null;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__openBattlesList = () => {
      battlesListOpen = true;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__closeBattleModalForTest = () => {
      selectedBattle = null;
      battlesListOpen = false;
    };

    loading = true;
    try {
      await gameStore.load($currentPlayerId);
      ensureSpeciesSelections($gameConfig.species, settingsNumPlayers);
      ensureDifficultySelections(settingsNumPlayers);
      navActions.selectHomeworld(session);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // No players in DB yet (fresh install) — generate a new galaxy automatically.
      // Only auto-initialize for a clear not-found response, not for generic server errors.
      if (msg.includes('not found') || msg.includes('404')) {
        try {
          await gameStore.newGalaxy(50, undefined, 1, undefined);
          navActions.selectHomeworld(session);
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
</script>

<main>
  <div class="toast-container">
    {#each $toasts as toast}
      <Toast message={toast.message} />
    {/each}
    {#each $treatyBreakEventsStore as event}
      <TreatyBreakToast
        {event}
        onOpenDiplomacy={(breakerId: number) => {
          const opp = $opponents.find((o) => o.id === breakerId);
          if (opp) {
            diplomacyModalOpponent = opp;
            diplomacyModalTreatyBreak = event;
          }
        }}
      />
    {/each}
  </div>

  <AppHeader
    {loading}
    turn={$turn}
    currentPlayerData={$currentPlayerData}
    creditsIncomePerTurn={effectiveCreditsIncome}
    {empireFocusSaving}
    battles={$battles}
    {menuOpen}
    onEndTurn={() => {
      if (!pendingTreatyOffer) wasteActions.handleEndTurn(session);
    }}
    onToggleSettings={toggleSettings}
    onOpenResearch={() => (researchOpen = true)}
    onOpenPlanets={() => {
      planetsOpen = true;
      showPlanetList = true;
      activeTab = 'map';
    }}
    onOpenShips={() => (shipsListOpen = true)}
    onOpenPlayers={() => (playersModalOpen = true)}
    onOpenFinances={() => (financesOpen = true)}
    onOpenBattles={openBattles}
    onToggleMenu={() => (menuOpen = !menuOpen)}
  />

  {#if error}
    <div class="error-banner">{error}</div>
  {/if}

  {#if loading}
    <div class="loading">Loading...</div>
  {:else if $gameOver && !victoryDismissed && $winner != null}
    <VictoryScreen
      winner={$winner}
      victoryType={$victoryType}
      turn={$turn}
      currentPlayerId={$currentPlayerId}
      onDismiss={() => (victoryDismissed = true)}
      onNewGalaxy={handleNewGalaxy}
    />
  {:else}
    <div class="layout">
      <section
        class="map-section"
        class:layout-hidden={activeTab === 'sidebar'}
        class:showing-planets={planetsOpen && showPlanetList}
      >
        <div class="map-content" class:content-hidden={planetsOpen && showPlanetList}>
          <GameMap
            stars={$stars}
            ownedPlanets={$ownedPlanets}
            exploredPlanets={$exploredPlanets}
            players={[...($currentPlayerData ? [$currentPlayerData] : []), ...$opponents]}
            ownShips={$ownShips}
            detectedShips={$detectedShips}
            shipComponents={$gameConfig.shipComponents}
            spottedShips={$spottedShips}
            {movingShipId}
            {deploymentSourceStarId}
            {reachableStarIds}
            onselectstar={(id: number) => navActions.handleSelectStar(session, id)}
            onstarselect={(id) => {
              navActions.handleSelectStar(session, id);
              activeTab = 'sidebar';
            }}
            onselectship={handleSelectShip}
            onmovetostar={(destStarId: number) =>
              movementActions.handleMoveToStar(session, destStarId)}
            onmovecancel={() => movementActions.handleMoveCancel(session)}
            onrightclickships={(ships: Ship[], clientX: number, clientY: number) =>
              movementActions.handleRightClickShips(session, ships, clientX, clientY)}
            onselectenemyship={handleSelectEnemyShip}
            onhoverdeststar={(starId: number | null) =>
              movementActions.handleHoverDestStar(session, starId)}
            ondeploytostar={(destStarId: number | null) =>
              movementActions.handleDeployToStar(session, destStarId)}
            ondeploycancel={() => movementActions.handleDeploymentCancel(session)}
            ondeploymentstart={(starId: number) =>
              movementActions.handleDeploymentStart(session, starId)}
            ftlSpeed={$currentPlayerData?.ftl_speed ?? 0.01}
            maxShipRange={$currentPlayerData?.max_ship_range ?? 0.1}
            opponents={$opponents}
            speciesFtlSpeeds={$gameConfig.speciesFtlSpeeds}
            {selectedStar}
            bind:mapCenterRequest
          />
        </div>
        {#if planetsOpen && $currentPlayerData}
          <div class="map-content" class:content-hidden={!showPlanetList}>
            <PlanetsModal
              planets={[...$ownedPlanets, ...$exploredPlanets]}
              currentPlayerId={$currentPlayerId}
              currentPlayerData={$currentPlayerData}
              planetSpecials={$gameConfig.planetSpecials}
              planetEnvironments={$gameConfig.planetEnvironments}
              planetSizes={$gameConfig.planetSizes}
              techBonuses={$gameConfig.techBonuses}
              {playerColors}
              shipDesigns={$gameConfig.shipDesigns}
              shipComponents={$gameConfig.shipComponents}
              ownShips={$ownShips}
              detectedShips={$detectedShips}
              opponents={$opponents}
              stars={$stars}
              planetAllocations={effectivePlanetAllocations}
              diplomaticStates={$diplomaticStatesStore}
              onClose={() => {
                planetsOpen = false;
                showPlanetList = false;
              }}
              onSelectPlanet={(p: PlanetWithStats) => {
                navActions.handleSelectStar(session, p.star_id);
                navActions.handleSelectPlanet(session, p);
                activeTab = 'sidebar';
              }}
              onSliderChange={(planetId, sliders) => {
                livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
              }}
            />
          </div>
        {/if}
      </section>

      <aside
        class="sidebar"
        bind:this={sidebarEl}
        onscroll={onSidebarScroll}
        class:layout-hidden={activeTab === 'map'}
      >
        <StarSidebar
          {sidebarStarData}
          {sidebarStarPlanets}
          {sidebarStar}
          {sidebarStarIsOwned}
          {selectedStar}
          {selectedPlanet}
          {selectedPlanetId}
          ownedPlanets={$ownedPlanets}
          exploredPlanets={$exploredPlanets}
          {exploredStarIds}
          ownShips={$ownShips}
          detectedShips={$detectedShips}
          diplomaticStates={$diplomaticStatesStore}
          fleets={$fleets}
          currentPlayerId={$currentPlayerId}
          currentPlayerData={$currentPlayerData}
          opponents={$opponents}
          {movingShipId}
          {hoverDestStar}
          {deploymentSourceStarId}
          {changeAllForStarId}
          {nearestOwnedDistStr}
          {systemFocusSaving}
          {loading}
          {playerColors}
          stars={$stars}
          gameConfig={$gameConfig}
          livePlanetSliders={effectivePlanetSliders}
          planetAllocations={effectivePlanetAllocations}
          {selectedShipId}
          {reachableStarIds}
          {emergencyFundingPpByStar}
          {wasteWarnings}
          {shipWaste}
          {colonyShipAtStar}
          {colonyPodShipsAtStar}
          {isColonizable}
          {troopPodShipsAtStar}
          {troopPodShipsOnSelectedPlanet}
          {troopPodShipsNotOnSelectedPlanet}
          {enemyCombatPlanetIds}
          {landPodCounts}
          {invadeCounts}
          onSelectStar={(id: number) => navActions.handleSelectStar(session, id)}
          onSelectPlanet={(p: PlanetWithStats) => navActions.handleSelectPlanet(session, p)}
          onSliderChange={(planetId, sliders) => {
            livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
          }}
          onColonize={(planetId: number, shipId: number) =>
            movementActions.handleColonize(session, planetId, shipId)}
          onLandColonists={(planetId: number) =>
            colonizationActions.handleLandColonists(session, planetId)}
          onLandTroops={(p: number) => colonizationActions.handleLandTroops(session, p)}
          onMoveCancel={() => movementActions.handleMoveCancel(session)}
          onDeploymentStart={(starId: number) =>
            movementActions.handleDeploymentStart(session, starId)}
          onDeploymentCancel={() => movementActions.handleDeploymentCancel(session)}
          onChangeAllStart={(starId: number) =>
            movementActions.handleChangeAllStart(session, starId)}
          onChangeAllCancel={() => movementActions.handleDeploymentCancel(session)}
          onInterceptStart={(shipId: number) =>
            movementActions.handleInterceptStart(session, shipId)}
          onBuildComplete={refreshWasteWarnings}
          onStarRename={(starId, name) => queueStarUpdate(starId, 'name', name)}
          onPlanetRename={(planetId, name) => queuePlanetUpdate(planetId, 'name', name)}
          onLandPodCountChange={(planetId, count) => {
            landPodCounts = { ...landPodCounts, [planetId]: count };
          }}
          onInvadeCountChange={(planetId, count) => {
            invadeCounts = { ...invadeCounts, [planetId]: count };
          }}
          getHighlightForPlanet={getHighlightForPlanetFn}
          {computedSelectedTroopCount}
        />
      </aside>

      <nav class="bottom-tabs">
        <button
          class="tab-btn"
          class:active={activeTab === 'map' && !showPlanetList}
          onclick={() => {
            activeTab = 'map';
            showPlanetList = false;
          }}>Galaxy Map</button
        >
        {#if planetsOpen}
          <button
            class="tab-btn"
            class:active={activeTab === 'map' && showPlanetList}
            onclick={() => {
              activeTab = 'map';
              showPlanetList = true;
            }}>Planets</button
          >
        {/if}
        <button
          class="tab-btn"
          class:active={activeTab === 'sidebar'}
          onclick={() => (activeTab = 'sidebar')}>Star System</button
        >
      </nav>
    </div>
  {/if}

  {#if settingsOpen}
    <SettingsModal
      {loading}
      {settingsNumStars}
      {settingsNumPlayers}
      {settingsGalaxyAge}
      {settingsAvgPlanets}
      {settingsAdvancedEmpire}
      {settingsAutoFixEcology}
      species={$gameConfig.species}
      {selectedSpecies}
      {selectedDifficulties}
      minPlayers={MIN_PLAYERS}
      maxPlayers={Math.max(MIN_PLAYERS, Math.floor(settingsNumStars / 5))}
      maxStars={MAX_STARS}
      minStarsPerPlayer={MIN_STARS_PER_PLAYER}
      onClose={() => toggleSettings(false)}
      onNewGalaxy={handleNewGalaxy}
      onCombatArena={handleCombatArena}
      onReplayLoad={triggerReplayLoad}
      onNumStarsChange={(v) => (settingsNumStars = v)}
      onNumPlayersChange={(v) => (settingsNumPlayers = v)}
      onGalaxyAgeChange={(v) => (settingsGalaxyAge = v)}
      onAvgPlanetsChange={(v) => (settingsAvgPlanets = v)}
      onAdvancedEmpireChange={(v) => (settingsAdvancedEmpire = v)}
      onAutoFixEcologyChange={(v) => (settingsAutoFixEcology = v)}
      onSpeciesSelection={setSpeciesSelection}
      onDifficultySelection={setDifficultySelection}
    />
  {/if}

  {#if $replayStore && $replayStore.active}
    <ReplayOverlay />
  {/if}

  {#if playersModalOpen && $currentPlayerData}
    <PlayersModal
      player={$currentPlayerData}
      opponents={$opponents}
      diplomaticStates={$diplomaticStatesStore}
      focusDisabled={loading || empireFocusSaving}
      forceFocusOpen={tutorialForcePlayersFocus}
      onClose={() => (playersModalOpen = false)}
      onOpenDiplomacy={(opp) => {
        playersModalOpen = false;
        diplomacyModalOpponent = opp;
        diplomacyModalTreatyBreak = null;
      }}
    />
  {/if}

  {#if diplomacyModalOpponent && diplomacyModalState && $currentPlayerData}
    <DiplomacyModal
      player={$currentPlayerData}
      opponent={diplomacyModalOpponent}
      diplomaticState={diplomacyModalState}
      researchedTechs={$researchState?.visibleTechs ?? []}
      researchedTechIds={$researchState?.researchedTechIds ?? []}
      {creditsIncomePerTurn}
      totalTradeIncome={tradeIncomePerTurn}
      gameOver={$gameOver}
      treatyBreakEvent={diplomacyModalTreatyBreak}
      onClose={() => {
        diplomacyModalOpponent = null;
        diplomacyModalTreatyBreak = null;
      }}
    />
  {/if}

  {#if shipPickerMenu}
    <ShipPickerMenu
      menu={shipPickerMenu}
      ownShips={$ownShips}
      {loading}
      onClose={() => {
        shipPickerMenu = null;
        clearShipMove();
      }}
      onMoveStart={(ship) => {
        movementActions.handleMoveStart(session, ship);
        shipPickerMenu = null;
      }}
      onCombineAndMove={async (ships) => {
        shipPickerMenu = null;
        loading = true;
        error = '';
        try {
          await api.combineShips({
            currentPlayer: $currentPlayerId,
            ship_ids: ships.map((s) => s.id),
          });
          await gameStore.load($currentPlayerId);
          movementActions.handleMoveStart(session, ships[0]);
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
        } finally {
          loading = false;
        }
      }}
    />
  {/if}

  {#if wasteModalOpen && wasteWarnings.length > 0}
    <WasteModal
      {wasteWarnings}
      {settingsAutoFixEcology}
      onDismiss={(navigate: boolean) => wasteActions.dismissWasteModal(session, navigate)}
      onFixEcoWarning={(warning: WasteWarning) => wasteActions.fixEcoWarning(session, warning)}
      onFixAllWarnings={() => wasteActions.fixAllWarnings(session)}
      onEndTurnAnyway={() => {
        wasteActions.dismissWasteModal(session, false);
        wasteActions.doEndTurn(session);
      }}
      onNavigateToWarning={(warning: WasteWarning) =>
        wasteActions.navigateToWarning(session, warning)}
      onAutoFixEcologyChange={(v) => (settingsAutoFixEcology = v)}
    />
  {/if}

  {#if researchOpen && $currentPlayerData}
    <ResearchModal
      research={$researchState}
      {liveResearchPerTurn}
      liveBaseResearchPerTurn={liveResearchBreakdown.base}
      liveJointResearchBonusPerTurn={liveResearchBreakdown.joint}
      researchChance={$currentPlayerData!.research_chance}
      currentPlayer={$currentPlayerId!}
      onClose={() => (researchOpen = false)}
      onOpenTechTree={(cat: TechCategory) => {
        techTreeCategory = cat;
      }}
      highlightCategory={wasteHighlightCat}
    />
  {/if}

  {#if techTreeCategory && researchOpen && $currentPlayerData}
    <TechTreeModal
      research={$researchState}
      currentPlayer={$currentPlayerId!}
      category={techTreeCategory}
      onClose={() => (techTreeCategory = null)}
    />
  {/if}

  {#if shipsListOpen && $currentPlayerData}
    <ShipListModal
      ships={$ownShips}
      stars={$stars}
      planets={$ownedPlanets}
      player={$currentPlayerData}
      hullSizes={$gameConfig.hullSizes}
      shipComponents={$gameConfig.allShipComponents}
      shipDesigns={$gameConfig.shipDesigns}
      researchedTechIds={$researchState.researchedTechIds}
      researchedTechNames={$researchState.researchedTechNames}
      currentPlayer={$currentPlayerId!}
      onClose={() => (shipsListOpen = false)}
      onselectstar={(starId) => {
        navActions.handleSelectStar(session, starId);
        shipsListOpen = false;
      }}
      onScrap={() => {
        gameStore.load($currentPlayerId!);
      }}
      onDesignSaved={() => {
        gameStore.load($currentPlayerId!);
      }}
    />
  {/if}

  {#if financesOpen && $currentPlayerData}
    <FinancesModal
      ships={$ownShips}
      stars={$stars}
      planets={$ownedPlanets}
      player={$currentPlayerData}
      planetSpecials={$gameConfig.planetSpecials}
      tradeIncomeByPlanet={$tradeIncomeByPlanet}
      hullSizes={$gameConfig.hullSizes}
      shipComponents={$gameConfig.allShipComponents}
      currentPlayer={$currentPlayerId!}
      techBonuses={$gameConfig.techBonuses}
      shipBuildQueues={$gameConfig.shipBuildQueues}
      onClose={() => (financesOpen = false)}
    />
  {/if}

  <!-- Replay file input (hidden, triggered via Settings modal) -->
  <input
    type="file"
    accept=".json"
    style="display:none"
    bind:this={replayFileInput}
    onchange={handleReplayFile}
  />

  <!-- Detected enemy ship detail modal -->
  {#if selectedEnemyShip !== null}
    <DetectedShipWrapper
      ship={selectedEnemyShip}
      stars={$stars}
      opponents={$opponents}
      speciesFtlSpeeds={$gameConfig.speciesFtlSpeeds}
      onClose={() => (selectedEnemyShip = null)}
    />
  {/if}

  {#if selectedTransitShip && $currentPlayerData}
    {@const ship = selectedTransitShip}
    {@const origin = $stars.find((s) => s.id === ship.location_id)}
    {@const destination = $stars.find((s) => s.id === ship.dest_star_id)}
    {@const design = ship.design ?? $gameConfig.shipDesigns.find((d) => d.id === ship.design_id)}
    <DetectedShipModal
      ship={{ ...ship, design }}
      ownerName={$currentPlayerData.name}
      ownerColor={$currentPlayerData.color}
      starName={destination?.name}
      etaTurns={origin && destination
        ? estimateEtaTurns(ship, origin, destination, $currentPlayerData.ftl_speed)
        : null}
      isOwn={true}
      onredirect={$currentPlayerData.can_redirect_ships === 1 && design && designHasFTL(design)
        ? () => {
            movementActions.handleMoveStart(session, ship);
            selectedTransitShipId = null;
          }
        : undefined}
      onintercept={$currentPlayerData.can_intercept === 1
        ? () => {
            movementActions.handleInterceptStart(session, ship.id);
            selectedTransitShipId = null;
          }
        : undefined}
      redirectDisabled={loading || movingShipId !== null || deploymentSourceStarId !== null}
      interceptDisabled={loading}
      onclose={() => (selectedTransitShipId = null)}
    />
  {/if}

  <!-- Battle modals (list + detail) -->
  <BattleModals
    {battlesListOpen}
    {selectedBattle}
    battles={$battles}
    currentPlayerData={$currentPlayerData}
    opponents={$opponents}
    onOpenBattle={openBattle}
    onOpenPartialBattle={openPartialBattle}
    onCloseBattlesList={closeBattlesList}
    onCloseBattle={closeBattle}
  />

  <!-- Intercept target picker modal -->
  {#if interceptingShipId !== null}
    <InterceptModal
      {interceptTargets}
      {interceptTargetShipId}
      opponents={$opponents}
      onSelectTarget={(id) => (interceptTargetShipId = id)}
      onExecute={() => movementActions.executeIntercept(session)}
      onClose={() => (interceptingShipId = null)}
    />
  {/if}

  {#if pendingTreatyOffer}
    {#key pendingTreatyOffer.id}
      <TreatyOfferModal
        offer={pendingTreatyOffer}
        resolution={$treatyOfferResolutionStore?.offerId === pendingTreatyOffer.id
          ? $treatyOfferResolutionStore
          : null}
        loading={resolvingTreatyOffer}
        onAccept={() => handleResolveTreatyOffer(pendingTreatyOffer.id, 'accept')}
        onDecline={() => handleResolveTreatyOffer(pendingTreatyOffer.id, 'decline')}
        onAcknowledge={() => handleResolveTreatyOffer(pendingTreatyOffer.id, 'acknowledge')}
        onCounter={(counter) => handleResolveTreatyOffer(pendingTreatyOffer.id, 'counter', counter)}
      />
    {/key}
  {/if}

  {#if governorTutorialOpen}
    <GovernorTutorial
      onDone={finishGovernorTutorial}
      onEnsureSidebar={ensureTutorialSidebar}
      onOpenPlayers={setTutorialPlayersOpen}
    />
  {/if}

  <ConfirmHost />
</main>

<style>
  :global(body) {
    margin: 0;
    background: #010409;
    color: #c9d1d9;
    font-family: monospace;
  }

  :global(.app-icon) {
    display: inline-block;
    flex-shrink: 0;
    vertical-align: -0.125em;
  }

  main {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    min-height: 100vh;
    overflow: hidden;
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
    grid-template-columns: 1fr 420px;
    flex: 1;
    overflow: hidden;
  }

  .bottom-tabs {
    display: none;
  }

  /* On desktop (>900px), never hide map or sidebar — tab logic only applies on mobile. */
  @media (min-width: 901px) {
    .map-section.layout-hidden,
    .sidebar.layout-hidden {
      display: block !important;
    }
  }

  /* Narrower sidebar for medium-width screens. */
  @media (max-width: 1200px) {
    .layout {
      grid-template-columns: 1fr 340px;
    }
  }

  /* Wider sidebar for large screens. */
  @media (min-width: 1600px) {
    .layout {
      grid-template-columns: 1fr 500px;
    }
  }

  /* On mobile (<=900px), hidden class hides the inactive panel. */
  @media (max-width: 900px) {
    .map-section.layout-hidden {
      display: none !important;
    }
    .sidebar.layout-hidden {
      display: none !important;
    }
  }

  @media (max-width: 900px) {
    .layout {
      grid-template-columns: 1fr;
    }

    .bottom-tabs {
      display: flex;
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      z-index: 900;
      border-top: 1px solid #30363d;
      background: #0d1117;
      height: 40px;
    }

    .tab-btn {
      flex: 1;
      padding: 0;
      background: transparent;
      border: none;
      border-top: 2px solid transparent;
      color: #8b949e;
      font-family: monospace;
      font-size: 0.75rem;
      cursor: pointer;
      height: 40px;
    }

    .tab-btn.active {
      color: #58a6ff;
      border-top-color: #58a6ff;
    }

    .map-section {
      height: 100%;
    }

    .map-section.showing-planets {
      box-sizing: border-box;
      height: calc(100% - 40px);
    }

    .sidebar {
      border-left: none;
      border-top: 1px solid #30363d;
      height: calc(100% - 40px);
      margin-bottom: 0;
      padding-top: calc(0.75rem + env(safe-area-inset-top, 0px));
    }
  }

  .map-section {
    overflow: hidden;
    padding: 0.5rem;
  }

  .map-content {
    height: 100%;
  }

  .content-hidden {
    display: none;
  }

  .sidebar {
    overflow-y: auto;
    overflow-x: visible;
    padding: 0.75rem;
    border-left: 1px solid #30363d;
    background: #0d1117;
    position: relative;
    z-index: 1;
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
