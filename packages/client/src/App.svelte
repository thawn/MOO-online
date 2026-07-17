<script lang="ts">
  import { onMount, untrack, tick, onDestroy } from 'svelte';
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
  } from './stores/gameStore.js';
  import GameMap from './lib/GameMap.svelte';
  import DetectedShipWrapper from './lib/DetectedShipWrapper.svelte';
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
    buildPlayerNameMap,
    computePlayerColors,
  } from './lib/lookups.js';
  import {
    computeCreditsIncomePerTurn,
    computeEmergencyFundingPpByStarMap,
    computeLiveResearchPerTurn,
    computeIsColonizable,
  } from './lib/economy.js';
  import {
    detectWasteWarnings,
    computeEcoFix,
    computeShipWasteMap,
    getHighlightForPlanet,
  } from './lib/wasteWarnings.js';
  import { computeInterceptTargets, computeSelectedTroopCountFn } from './lib/combat.js';
  import { computeShipMenuEntries } from './lib/shipMenu.js';
  import { ensureSpeciesSelectionsLogic } from './lib/settings.js';
  import { computeFleetTroops, computeShipAttack } from '@mooo/shared';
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

  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 8;
  const MAX_STARS = 200;
  const MIN_STARS_PER_PLAYER = 5;

  let loading = $state(false);
  let error = $state('');
  let selectedStar = $state<number | null>(null);
  let settingsOpen = $state(false);
  let planetsOpen = $state(false);

  let shipsListOpen = $state(false);
  let financesOpen = $state(false);
  let playersModalOpen = $state(false);
  let diplomacyModalOpponent = $state<import('@mooo/shared').PlayerPublic | null>(null);
  const diplomacyModalState = $derived.by(() => {
    const opp = diplomacyModalOpponent;
    if (!opp) return null;
    return (
      $diplomaticStatesStore.find(
        (d: import('@mooo/shared').DiplomaticState) => d.opponentId === opp.id
      ) ?? null
    );
  });
  let empireFocusSaving = $state(false);
  /** On narrow screens, which tab to show: 'map' or 'sidebar'. */
  let activeTab = $state<'map' | 'sidebar'>('map');
  /** Whether the hamburger menu dropdown is open (narrow screens only). */
  let menuOpen = $state(false);
  let settingsNumStars = $state(60);

  let settingsNumPlayers = $state(8);

  let settingsGalaxyAge = $state('average');

  let settingsAvgPlanets = $state(5);

  /** Persisted in localStorage so the checkbox reflects the saved preference. */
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

  $effect(() => {
    // Persist settingsAutoFixEcology to localStorage on change
    try {
      localStorage.setItem('mooo_auto_fix_ecology', settingsAutoFixEcology ? '1' : '0');
    } catch {
      /* ignore */
    }
  });

  let selectedSpecies = $state<string[]>([]);
  // Track selected planet by id only; derive the live object from the store
  let selectedPlanetId = $state<number | null>(null);
  /** Ship currently being ordered to move; null = no move mode. */
  let movingShipId = $state<number | null>(null);
  /** Whether system focus is being saved. */
  let systemFocusSaving = $state(false);
  /** Star id being hovered during move mode; null = not hovering. */
  let hoverDestStar = $state<number | null>(null);
  /** Star currently being configured for automatic deployment; null = no deployment mode. */
  let deploymentSourceStarId = $state<number | null>(null);
  /** When non-null, we're in "Change All Deployment Targets" mode for this star. */
  let changeAllForStarId = $state<number | null>(null);
  /** Ship highlighted from a map click; null = none. */
  let selectedShipId = $state<number | null>(null);
  /** Enemy ship selected for detail modal; null = modal closed. */
  let selectedEnemyShip = $state<Ship | null>(null);
  /** Ship-picker context menu: list of entries + pixel position, or null when hidden. */
  let shipPickerMenu = $state<{ ships: ShipMenuEntry[]; x: number; y: number } | null>(null);
  /** Live slider state per planet id — updated immediately on slider drag. */
  let livePlanetSliders = $state<Record<number, Record<SliderKey, number>>>({});
  /** Reference to the sidebar `<aside>` element for scroll management. */
  let sidebarEl: HTMLElement | null = $state(null);
  const sidebarScrollKeyPrefix = 'mooo_sidebar_scroll:';

  /** Save the current sidebar scrollTop for the active star system to localStorage. */
  function saveSidebarScroll() {
    if (sidebarEl && selectedStar !== null) {
      try {
        localStorage.setItem(sidebarScrollKeyPrefix + selectedStar, String(sidebarEl.scrollTop));
      } catch {
        /* ignore */
      }
    }
  }

  /** Restore sidebar scrollTop from localStorage for the active star system after DOM updates settle. */
  async function restoreSidebarScroll() {
    await tick();
    if (sidebarEl && selectedStar !== null) {
      try {
        const raw = localStorage.getItem(sidebarScrollKeyPrefix + selectedStar);
        sidebarEl.scrollTop = raw ? Number(raw) || 0 : 0;
      } catch {
        /* ignore */
      }
    }
  }

  /** Handle manual scroll events in the sidebar. */
  function onSidebarScroll() {
    saveSidebarScroll();
  }

  let researchOpen = $state(false);
  let wasteWarnings = $state<WasteWarning[]>([]);
  let wasteModalOpen = $state(false);
  /** Category to highlight in ResearchModal after waste modal dismiss. */
  let wasteHighlightCat = $state<TechCategory | null>(null);
  /** Currently selected battle for the BattleModal (from $battles). */
  let selectedBattle = $state<BattleReport | null>(null);
  /** Whether the battle reports list modal is open. */
  let battlesListOpen = $state(false);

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
  /** Ship the user wants to use for interception. */
  let interceptingShipId = $state<number | null>(null);
  /** Target enemy ship to intercept. */
  let interceptTargetShipId = $state<number | null>(null);
  /** Whether the victory overlay has been dismissed. */
  let victoryDismissed = $state(false);
  /** Pending confirmation dialog awaiting user response. */
  let confirmPending = $state<{
    message: string;
    resolve: (confirmed: boolean) => void;
  } | null>(null);

  function checkWarState(opponentId: number): boolean {
    const ds = $diplomaticStatesStore.find((d) => d.opponentId === opponentId);
    return ds?.state === 'war';
  }

  function opponentName(opponentId: number): string {
    const opp = $opponents.find((o) => o.id === opponentId);
    return opp ? opp.name : `Player ${opponentId}`;
  }

  function getEnemyOwnersAtStar(starId: number): number[] {
    return [
      ...new Set(
        $exploredPlanets
          .filter(
            (p) => p.star_id === starId && p.owner_id !== null && p.owner_id !== $currentPlayerId
          )
          .map((p) => p.owner_id as number)
      ),
    ];
  }

  /** Check if any of the ships being moved (ship + fleet mates) have weapons. */
  function hasArmedShipsInMove(leadShipId: number): boolean {
    const componentConfigs = $gameConfig.shipComponents;
    const ship = $ownShips.find((s) => s.id === leadShipId);
    if (!ship) return false;
    // Collect all ships being moved: the lead + any fleet mates
    const shipsInMove =
      ship.fleet_id != null ? $ownShips.filter((s) => s.fleet_id === ship.fleet_id) : [ship];
    for (const s of shipsInMove) {
      if (s.design && computeShipAttack(s.design.components, componentConfigs) > 0) {
        return true;
      }
    }
    return false;
  }

  /** Check if any armed ships are currently at a star (for deployment target checks). */
  function hasArmedShipsAtStar(starId: number): boolean {
    const componentConfigs = $gameConfig.shipComponents;
    const shipsAtStar = $ownShips.filter(
      (s) => s.location_type === 'star' && s.location_id === starId
    );
    for (const s of shipsAtStar) {
      if (s.design && computeShipAttack(s.design.components, componentConfigs) > 0) {
        return true;
      }
    }
    return false;
  }

  /** Reference to hidden file input for loading replay JSON files. */
  let replayFileInput: HTMLInputElement | undefined; // oxlint-disable-line no-unassigned-vars — assigned via Svelte bind:this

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
      selectHomeworld();
    } catch (err) {
      console.error('[replay] ERROR:', err);
      error = 'Failed to load replay: ' + (err instanceof Error ? err.message : String(err));
    }
    if (replayFileInput) replayFileInput.value = '';
  }
  let techTreeCategory = $state<TechCategory | null>(null);

  /**
   * Ensure the selected-species array always matches current player-count settings.
   *
   * @param speciesPool - Available species names from server config.
   * @param playerCount - Desired number of players for galaxy generation.
   * @returns {void}.
   */
  function ensureSpeciesSelections(speciesPool: string[], playerCount: number) {
    if (speciesPool.length === 0) return;
    const current = untrack(() => selectedSpecies);
    const next = ensureSpeciesSelectionsLogic(speciesPool, playerCount, current);
    selectedSpecies = next;
  }

  /**
   * Update one player-slot species selection in the settings modal.
   *
   * @param index - Zero-based player index to update.
   * @param speciesName - Newly selected species name.
   * @returns {void}.
   */
  function setSpeciesSelection(index: number, speciesName: string) {
    const next = [...selectedSpecies];
    next[index] = speciesName;
    selectedSpecies = next;
  }

  /**
   * Open or close the galaxy settings modal.
   *
   * @param open - Desired modal open state.
   * @returns {void}.
   */
  function toggleSettings(open: boolean) {
    settingsOpen = open;
  }

  onMount(async () => {
    // Expose test hook for E2E tests
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__selectStar = (id: number) => {
      flushSync(() => handleSelectStar(id));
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
      selectHomeworld();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // No players in DB yet (fresh install) — generate a new galaxy automatically.
      // Only auto-initialize for a clear not-found response, not for generic server errors.
      if (msg.includes('not found') || msg.includes('404')) {
        try {
          await gameStore.newGalaxy(50, 2, 1, undefined);
          selectHomeworld();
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

  /**
   * Set the system focus for the currently selected star.
   * Pass null to clear (revert to empire focus).
   */
  async function setSystemFocus(starId: number, focus: string | null) {
    if (systemFocusSaving) return;
    systemFocusSaving = true;
    try {
      await api.storeUserInput({
        currentPlayer: $currentPlayerId,
        stars: { [starId]: { system_focus: focus } },
      });
      await gameStore.load($currentPlayerId);
    } finally {
      systemFocusSaving = false;
    }
  }

  /**
   * Navigate to the selected star and set the selected planet to the given star's first planet.
   *
   * @param starId - Selected star id.
   */
  async function handleSelectStar(starId: number) {
    selectedStar = starId;
    const remembered = getSelectedPlanetForStar(selectedStar);
    const allForStar = [...$ownedPlanets, ...$exploredPlanets].filter(
      (p) => p.star_id === selectedStar
    );
    const planet = allForStar.find((p) => p.id === remembered) ?? allForStar[0] ?? null;
    selectedPlanetId = planet?.id ?? null;
    restoreSidebarScroll();
    if (deploymentSourceStarId !== null && deploymentSourceStarId !== selectedStar) {
      deploymentSourceStarId = null;
    }
    if (changeAllForStarId !== null && changeAllForStarId !== selectedStar) {
      changeAllForStarId = null;
    }
  }

  /**
   * Select one planet tab in the currently selected system.
   *
   * @param planet - Planet chosen in the sidebar tab list.
   * @returns {void}.
   */
  async function handleSelectPlanet(planet: PlanetWithStats) {
    selectedPlanetId = planet.id;
    if (selectedStar !== null) {
      selectPlanet(selectedStar, planet.id);
    }
    restoreSidebarScroll();
  }

  /** Auto-select the current player's homeworld star system. */
  function selectHomeworld() {
    const hw = $ownedPlanets.find((p) => p.name === $currentPlayerData?.homeworld_name);
    if (hw && selectedStar !== hw.star_id) {
      handleSelectStar(hw.star_id);
    }
  }

  /** Set the empire focus for the current player. */
  async function setEmpireFocus(focus: string) {
    if (!$currentPlayerData || empireFocusSaving) return;
    empireFocusSaving = true;
    try {
      await api.storeUserInput({
        currentPlayer: $currentPlayerId,
        players: { [$currentPlayerData.id]: { empire_focus: focus } },
      });
      await gameStore.load($currentPlayerId);
    } catch (_e) {
      // Silently fail for dropdown UX
    } finally {
      empireFocusSaving = false;
    }
  }

  /**
   * Create a new galaxy using current modal settings.
   *
   * @returns Promise resolved after state refresh.
   */
  async function handleNewGalaxy() {
    victoryDismissed = false;
    loading = true;
    error = '';
    try {
      const players = Math.max(
        MIN_PLAYERS,
        Math.min(MAX_PLAYERS, Math.floor(settingsNumPlayers || MIN_PLAYERS))
      );
      const stars = Math.max(
        players * MIN_STARS_PER_PLAYER,
        Math.min(MAX_STARS, Math.floor(settingsNumStars || 50))
      );
      settingsNumPlayers = players;
      settingsNumStars = stars;
      ensureSpeciesSelections($gameConfig.species, players);
      const speciesNames = selectedSpecies.slice(0, players);
      await gameStore.newGalaxy(
        stars,
        players,
        $currentPlayerId,
        speciesNames.length > 0 ? speciesNames : undefined,
        settingsGalaxyAge,
        settingsAvgPlanets
      );
      selectedStar = null;
      selectedPlanetId = null;
      settingsOpen = false;
      selectHomeworld();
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

  async function handleCombatArena() {
    victoryDismissed = false;
    loading = true;
    error = '';
    try {
      const players = Math.max(
        MIN_PLAYERS,
        Math.min(MAX_PLAYERS, Math.floor(settingsNumPlayers || MIN_PLAYERS))
      );
      settingsNumPlayers = players;
      ensureSpeciesSelections($gameConfig.species, players);
      const speciesNames = selectedSpecies.slice(0, players);
      await gameStore.newGalaxy(
        1,
        players,
        $currentPlayerId,
        speciesNames.length > 0 ? speciesNames : undefined,
        'average',
        1,
        'combat_arena'
      );
      selectedStar = null;
      selectedPlanetId = null;
      settingsOpen = false;
      selectHomeworld();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * Select a ship from a map click: highlight it in ShipPanel and focus its star.
   *
   * @param shipId - Clicked ship id.
   * @returns {void}.
   */
  function handleSelectShip(shipId: number) {
    selectedShipId = shipId;
    const ship = $ownShips.find((s) => s.id === shipId);
    if (ship) {
      const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
      const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
      const starId =
        ship.location_type === 'planet'
          ? (planetsById.get(ship.location_id)?.star_id ?? null)
          : ship.location_id;
      if (starId !== null) {
        handleSelectStar(starId);
      }
    }
  }

  /**
   * Open the detected ship detail modal for an enemy ship.
   */
  function handleSelectEnemyShip(ship: Ship) {
    selectedEnemyShip = ship;
  }

  /**
   * Enter move mode for a ship.
   */
  function handleMoveStart(ship: Ship) {
    movingShipId = ship.id;
    activeTab = 'map'; // Switch to galaxy map so the user can pick a destination (mobile)
    shipPickerMenu = null; // Close the picker
  }

  /** Start interception: select the ship to use, then pick a target. */
  function handleInterceptStart(shipId: number) {
    interceptingShipId = shipId;
    interceptTargetShipId = null;
  }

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

  /** Execute the interception against the selected target. */
  async function executeIntercept() {
    const interceptorId = interceptingShipId;
    const targetId = interceptTargetShipId;
    if (interceptorId == null || targetId == null) return;

    const targetShip = $detectedShips.find((s) => s.id === targetId);
    if (targetShip && !checkWarState(targetShip.owner_id)) {
      interceptingShipId = null;
      interceptTargetShipId = null;
      const confirmed = await new Promise<boolean>((resolve) => {
        confirmPending = {
          message: `You are not at war with ${opponentName(targetShip.owner_id)}. Intercepting their ship will likely trigger hostilities and damage diplomatic relations. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
    }

    if (loading) return;
    loading = true;
    try {
      const res = await api.intercept({
        currentPlayer: $currentPlayerId,
        ship_id: interceptorId,
        target_ship_id: targetId,
      });
      await gameStore.load($currentPlayerId);
      if (res.battle) {
        openBattle(res.battle);
      }
    } catch (e) {
      error = (e as Error).message;
    } finally {
      interceptingShipId = null;
      interceptTargetShipId = null;
      loading = false;
    }
  }

  /**
   * Handle right-click on ships at a star.
   * Groups ships by fleet — ships in a fleet appear as a single group entry.
   * Solo ships appear individually. If only one fleet: move it directly.
   * If only one solo ship: move directly.
   * Otherwise: show picker menu.
   */
  function handleRightClickShips(ships: Ship[], clientX: number, clientY: number) {
    if (ships.length === 1) {
      handleMoveStart(ships[0]);
    } else if (ships.length > 1) {
      const menuEntries = computeShipMenuEntries(ships, $fleets ?? [], $gameConfig.shipDesigns);

      if (menuEntries.length === 1) {
        const entry = menuEntries[0];
        if (entry.isFleet && entry.fleetShips) {
          handleMoveStart(entry.fleetShips[0]);
        } else {
          const ship = ships.find((s) => s.id === entry.id);
          if (ship) handleMoveStart(ship);
        }
      } else if (menuEntries.length > 1) {
        shipPickerMenu = { ships: menuEntries, x: clientX, y: clientY };
      }
    }
  }

  /**
   * Colonize an unowned planet using the colony ship at this star.
   */
  async function handleColonize(planetId: number, shipId: number) {
    loading = true;
    error = '';
    try {
      await api.colonize({ currentPlayer: $currentPlayerId, ship_id: shipId, planet_id: planetId });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * Cancel move mode without issuing an order.
   */
  function handleMoveCancel() {
    movingShipId = null;
    hoverDestStar = null;
  }

  /**
   * Cancel deployment mode without issuing an order.
   */
  function handleDeploymentCancel() {
    deploymentSourceStarId = null;
    changeAllForStarId = null;
    hoverDestStar = null;
  }

  /**
   * Handle hovering over a destination star in target selection mode (move or deployment).
   */
  function handleHoverDestStar(starId: number | null) {
    hoverDestStar = starId;
  }

  /**
   * Issue a move order to the selected destination star and reload state.
   */
  async function handleMoveToStar(destStarId: number) {
    if (movingShipId == null) return;
    const enemyOwners = getEnemyOwnersAtStar(destStarId);
    const atPeaceOwners = enemyOwners.filter((oid) => !checkWarState(oid));
    if (atPeaceOwners.length > 0 && hasArmedShipsInMove(movingShipId)) {
      const oppNames = atPeaceOwners.map((oid) => opponentName(oid)).join(', ');
      const confirmed = await new Promise<boolean>((resolve) => {
        confirmPending = {
          message: `You are not at war with ${oppNames}. Moving armed ships into this star system may trigger hostilities and damage diplomatic relations. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
    }
    const shipId = movingShipId;
    movingShipId = null;
    hoverDestStar = null;
    loading = true;
    error = '';
    try {
      await api.moveShip({
        currentPlayer: $currentPlayerId,
        ship_id: shipId,
        dest_star_id: destStarId,
      });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * Start deployment mode for a star system.
   */
  function handleDeploymentStart(starId: number) {
    deploymentSourceStarId = starId;
    activeTab = 'map';
  }

  /**
   * Start "change all deployment targets" mode for a star system.
   */
  function handleChangeAllStart(starId: number) {
    changeAllForStarId = starId;
    deploymentSourceStarId = starId;
    activeTab = 'map';
  }

  /**
   * Set deployment target for the source star and reload state.
   * If destStarId is null, cancel deployment mode and clear the target.
   */
  async function handleDeployToStar(destStarId: number | null) {
    if (deploymentSourceStarId == null) return;
    if (changeAllForStarId !== null) {
      if (destStarId == null) {
        changeAllForStarId = null;
        deploymentSourceStarId = null;
        return;
      }
      const fromStarId2 = changeAllForStarId;
      const enemyOwners = getEnemyOwnersAtStar(destStarId);
      const atPeaceOwners = enemyOwners.filter((oid) => !checkWarState(oid));
      if (atPeaceOwners.length > 0 && hasArmedShipsAtStar(fromStarId2)) {
        const oppNames = atPeaceOwners.map((oid) => opponentName(oid)).join(', ');
        const confirmed = await new Promise<boolean>((resolve) => {
          confirmPending = {
            message: `You are not at war with ${oppNames}. Setting deployment targets in this star system may trigger hostilities and damage diplomatic relations. Proceed?`,
            resolve,
          };
        });
        if (!confirmed) return;
      }
      const fromStarId = changeAllForStarId;
      changeAllForStarId = null;
      deploymentSourceStarId = null;
      hoverDestStar = null;
      loading = true;
      error = '';
      try {
        await api.changeAllDeploymentTargets({
          currentPlayer: $currentPlayerId,
          fromStarId,
          targetStarId: destStarId,
        });
        await gameStore.load($currentPlayerId);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      } finally {
        loading = false;
      }
      return;
    }
    if (destStarId == null) {
      const sourceStarId = deploymentSourceStarId;
      deploymentSourceStarId = null;
      hoverDestStar = null;
      loading = true;
      error = '';
      try {
        await api.setDeploymentTarget({
          currentPlayer: $currentPlayerId,
          star_id: sourceStarId,
          target_star_id: null,
        });
        await gameStore.load($currentPlayerId);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      } finally {
        loading = false;
      }
      return;
    }
    const sourceStarId2 = deploymentSourceStarId;
    const enemyOwners = getEnemyOwnersAtStar(destStarId);
    const atPeaceOwners = enemyOwners.filter((oid) => !checkWarState(oid));
    if (atPeaceOwners.length > 0 && hasArmedShipsAtStar(sourceStarId2)) {
      const oppNames = atPeaceOwners.map((oid) => opponentName(oid)).join(', ');
      const confirmed = await new Promise<boolean>((resolve) => {
        confirmPending = {
          message: `You are not at war with ${oppNames}. Deploying armed ships to this star system may trigger hostilities and damage diplomatic relations. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
    }
    const sourceStarId = deploymentSourceStarId;
    deploymentSourceStarId = null;
    hoverDestStar = null;
    loading = true;
    error = '';
    try {
      await api.setDeploymentTarget({
        currentPlayer: $currentPlayerId,
        star_id: sourceStarId,
        target_star_id: destStarId,
      });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /**
   * End current turn and refresh game state for active player.
   *
   * @returns Promise resolved after state refresh.
   */
  async function handleEndTurn() {
    if (!$currentPlayerData) return;
    const warnings = detectWasteWarnings({
      ownedPlanets: $ownedPlanets,
      currentPlayerData: $currentPlayerData,
      planetSpecials: $gameConfig.planetSpecials,
      buildQueues: $gameConfig.shipBuildQueues,
      researchState: $researchState,
      hullSizes: $gameConfig.hullSizes,
      shipComponents: $gameConfig.shipComponents,
      livePlanetSliders,
    });
    if (warnings.length > 0) {
      // Auto-fix eco warnings if enabled
      if (settingsAutoFixEcology) {
        let remaining: WasteWarning[] = [];
        for (const warning of warnings) {
          if (warning.sliderKey === 'ecoResources' && warning.suggestedFixValue !== undefined) {
            if (!applyEcoFix(warning)) {
              remaining.push(warning);
            }
          } else {
            remaining.push(warning);
          }
        }
        if (remaining.length === 0) {
          // All warnings were eco and auto-fixed — end turn directly
          doEndTurn();
          return;
        }
        wasteWarnings = remaining;
      } else {
        wasteWarnings = warnings;
      }
      wasteModalOpen = true;
      return;
    }
    doEndTurn();
  }

  async function doEndTurn() {
    loading = true;
    error = '';
    try {
      await gameStore.endTurn($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  function dismissWasteModal(navigate: boolean) {
    wasteModalOpen = false;
    if (!navigate) {
      wasteHighlightCat = null;
      return;
    }
    if (!wasteWarnings[0]) return;
    navigateToWarning(wasteWarnings[0]);
  }

  /** Navigate to the warning's planet panel or research modal (for clicking on a warning item or "Review & Fix"). */
  function navigateToWarning(warning: WasteWarning) {
    if (warning.researchCategory) {
      wasteHighlightCat = warning.researchCategory;
      researchOpen = true;
      return;
    }
    if (warning.starId !== undefined) {
      activeTab = 'sidebar';
      handleSelectStar(warning.starId);
      if (warning.planetId !== undefined) {
        const p = [...$ownedPlanets, ...$exploredPlanets].find((pl) => pl.id === warning.planetId);
        if (p) handleSelectPlanet(p);
      }
    }
  }

  /**
   * Apply the eco slider fix for a single planet, updating livePlanetSliders
   * and queueing the update. Mirrors the Fix button in PlanetPanel.
   */
  function applyEcoFix(warning: WasteWarning): boolean {
    if (!warning.planetId || !warning.suggestedFixValue || warning.sliderKey !== 'ecoResources')
      return false;
    const planet = $ownedPlanets.find((p) => p.id === warning.planetId);
    if (!planet) return false;
    const result = computeEcoFix(warning, planet, livePlanetSliders[planet.id]);
    if (!result.success || !result.newSliders) return false;
    livePlanetSliders = { ...livePlanetSliders, [planet.id]: result.newSliders };
    for (const k of Object.keys(result.newSliders) as SliderKey[]) {
      queuePlanetUpdate(planet.id, k, result.newSliders[k]);
    }
    return true;
  }

  /**
   * Apply a fix to an eco-related waste warning.
   */
  function fixEcoWarning(warning: WasteWarning) {
    if (!applyEcoFix(warning)) return;
    const idx = wasteWarnings.indexOf(warning);
    if (idx !== -1) {
      const updated = [...wasteWarnings];
      updated.splice(idx, 1);
      wasteWarnings = updated;
      if (updated.length === 0) {
        wasteModalOpen = false;
      }
    }
  }

  /**
   * Apply fixes to all eco-related warnings currently shown in the modal.
   */
  function fixAllWarnings() {
    let remaining: WasteWarning[] = [];
    for (const warning of wasteWarnings) {
      if (warning.sliderKey === 'ecoResources' && warning.suggestedFixValue !== undefined) {
        if (!applyEcoFix(warning)) {
          remaining.push(warning);
        }
      } else {
        remaining.push(warning);
      }
    }
    wasteWarnings = remaining;
    if (remaining.length === 0) {
      wasteModalOpen = false;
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

  /** Number of colony pods to land — per owned planet (planet id → count). */
  let landPodCounts = $state<Record<number, number>>({});

  /** Initialise/clamp pod count selection when colony pod availability or planets changes. */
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

  /** Handle landing colonists from pod ships onto an owned planet. */
  async function handleLandColonists(planetId: number) {
    const count = landPodCounts[planetId] ?? 1;
    const shipIds = colonyPodShipsAtStar.slice(0, count).map((s) => s.id);
    if (shipIds.length === 0) return;
    loading = true;
    error = '';
    try {
      await api.landColonists({
        currentPlayer: $currentPlayerId,
        planet_id: planetId,
        ship_ids: shipIds,
      });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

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

  let invadeCounts = $state<Record<number, number>>({});

  const computedSelectedTroopCount = (planetId: number): number => {
    return computeSelectedTroopCountFn(
      planetId,
      invadeCounts,
      troopPodShipsNotOnSelectedPlanet,
      $gameConfig.shipComponents
    );
  };

  /** Send selected troop pod ships to orbit the target enemy planet. */
  async function handleLandTroops(targetPlanetId: number) {
    const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
    const targetPlanet = allPlanets.find((p) => p.id === targetPlanetId);
    if (targetPlanet?.owner_id != null && !checkWarState(targetPlanet.owner_id)) {
      const confirmed = await new Promise<boolean>((resolve) => {
        confirmPending = {
          message: `You are not at war with ${opponentName(targetPlanet.owner_id!)}. Invading their planet will likely trigger hostilities and severely damage diplomatic relations. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
    }
    const count = invadeCounts[targetPlanetId] ?? 1;
    loading = true;
    error = '';
    try {
      const shipIds = troopPodShipsNotOnSelectedPlanet.slice(0, count).map((s) => s.id);
      await api.landTroops({
        currentPlayer: $currentPlayerId,
        ship_ids: shipIds,
        dest_planet_id: targetPlanetId,
      });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /** Net credits per turn (income from GDP - ship upkeep) */
  const allPlanetsForEconomy = $derived([...$ownedPlanets, ...$exploredPlanets]);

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
    )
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

  $effect(() => {
    ensureSpeciesSelections($gameConfig.species, settingsNumPlayers);
  });

  $effect(() => {
    if ($toasts.length > 0) {
      researchOpen = true;
    }
  });

  /** Reset livePlanetSliders when the turn advances so that ship production
   * calculations use server slider values (which may have been auto-shifted). */
  let prevTurn = $state(0);
  $effect(() => {
    if ($turn !== prevTurn) {
      prevTurn = $turn;
      livePlanetSliders = {};
      restoreSidebarScroll();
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
        handleMoveCancel();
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

  function getHighlightForPlanetFn(planetId: number): SliderKey | null {
    return getHighlightForPlanet(wasteWarnings, planetId);
  }

  /** Whether the currently selected star has ship production waste warnings. */
  const shipWaste = $derived(computeShipWasteMap(wasteWarnings));

  /** Re-run waste detection after a build-queue mutation (build, remove, reorder). */
  function refreshWasteWarnings() {
    if (!$currentPlayerData) return;
    const newWarnings = detectWasteWarnings({
      ownedPlanets: $ownedPlanets,
      currentPlayerData: $currentPlayerData,
      planetSpecials: $gameConfig.planetSpecials,
      buildQueues: $gameConfig.shipBuildQueues,
      researchState: $researchState,
      hullSizes: $gameConfig.hullSizes,
      shipComponents: $gameConfig.shipComponents,
      livePlanetSliders,
    });
    wasteWarnings = newWarnings;
    if (newWarnings.length === 0) {
      wasteModalOpen = false;
    }
  }
</script>

<main>
  <div class="toast-container">
    {#each $toasts as toast}
      <Toast message={toast.message} />
    {/each}
  </div>

  <AppHeader
    {loading}
    turn={$turn}
    currentPlayerData={$currentPlayerData}
    {creditsIncomePerTurn}
    {empireFocusSaving}
    battles={$battles}
    {menuOpen}
    onEndTurn={handleEndTurn}
    onToggleSettings={toggleSettings}
    onOpenResearch={() => (researchOpen = true)}
    onOpenPlanets={() => (planetsOpen = true)}
    onOpenShips={() => (shipsListOpen = true)}
    onOpenPlayers={() => (playersModalOpen = true)}
    onOpenFinances={() => (financesOpen = true)}
    onOpenBattles={openBattles}
    onSetEmpireFocus={setEmpireFocus}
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
          onselectstar={handleSelectStar}
          onstarselect={(id) => {
            handleSelectStar(id);
            activeTab = 'sidebar';
          }}
          onselectship={handleSelectShip}
          onmovetostar={handleMoveToStar}
          onmovecancel={handleMoveCancel}
          onrightclickships={handleRightClickShips}
          onselectenemyship={handleSelectEnemyShip}
          onhoverdeststar={handleHoverDestStar}
          ondeploytostar={handleDeployToStar}
          ondeploycancel={handleDeploymentCancel}
          ondeploymentstart={handleDeploymentStart}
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
          onSelectStar={handleSelectStar}
          onSelectPlanet={handleSelectPlanet}
          onSetSystemFocus={setSystemFocus}
          onSliderChange={(planetId, sliders) => {
            livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
          }}
          onColonize={handleColonize}
          onLandColonists={handleLandColonists}
          onLandTroops={handleLandTroops}
          onMoveStart={handleMoveStart}
          onMoveCancel={handleMoveCancel}
          onDeploymentStart={handleDeploymentStart}
          onDeploymentCancel={handleDeploymentCancel}
          onChangeAllStart={handleChangeAllStart}
          onChangeAllCancel={handleDeploymentCancel}
          onInterceptStart={handleInterceptStart}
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
      maxPlayers={MAX_PLAYERS}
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
      }}
    />
  {/if}

  {#if diplomacyModalOpponent && diplomacyModalState && $currentPlayerData}
    <DiplomacyModal
      player={$currentPlayerData}
      opponent={diplomacyModalOpponent}
      diplomaticState={diplomacyModalState}
      researchedTechs={$researchState?.visibleTechs ?? []}
      gameOver={$gameOver}
      onClose={() => (diplomacyModalOpponent = null)}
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
        handleMoveStart(ship);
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
          handleMoveStart(ships[0]);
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
      onDismiss={dismissWasteModal}
      onFixEcoWarning={fixEcoWarning}
      onFixAllWarnings={fixAllWarnings}
      onEndTurnAnyway={() => {
        dismissWasteModal(false);
        doEndTurn();
      }}
      onNavigateToWarning={navigateToWarning}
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
      onClose={() => (planetsOpen = false)}
      onSelectPlanet={(p: PlanetWithStats) => {
        handleSelectStar(p.star_id);
        handleSelectPlanet(p);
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
      currentPlayer={$currentPlayerId!}
      onClose={() => (shipsListOpen = false)}
      onselectstar={(starId) => {
        handleSelectStar(starId);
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
      onExecute={executeIntercept}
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

  <!-- Replay playback overlay -->
  {#if $replayStore && $replayStore.active}
    <ReplayOverlay />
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
