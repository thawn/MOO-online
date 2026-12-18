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
    replayStore,
    ownShips,
    turn,
    detectedShips,
    spottedShips,
    fleets,
    diplomaticStates as diplomaticStatesStore,
    tradeIncomeByPlanet,
    treatyBreakEvents as treatyBreakEventsStore,
  } from './stores/gameStore.js';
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
  import ShipPickerMenu from './lib/ShipPickerMenu.svelte';
  import InterceptModal from './lib/InterceptModal.svelte';
  import ConfirmModal from './lib/ConfirmModal.svelte';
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
    computeLiveResearchPerTurn,
    computeIsColonizable,
  } from './lib/economy.js';
  import { computeInterceptTargets, computeSelectedTroopCountFn } from './lib/combat.js';
  import * as movementActions from './lib/app/movementActions.js';
  import * as wasteActions from './lib/app/wasteActions.js';
  import * as navActions from './lib/app/navActions.js';
  import * as colonizationActions from './lib/app/colonizationActions.js';
  import { ensureSpeciesSelectionsLogic } from './lib/settings.js';
  import { computeFleetTroops, designHasFTL, estimateEtaTurns } from '@mooo/shared';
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

  // Modal visibility
  let settingsOpen = $state(false);
  let planetsOpen = $state(false);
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
  let selectedBattle = $state<BattleReport | null>(null);
  let selectedEnemyShip = $state<Ship | null>(null);
  let selectedTransitShipId = $state<number | null>(null);
  const selectedTransitShip = $derived(
    $ownShips.find((s) => s.id === selectedTransitShipId && s.location_type === 'transit') ?? null
  );
  let techTreeCategory = $state<TechCategory | null>(null);
  let victoryDismissed = $state(false);
  let confirmPending = $state<{
    message: string;
    resolve: (confirmed: boolean) => void;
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
  let settingsAutoFixEcology = $state(
    (() => {
      try {
        const v = localStorage.getItem('mooo_auto_fix_ecology');
        if (v === '1' || v === 'true') return true;
        if (v === '0' || v === 'false') return false;
      } catch {
        /* ignore */
      }
      return false;
    })()
  );
  let selectedSpecies = $state<string[]>([]);

  // Ship movement & deployment
  let movingShipId = $state<number | null>(null);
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
      $currentPlayerId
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
        (s) => s.location_type === 'planet' && s.location_id === selectedPlanet.id
      );
    })()
  );

  /** Troop ships at the star but not yet orbiting any planet. */
  const troopPodShipsNotOnSelectedPlanet = $derived(
    (() => {
      if (selectedPlanet === null) return [];
      return troopPodShipsAtStar.filter((s) => s.location_type !== 'planet');
    })()
  );

  /** Total troop count across all troop pod ships at the selected star. */
  const selectedStarTroopCount = $derived(
    computeFleetTroops(troopPodShipsAtStar, $gameConfig.shipComponents)
  );

  /** Set of planet IDs whose star systems contain enemy combat ships (blocks invasion). */
  const enemyCombatPlanetIds = $derived(
    computeEnemyCombatPlanetIds(
      $ownedPlanets,
      $exploredPlanets,
      $detectedShips,
      $gameConfig.shipComponents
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

  // Economy derived
  const allPlanetsForEconomy = $derived([...$ownedPlanets, ...$exploredPlanets]);

  const tradeIncomePerTurn = $derived(
    Object.values($tradeIncomeByPlanet).reduce((sum, income) => sum + income, 0)
  );

  const creditsIncomePerTurn = $derived(
    computeCreditsIncomePerTurn(
      $currentPlayerData,
      $ownedPlanets,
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
      $ownedPlanets,
      $gameConfig.planetSpecials,
      $researchState
    )
  );

  /** Credits per turn from trade goods across owned stars. */
  const tradeGoodsIncomePerTurn = $derived(
    computeTradeGoodsIncome(
      $currentPlayerData,
      $ownedPlanets,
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

  /** Live research output incorporating local slider overrides */
  const liveResearchPerTurn = $derived(
    computeLiveResearchPerTurn(
      $currentPlayerData,
      $ownedPlanets,
      livePlanetSliders,
      $gameConfig.planetSpecials,
      $researchState
    )
  );

  /** Map player id -> empire color */
  const playerColors = $derived(computePlayerColors($currentPlayerData, $opponents));

  // ── Ctx Objects ──────────────────────────────────────────────────────────────

  const _navCtx: import('./lib/app/navActions.js').NavCtx = {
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
    gameStoreLoad: gameStore.load,
    selectPlanet,
    getSelectedPlanetForStar,
    sidebarScrollKeyPrefix,
  };

  const _moveCtx: import('./lib/app/movementActions.js').MovementCtx = {
    get movingShipId() {
      return movingShipId;
    },
    set movingShipId(v) {
      movingShipId = v;
    },
    get hoverDestStar() {
      return hoverDestStar;
    },
    set hoverDestStar(v) {
      hoverDestStar = v;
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
    get activeTab() {
      return activeTab;
    },
    set activeTab(v) {
      activeTab = v;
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
    get confirmPending() {
      return confirmPending;
    },
    set confirmPending(v) {
      confirmPending = v;
    },
    get currentPlayerId() {
      return $currentPlayerId;
    },
    get ownShips() {
      return $ownShips;
    },
    get exploredPlanets() {
      return $exploredPlanets;
    },
    get diplomaticStatesStore() {
      return $diplomaticStatesStore;
    },
    get opponents() {
      return $opponents;
    },
    get gameConfig() {
      return $gameConfig as import('./lib/app/movementActions.js').MovementCtx['gameConfig'];
    },
    get fleets() {
      return $fleets ?? [];
    },
    get detectedShips() {
      return $detectedShips;
    },
    get currentPlayerData() {
      return $currentPlayerData;
    },
    gameStoreLoad: gameStore.load,
    onOpenBattle: openBattle,
  };

  const _wasteCtx: import('./lib/app/wasteActions.js').WasteCx = {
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
    get activeTab() {
      return activeTab;
    },
    set activeTab(v) {
      activeTab = v;
    },
    get researchOpen() {
      return researchOpen;
    },
    set researchOpen(v) {
      researchOpen = v;
    },
    get settingsAutoFixEcology() {
      return settingsAutoFixEcology;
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
    get gameConfig() {
      return $gameConfig as import('./lib/app/wasteActions.js').WasteCx['gameConfig'];
    },
    get researchState() {
      return $researchState;
    },
    gameStoreLoad: gameStore.load,
    gameStoreEndTurn: gameStore.endTurn,
    queuePlanetUpdate: queuePlanetUpdate,
    handleSelectStar: (starId: number) => navActions.handleSelectStar(_navCtx, starId),
    handleSelectPlanet: (planet: import('@mooo/shared').PlanetWithStats) =>
      navActions.handleSelectPlanet(_navCtx, planet),
  };

  const _colCtx: import('./lib/app/colonizationActions.js').ColonizationCtx = {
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
    get confirmPending() {
      return confirmPending;
    },
    set confirmPending(v) {
      confirmPending = v;
    },
    get currentPlayerId() {
      return $currentPlayerId;
    },
    get ownedPlanets() {
      return $ownedPlanets;
    },
    get exploredPlanets() {
      return $exploredPlanets;
    },
    get colonyPodShipsAtStar() {
      return colonyPodShipsAtStar;
    },
    get troopPodShipsNotOnSelectedPlanet() {
      return troopPodShipsNotOnSelectedPlanet;
    },
    get diplomaticStatesStore() {
      return $diplomaticStatesStore;
    },
    get opponents() {
      return $opponents;
    },
    gameStoreLoad: gameStore.load,
  };

  // ── Derived (needs ctx) ────────────────────────────────────────────────────────────

  /** Whether the currently selected star has ship production waste warnings. */
  const shipWaste = $derived(wasteActions.shipWaste(_wasteCtx));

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
    if ($toasts.length > 0) {
      researchOpen = true;
    }
  });

  // Reset livePlanetSliders when the turn advances so that ship production
  // calculations use server slider values (which may have been auto-shifted).
  $effect(() => {
    if ($turn !== prevTurn) {
      prevTurn = $turn;
      livePlanetSliders = {};
      navActions.restoreSidebarScroll(_navCtx);
      const hasOwnUnread = $battles.some((b) => !b.read && !b.observed);
      if (hasOwnUnread) {
        openBattlesView();
      }
    }
  });

  $effect(() => {
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape' && movingShipId != null && !settingsOpen && !researchOpen) {
        e.preventDefault();
        movementActions.handleMoveCancel(_moveCtx);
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
  const onSidebarScroll = () => navActions.saveSidebarScroll(_navCtx);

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

  function closeBattlesList() {
    battlesListOpen = false;
    if (selectedBattle === null && $toasts.length > 0) {
      researchOpen = true;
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
      const snapshots = JSON.parse(text);
      // First load the game state, then activate replay
      const firstPlayerId = snapshots[0]?.players?.[0]?.id ?? 1;
      settingsOpen = false;
      await gameStore.loadSnapshot(snapshots[0], firstPlayerId);
      currentPlayerId.set(firstPlayerId);
      replayStore.loadSnapshots(snapshots);
      navActions.selectHomeworld(_navCtx);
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

  // Settings
  function toggleSettings(open: boolean) {
    settingsOpen = open;
  }

  // Galaxy creation — shared helper
  async function createGalaxy(params: {
    stars: number;
    players: number;
    speciesNames?: string[];
    galaxyAge?: string;
    avgPlanets?: number;
    mode?: 'combat_arena';
  }) {
    victoryDismissed = false;
    loading = true;
    error = '';
    try {
      settingsNumPlayers = params.players;
      ensureSpeciesSelections($gameConfig.species, params.players);
      const speciesNames = params.speciesNames ?? selectedSpecies.slice(0, params.players);
      await gameStore.newGalaxy(
        params.stars,
        params.players,
        $currentPlayerId,
        speciesNames.length > 0 ? speciesNames : undefined,
        params.galaxyAge,
        params.avgPlanets,
        params.mode
      );
      selectedStar = null;
      selectedPlanetId = null;
      settingsOpen = false;
      navActions.selectHomeworld(_navCtx);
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
        navActions.handleSelectStar(_navCtx, starId);
      }
    }
  }

  function handleSelectEnemyShip(ship: Ship) {
    selectedEnemyShip = ship;
  }

  function getHighlightForPlanetFn(planetId: number): SliderKey | null {
    return wasteActions.getHighlightForPlanetFn(_wasteCtx, planetId);
  }

  function refreshWasteWarnings() {
    wasteActions.refreshWasteWarnings(_wasteCtx);
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────────

  onMount(async () => {
    // Expose test hooks for E2E tests
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__selectStar = (id: number) => {
      flushSync(() => navActions.handleSelectStar(_navCtx, id));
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
    (window as any).__injectCompletedTechs = (techs: { name: string; lucky: boolean }[]) => {
      gameStore.injectCompletedTechs(techs);
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__closeBattleModalForTest = () => {
      selectedBattle = null;
      battlesListOpen = false;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__gameStore = gameStore;

    loading = true;
    try {
      await gameStore.load($currentPlayerId);
      ensureSpeciesSelections($gameConfig.species, settingsNumPlayers);
      navActions.selectHomeworld(_navCtx);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // No players in DB yet (fresh install) — generate a new galaxy automatically.
      // Only auto-initialize for a clear not-found response, not for generic server errors.
      if (msg.includes('not found') || msg.includes('404')) {
        try {
          await gameStore.newGalaxy(50, undefined, 1, undefined);
          navActions.selectHomeworld(_navCtx);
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
    onEndTurn={() => wasteActions.handleEndTurn(_wasteCtx)}
    onToggleSettings={toggleSettings}
    onOpenResearch={() => (researchOpen = true)}
    onOpenPlanets={() => (planetsOpen = true)}
    onOpenShips={() => (shipsListOpen = true)}
    onOpenPlayers={() => (playersModalOpen = true)}
    onOpenFinances={() => (financesOpen = true)}
    onOpenBattles={openBattles}
    onSetEmpireFocus={(focus: string) => navActions.setEmpireFocus(_navCtx, focus)}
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
      <section class="map-section" class:layout-hidden={activeTab === 'sidebar'}>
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
          onselectstar={(id: number) => navActions.handleSelectStar(_navCtx, id)}
          onstarselect={(id) => {
            navActions.handleSelectStar(_navCtx, id);
            activeTab = 'sidebar';
          }}
          onselectship={handleSelectShip}
          onmovetostar={(destStarId: number) =>
            movementActions.handleMoveToStar(_moveCtx, destStarId)}
          onmovecancel={() => movementActions.handleMoveCancel(_moveCtx)}
          onrightclickships={(ships: Ship[], clientX: number, clientY: number) =>
            movementActions.handleRightClickShips(_moveCtx, ships, clientX, clientY)}
          onselectenemyship={handleSelectEnemyShip}
          onhoverdeststar={(starId: number | null) =>
            movementActions.handleHoverDestStar(_moveCtx, starId)}
          ondeploytostar={(destStarId: number | null) =>
            movementActions.handleDeployToStar(_moveCtx, destStarId)}
          ondeploycancel={() => movementActions.handleDeploymentCancel(_moveCtx)}
          ondeploymentstart={(starId: number) =>
            movementActions.handleDeploymentStart(_moveCtx, starId)}
          ftlSpeed={$currentPlayerData?.ftl_speed ?? 0.01}
          maxShipRange={$currentPlayerData?.max_ship_range ?? 0.1}
          opponents={$opponents}
          speciesFtlSpeeds={$gameConfig.speciesFtlSpeeds}
          {selectedStar}
        />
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
          {livePlanetSliders}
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
          onSelectStar={(id: number) => navActions.handleSelectStar(_navCtx, id)}
          onSelectPlanet={(p: PlanetWithStats) => navActions.handleSelectPlanet(_navCtx, p)}
          onSetSystemFocus={(starId: number, focus: string | null) =>
            navActions.setSystemFocus(_navCtx, starId, focus)}
          onSliderChange={(planetId, sliders) => {
            livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
          }}
          onColonize={(planetId: number, shipId: number) =>
            movementActions.handleColonize(_moveCtx, planetId, shipId)}
          onLandColonists={(planetId: number) =>
            colonizationActions.handleLandColonists(_colCtx, planetId)}
          onLandTroops={(p: number) => colonizationActions.handleLandTroops(_colCtx, p)}
          onMoveStart={(ship: Ship) => movementActions.handleMoveStart(_moveCtx, ship)}
          onMoveCancel={() => movementActions.handleMoveCancel(_moveCtx)}
          onDeploymentStart={(starId: number) =>
            movementActions.handleDeploymentStart(_moveCtx, starId)}
          onDeploymentCancel={() => movementActions.handleDeploymentCancel(_moveCtx)}
          onChangeAllStart={(starId: number) =>
            movementActions.handleChangeAllStart(_moveCtx, starId)}
          onChangeAllCancel={() => movementActions.handleDeploymentCancel(_moveCtx)}
          onInterceptStart={(shipId: number) =>
            movementActions.handleInterceptStart(_moveCtx, shipId)}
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
          class:active={activeTab === 'map'}
          onclick={() => (activeTab = 'map')}>Galaxy Map</button
        >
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
      {settingsAutoFixEcology}
      species={$gameConfig.species}
      {selectedSpecies}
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
      onAutoFixEcologyChange={(v) => (settingsAutoFixEcology = v)}
      onSpeciesSelection={setSpeciesSelection}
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
        movingShipId = null;
      }}
      onMoveStart={(ship) => {
        movementActions.handleMoveStart(_moveCtx, ship);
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
          movementActions.handleMoveStart(_moveCtx, ships[0]);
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
      onDismiss={(navigate: boolean) => wasteActions.dismissWasteModal(_wasteCtx, navigate)}
      onFixEcoWarning={(warning: WasteWarning) => wasteActions.fixEcoWarning(_wasteCtx, warning)}
      onFixAllWarnings={() => wasteActions.fixAllWarnings(_wasteCtx)}
      onEndTurnAnyway={() => {
        wasteActions.dismissWasteModal(_wasteCtx, false);
        wasteActions.doEndTurn(_wasteCtx);
      }}
      onNavigateToWarning={(warning: WasteWarning) =>
        wasteActions.navigateToWarning(_wasteCtx, warning)}
      onAutoFixEcologyChange={(v) => (settingsAutoFixEcology = v)}
    />
  {/if}

  {#if researchOpen && $currentPlayerData}
    <ResearchModal
      research={$researchState}
      {liveResearchPerTurn}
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

  {#if planetsOpen && $currentPlayerData}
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
      diplomaticStates={$diplomaticStatesStore}
      onClose={() => (planetsOpen = false)}
      onSelectPlanet={(p: PlanetWithStats) => {
        navActions.handleSelectStar(_navCtx, p.star_id);
        navActions.handleSelectPlanet(_navCtx, p);
      }}
      onSliderChange={(planetId, sliders) => {
        livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
      }}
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
        navActions.handleSelectStar(_navCtx, starId);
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
            movementActions.handleMoveStart(_moveCtx, ship);
            selectedTransitShipId = null;
          }
        : undefined}
      onintercept={$currentPlayerData.can_intercept === 1
        ? () => {
            movementActions.handleInterceptStart(_moveCtx, ship.id);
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
      onExecute={() => movementActions.executeIntercept(_moveCtx)}
      onClose={() => (interceptingShipId = null)}
    />
  {/if}

  <!-- War-state confirmation dialog -->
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
