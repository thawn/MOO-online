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
  } from './stores/gameStore.js';
  import GameMap from './lib/GameMap.svelte';
  import DetectedShipModal from './lib/DetectedShipModal.svelte';
  import BattleModal from './lib/BattleModal.svelte';
  import BattleReportsModal from './lib/BattleReportsModal.svelte';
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
  import ShipPickerMenu from './lib/ShipPickerMenu.svelte';
  import InterceptModal from './lib/InterceptModal.svelte';
  import StarSidebar from './lib/StarSidebar.svelte';
  import type { PlanetWithStats, Ship, TechCategory, BattleResult, BattleReport, Player, PlayerPublic, Fleet } from '@mooo/shared';
  import { designHasColonyBase, designColonyPodPop, designHasTroopPods, designHasFTL, computeFleetTroops, computeShipAttack, calculateResearchOutput, computeTechBonuses, starDistance, formatKpc, isEnvironmentColonizable, detectResourceWaste, applySliderChange, ensureSliderSum, estimateEtaTurns, buildShipMenuEntriesWithAll, computeReachableStars, isWithinInterceptRange, computeTotalCreditGeneration, computeTotalUpkeep, computeEmergencyFunding, computeStarShipOutputs } from '@mooo/shared';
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
  let empireFocusSaving = $state(false);
  /** On narrow screens, which tab to show: 'map' or 'sidebar'. */
  let activeTab = $state<'map' | 'sidebar'>('map');
  /** Whether the hamburger menu dropdown is open (narrow screens only). */
  let menuOpen = $state(false);
  let settingsNumStars = $state(50);

  let settingsNumPlayers = $state(2);

  let settingsGalaxyAge = $state('average');

  let settingsAvgPlanets = $state(5);

  /** Persisted in localStorage so the checkbox reflects the saved preference. */
  let settingsAutoFixEcology = $state(
    (() => {
      try {
        const v = localStorage.getItem('mooo_auto_fix_ecology');
        if (v === '1' || v === 'true') return true;
        if (v === '0' || v === 'false') return false;
      } catch { /* ignore */ }
      return false;
    })()
  );

  $effect(() => {
    // Persist settingsAutoFixEcology to localStorage on change
    try {
      localStorage.setItem('mooo_auto_fix_ecology', settingsAutoFixEcology ? '1' : '0');
    } catch { /* ignore */ }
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
      } catch { /* ignore */ }
    }
  }

  /** Restore sidebar scrollTop from localStorage for the active star system after DOM updates settle. */
  async function restoreSidebarScroll() {
    await tick();
    if (sidebarEl && selectedStar !== null) {
      try {
        const raw = localStorage.getItem(sidebarScrollKeyPrefix + selectedStar);
        sidebarEl.scrollTop = raw ? (Number(raw) || 0) : 0;
      } catch { /* ignore */ }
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
    if ($battles.length === 1 && !($battles[0] as import('@mooo/shared').BattleResult).partialObservation) {
      openBattle($battles[0]);
    } else {
      battlesListOpen = true;
    }
  }

  /** Open battle modals without marking any as read (used for auto-open at turn start). */
  function openBattlesView() {
    if ($battles.length === 1 && !($battles[0] as import('@mooo/shared').BattleResult).partialObservation) {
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

  function buildPlayerNameMap(player: Player, opponents: PlayerPublic[]): Record<number, string> {
    const map: Record<number, string> = { [player.id]: player.name };
    opponents.forEach((o) => { map[o.id] = o.name; });
    return map;
  }
  /** Reference to hidden file input for loading replay JSON files. */
  let replayFileInput: HTMLInputElement | undefined;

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
    // Use untrack to read selectedSpecies without registering it as a reactive
    // dependency — this prevents the $effect that calls this function from
    // looping when ensureSpeciesSelections writes back to selectedSpecies.
    const current = untrack(() => selectedSpecies);
    let next = current.slice();
    while (next.length < playerCount) {
      next = [...next, speciesPool[0]];
    }
    if (next.length > playerCount) {
      next = next.slice(0, playerCount);
    }
    next = next.map((name) => (speciesPool.includes(name) ? name : speciesPool[0]));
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
    (window as any).__selectStar = (id: number) => { flushSync(() => handleSelectStar(id)); };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__getDebugState = () => ({
      selectedStar,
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
    (window as any).__openBattlesListForTest = () => { battlesListOpen = true; };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__closeBattle = () => { selectedBattle = null; };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__openBattlesList = () => { battlesListOpen = true; };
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
      (p) => p.star_id === selectedStar,
    );
    const planet = allForStar.find((p) => p.id === remembered) ?? allForStar[0] ?? null;
    selectedPlanetId = planet?.id ?? null;
    restoreSidebarScroll();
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
      const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(settingsNumPlayers || MIN_PLAYERS)));
      const stars = Math.max(players * MIN_STARS_PER_PLAYER, Math.min(MAX_STARS, Math.floor(settingsNumStars || 50)));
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
        settingsAvgPlanets,
      );
      selectedStar = null;
      selectedPlanetId = null;
      settingsOpen = false;
      selectHomeworld();
      try {
        localStorage.removeItem(sidebarScrollKeyPrefix + selectedStar);
      } catch { /* ignore */ }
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
      const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(settingsNumPlayers || MIN_PLAYERS)));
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
        'combat_arena',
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
      const starId = ship.location_type === 'planet'
        ? planetsById.get(ship.location_id)?.star_id ?? null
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
    if (interceptingShipId == null) return [];
    const interceptor = $ownShips.find((s) => s.id === interceptingShipId);
    if (!interceptor) return [];
    const ownShipIds = new Set($ownShips.map((s) => s.id));
    const dr = $currentPlayerData?.detection_range ?? 0;
    const sdr = $currentPlayerData?.ship_detection_range ?? 0;
    return $detectedShips.filter((target) => {
      if (target.location_type !== 'transit') return false;
      if (ownShipIds.has(target.id)) return false;
      if (target.owner_id === $currentPlayerId) return false;
      if (target.fleet_id != null && $fleets?.some((f) => f.owner_id === $currentPlayerId && f.id === target.fleet_id)) return false;
      if (!isWithinInterceptRange(interceptor, target, $stars, dr, sdr)) return false;
      return true;
    });
  });

  /** Execute the interception against the selected target. */
  async function executeIntercept() {
    if (interceptingShipId == null || interceptTargetShipId == null) return;
    if (loading) return;
    loading = true;
    try {
      const res = await api.intercept({
        currentPlayer: $currentPlayerId,
        ship_id: interceptingShipId,
        target_ship_id: interceptTargetShipId,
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
    const designsById = new Map($gameConfig.shipDesigns.map((d) => [d.id, d]));
    for (const s of ships) {
      if (s.design && !designsById.has(s.design_id)) {
        designsById.set(s.design_id, s.design);
      }
    }
    const canMoveShip = (s: Ship): boolean => {
      const d = s.design ?? designsById.get(s.design_id);
      return !!d && designHasFTL(d);
    };

    if (ships.length === 1) {
      handleMoveStart(ships[0]);
    } else if (ships.length > 1) {
      const menuEntries = buildShipMenuEntriesWithAll(ships, $fleets ?? [], canMoveShip);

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
   * Handle hovering over a destination star in move mode.
   */
  function handleHoverDestStar(starId: number | null) {
    hoverDestStar = starId;
  }

  /**
   * Issue a move order to the selected destination star and reload state.
   */
   async function handleMoveToStar(destStarId: number) {
    if (movingShipId == null) return;
    const shipId = movingShipId;
    movingShipId = null;
    hoverDestStar = null;
    loading = true;
    error = '';
    try {
      await api.moveShip({ currentPlayer: $currentPlayerId, ship_id: shipId, dest_star_id: destStarId });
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
    const studiedTechs = $researchState.visibleTechs.filter(
      (t) => $researchState.researchedTechIds.includes(t.id),
    );
    const techBonusesR = computeTechBonuses(studiedTechs);
    // Merge live slider overrides so waste detection reflects the user's
    // current slider positions, not just the last persisted server state.
    const effectivePlanets = (planet: (typeof $ownedPlanets)[0]) =>
      livePlanetSliders[planet.id]
        ? { ...planet, ...livePlanetSliders[planet.id] }
        : planet;
    const warnings = detectResourceWaste({
      planets: $ownedPlanets.map(effectivePlanets),
      player: $currentPlayerData,
      planetSpecials: $gameConfig.planetSpecials,
      buildQueues: $gameConfig.shipBuildQueues,
      research: $researchState,
      techBonuses: techBonusesR,
      hullSizes: $gameConfig.hullSizes,
      shipComponents: $gameConfig.shipComponents,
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
    if (!warning.planetId || !warning.suggestedFixValue || warning.sliderKey !== 'ecoResources') return false;
    const planet = $ownedPlanets.find((p) => p.id === warning.planetId);
    if (!planet) return false;
    const sliders = livePlanetSliders[planet.id]
      ? { ...livePlanetSliders[planet.id] }
      : {
          shipResources: planet.shipResources,
          defenseResources: planet.defenseResources,
          industryResources: planet.industryResources,
          ecoResources: planet.ecoResources,
          researchResources: planet.researchResources,
        };
    const focus = planet.focus as SliderKey;
    const fixed = applySliderChange(sliders, 'ecoResources', warning.suggestedFixValue, focus, new Set());
    try {
      ensureSliderSum(fixed);
    } catch {
      return false;
    }
    livePlanetSliders = { ...livePlanetSliders, [planet.id]: fixed };
    for (const k of Object.keys(fixed) as SliderKey[]) {
      queuePlanetUpdate(planet.id, k, fixed[k]);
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
  const exploredStarIds = $derived(
    new Set([...$ownedPlanets, ...$exploredPlanets].map((p) => p.star_id)),
  );

  // Planets in the currently selected star system
  const starPlanets = $derived(selectedStar !== null
    ? [...$ownedPlanets, ...$exploredPlanets]
        .filter((p) => p.star_id === selectedStar)
        .sort((a, b) => a.id - b.id)
    : []);

  // Effective star for sidebar: hovered dest in move mode, otherwise selected star
   const sidebarStar = $derived(
    movingShipId != null ? (hoverDestStar ?? selectedStar) : selectedStar
  );

  const sidebarStarData = $derived(
    sidebarStar !== null ? ($stars.find((s) => s.id === sidebarStar) ?? null) : null
  );

  const sidebarStarPlanets = $derived(sidebarStar !== null
    ? [...$ownedPlanets, ...$exploredPlanets]
        .filter((p) => p.star_id === sidebarStar)
        .sort((a, b) => a.id - b.id)
    : []);

  // Selected star object
  const selectedStarData = $derived(
    selectedStar !== null ? ($stars.find((s) => s.id === selectedStar) ?? null) : null
  );

  // Owned star ids (where current player has at least one planet)
  const ownedStarIds = $derived(new Set($ownedPlanets.map((p) => p.star_id)));

  // Star IDs reachable from player territory for stranded ship detection
  const reachableStarIds = $derived.by(() => {
    const maxRange = $currentPlayerData?.max_ship_range ?? 0;
    if (!maxRange || !$stars.length) return new Set<number>();
    const ownedArr = [...ownedStarIds];
    const excluded = new Set(
      ownedArr.filter((starId) =>
        $detectedShips.some(
          (s) =>
            s.owner_id !== $currentPlayerId &&
            s.location_type === 'star' &&
            s.location_id === starId &&
            s.is_blockading,
        ),
      ),
    );
    return computeReachableStars($stars, ownedArr, maxRange, excluded);
  });

  /** Whether the current player owns at least one planet in the sidebar star system. */
  const sidebarStarIsOwned = $derived(
    sidebarStarData !== null && ownedStarIds.has(sidebarStarData.id),
  );

  // Distance to nearest owned star system, in kpc. Null if selected star IS owned by current player.
  const nearestOwnedDistStr = $derived.by(() => {
    if (selectedStarData === null) return null;
    if (ownedStarIds.has(selectedStarData.id)) return null;
    const ownedStars = $stars.filter((s) => ownedStarIds.has(s.id));
    if (ownedStars.length === 0) return null;
    let minDist = Infinity;
    for (const star of ownedStars) {
      const d = starDistance(selectedStarData, star);
      if (d < minDist) minDist = d;
    }
    return minDist === Infinity ? null : formatKpc(minDist, $gameConfig.galaxyScale);
  });

  // Always the live/fresh planet object from the store — auto-updates after end turn
  const selectedPlanet = $derived(
    selectedPlanetId !== null
      ? (starPlanets.find((p) => p.id === selectedPlanetId) ?? null)
      : null
  );

  /**
   * The first own colony ship present at the selected star (or null).
   * Used to show the Colonize button on unowned planets.
   */
    const colonyShipAtStar = $derived(
     (() => {
       if (selectedStar === null) return null;
       const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
       const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
       const candidates = $ownShips.filter((s) => {
         if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
         const shipStarId = s.location_type === 'planet'
           ? planetsById.get(s.location_id)?.star_id ?? null
           : s.location_id;
         if (!s.design || !designHasColonyBase(s.design)) return false;
         return shipStarId === selectedStar;
       }).sort((a, b) => (designHasFTL(a.design!) ? 1 : 0) - (designHasFTL(b.design!) ? 1 : 0));
       return candidates[0] ?? null;
     })()
   );

  /** Whether the selected planet's environment is colonizable by the current player */
  const isColonizable = $derived(
    selectedPlanet !== null && $currentPlayerData !== null
      ? isEnvironmentColonizable(selectedPlanet.environment, $currentPlayerData)
      : false
  );

  /** Colony pod ships at the selected star owned by the current player. */
   const colonyPodShipsAtStar = $derived((() => {
    if (selectedStar === null) return [];
    const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
    const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
    const designIds = new Map($gameConfig.shipDesigns.map((d) => [d.id, d]));
    return $ownShips.filter((s) => {
      if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
      const shipStarId = s.location_type === 'planet'
        ? planetsById.get(s.location_id)?.star_id ?? null
        : s.location_id;
      if (shipStarId !== selectedStar) return false;
      const design = s.design ?? designIds.get(s.design_id);
      return !!design && designColonyPodPop(design, $gameConfig.shipComponents) > 0;
    }).sort((a, b) => {
      const aDesign = a.design ?? designIds.get(a.design_id);
      const bDesign = b.design ?? designIds.get(b.design_id);
      return (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0);
    });
  })());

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
      await api.landColonists({ currentPlayer: $currentPlayerId, planet_id: planetId, ship_ids: shipIds });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

   /** Troop pod ships at the selected star owned by the current player. */
   const troopPodShipsAtStar = $derived((() => {
    if (selectedStar === null) return [];
    const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
    const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
    const designIds = new Map($gameConfig.shipDesigns.map((d) => [d.id, d]));
    return $ownShips.filter((s) => {
      if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
      const shipStarId = s.location_type === 'planet'
        ? (s.star_id ?? planetsById.get(s.location_id)?.star_id)
        : s.location_id;
      if (shipStarId !== selectedStar) return false;
      const design = s.design ?? designIds.get(s.design_id);
      return !!design && designHasTroopPods(design);
    }).sort((a, b) => {
      const aDesign = a.design ?? designIds.get(a.design_id);
      const bDesign = b.design ?? designIds.get(b.design_id);
      return (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0);
    });
  })());

  /** Troop ships already orbiting the currently selected planet. */
  const troopPodShipsOnSelectedPlanet = $derived((() => {
    if (selectedPlanet === null || troopPodShipsAtStar.length === 0) return [];
    return troopPodShipsAtStar.filter((s) => s.location_type === 'planet' && s.location_id === selectedPlanet.id);
  })());

  /** Troop ships at the star but not yet orbiting any planet. */
  const troopPodShipsNotOnSelectedPlanet = $derived((() => {
    if (selectedPlanet === null) return [];
    return troopPodShipsAtStar.filter((s) => s.location_type !== 'planet');
  })());

  /** Total troop count across all troop pod ships at the selected star. */
  const selectedStarTroopCount = $derived(
    computeFleetTroops(troopPodShipsAtStar, $gameConfig.shipComponents)
  );

  /** Set of planet IDs whose star systems contain enemy combat ships (blocks invasion). */
  const enemyCombatPlanetIds = $derived(new Set<number>(
    (() => {
      const allPlanets = [...$ownedPlanets, ...$exploredPlanets];
      const result = new Set<number>();
      for (const s of $detectedShips) {
        if (s.location_type === 'transit' || !s.design) continue;
        if (computeShipAttack(s.design.components, $gameConfig.shipComponents) <= 0) continue;
        if (s.location_type === 'planet') {
          result.add(s.location_id);
        } else if (s.location_type === 'star') {
          // Block invasion for all planets in this star system
          for (const p of allPlanets) {
            if (p.star_id === s.location_id) result.add(p.id);
          }
        }
      }
      return result;
    })()
  ));

  let invadeCounts = $state<Record<number, number>>({});

  const computedSelectedTroopCount = (planetId: number): number => {
    const count = invadeCounts[planetId] ?? 1;
    const available = troopPodShipsNotOnSelectedPlanet;
    const selected = available.slice(0, count);
    return computeFleetTroops(selected, $gameConfig.shipComponents);
  };

  /** Send selected troop pod ships to orbit the target enemy planet. */
  async function handleLandTroops(targetPlanetId: number) {
    const count = invadeCounts[targetPlanetId] ?? 1;
    loading = true;
    error = '';
    try {
      const shipIds = troopPodShipsNotOnSelectedPlanet.slice(0, count).map((s) => s.id);
      await api.landTroops({ currentPlayer: $currentPlayerId, ship_ids: shipIds, dest_planet_id: targetPlanetId });
      await gameStore.load($currentPlayerId);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  /** Net credits per turn (income from GDP - ship upkeep) */
  const creditsIncomePerTurn = $derived(
    (() => {
      if (!$currentPlayerData) return 0;
      const studiedTechs = $researchState.visibleTechs.filter(
        (t) => $researchState.researchedTechIds.includes(t.id),
      );
      const techBonuses = computeTechBonuses(studiedTechs);
      const creditIncome = computeTotalCreditGeneration(
        $ownedPlanets,
        $currentPlayerData,
        $gameConfig.planetSpecials,
        techBonuses,
      );

      const ownedPlanetIds = new Set($ownedPlanets.map((p) => p.id));
      const ownedStarIds = new Set($ownedPlanets.map((p) => p.star_id));
      const upkeep = computeTotalUpkeep(
        $ownShips.map((s) => ({ ...s, design: s.design })),
        ownedPlanetIds,
        ownedStarIds,
        $gameConfig.hullSizes,
        $gameConfig.shipComponents,
      );

      return creditIncome - upkeep;
    })()
  );

  /** Per-star PP consumed by emergency funding (from shared, matches server logic). */
  const emergencyFundingPpByStar = $derived(
    (() => {
      const ppConsumed = new Map<number, number>();
      const postNetBalance = ($currentPlayerData?.credits ?? 0) + creditsIncomePerTurn;
      if (postNetBalance >= 0) return ppConsumed;
      const studiedTechs = $researchState.visibleTechs.filter(
        (t) => $researchState.researchedTechIds.includes(t.id),
      );
      const techBonuses = computeTechBonuses(studiedTechs);
      const planetsByStar = new Map<number, typeof $ownedPlanets>();
      for (const p of $ownedPlanets) {
        const group = planetsByStar.get(p.star_id) ?? [];
        group.push(p);
        planetsByStar.set(p.star_id, group);
      }
      const starOutputs = computeStarShipOutputs(planetsByStar, $currentPlayerData!, techBonuses, $gameConfig.planetSpecials);
      const result = computeEmergencyFunding(-postNetBalance, starOutputs);
      return result.starPpConsumed;
    })()
  );

  /** Live research output incorporating local slider overrides */
  const liveResearchPerTurn = $derived(
    (() => {
      if (!$currentPlayerData) return 0;
      const studiedTechs = $researchState.visibleTechs.filter(
        (t) => $researchState.researchedTechIds.includes(t.id),
      );
      const techBonuses = computeTechBonuses(studiedTechs);
      let total = 0;
      for (const planet of $ownedPlanets) {
        const overrides = livePlanetSliders[planet.id];
        const effective = overrides
          ? { ...planet, researchResources: overrides.researchResources }
          : planet;
        total += calculateResearchOutput(effective, $currentPlayerData, $gameConfig.planetSpecials, techBonuses);
      }
      return total;
    })()
  );

  /** Map player id -> empire color */
  const playerColors = $derived(
    (() => {
      const map: Record<number, string> = {};
      if ($currentPlayerData) map[$currentPlayerData.id] = $currentPlayerData.color;
      for (const opp of $opponents) map[opp.id] = opp.color;
      return map;
    })()
  );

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
       const hasOwnUnread = $battles.some(
         (b) => !b.read && !b.observed
       );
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

  function getHighlightForPlanet(planetId: number): SliderKey | null {
    const warn = wasteWarnings.find((w) => w.planetId === planetId && w.sliderKey);
    return warn?.sliderKey ?? null;
  }

   /** Whether the currently selected star has ship production waste warnings. */
  const shipWaste = $derived(new Map(wasteWarnings.filter(w => w.starId != null && (w.type === 'ship-no-queue' || w.type === 'ship-excess')).map(w => [w.starId!, true])));

  /** Re-run waste detection after a build-queue mutation (build, remove, reorder). */
  function refreshWasteWarnings() {
    if (!$currentPlayerData) return;
    const studiedTechs = $researchState.visibleTechs.filter(
      (t) => $researchState.researchedTechIds.includes(t.id),
    );
    const techBonusesR = computeTechBonuses(studiedTechs);
    const effectivePlanets = (planet: (typeof $ownedPlanets)[0]) =>
      livePlanetSliders[planet.id]
        ? { ...planet, ...livePlanetSliders[planet.id] }
        : planet;
    const newWarnings = detectResourceWaste({
      planets: $ownedPlanets.map(effectivePlanets),
      player: $currentPlayerData,
      planetSpecials: $gameConfig.planetSpecials,
      buildQueues: $gameConfig.shipBuildQueues,
      research: $researchState,
      techBonuses: techBonusesR,
      hullSizes: $gameConfig.hullSizes,
      shipComponents: $gameConfig.shipComponents,
    });

    // Replace all warnings with fresh detection. Previously dismissed
    // warnings will naturally re-appear if they're still valid — user
    // dismisses are only meaningful within the current turn's modal context.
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
    onOpenResearch={() => researchOpen = true}
    onOpenPlanets={() => planetsOpen = true}
    onOpenShips={() => shipsListOpen = true}
    onOpenPlayers={() => playersModalOpen = true}
    onOpenFinances={() => financesOpen = true}
    onOpenBattles={openBattles}
    onSetEmpireFocus={setEmpireFocus}
    onToggleMenu={() => menuOpen = !menuOpen}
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
      onDismiss={() => victoryDismissed = true}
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
            movingShipId={movingShipId}
            reachableStarIds={reachableStarIds}
            onselectstar={handleSelectStar}
            onstarselect={(id) => { handleSelectStar(id); activeTab = 'sidebar'; }}
            onselectship={handleSelectShip}
            onmovetostar={handleMoveToStar}
            onmovecancel={handleMoveCancel}
            onrightclickships={handleRightClickShips}
            onselectenemyship={handleSelectEnemyShip}
            onhoverdeststar={handleHoverDestStar}
            ftlSpeed={$currentPlayerData?.ftl_speed ?? 0.01}
            maxShipRange={$currentPlayerData?.max_ship_range ?? 0.1}
            selectedStar={selectedStar}
          />
      </section>

      <aside class="sidebar" bind:this={sidebarEl} onscroll={onSidebarScroll} class:layout-hidden={activeTab === 'map'}>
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
          onInterceptStart={handleInterceptStart}
          onBuildComplete={refreshWasteWarnings}
          onStarRename={(starId, name) => queueStarUpdate(starId, 'name', name)}
          onPlanetRename={(planetId, name) => queuePlanetUpdate(planetId, 'name', name)}
          onLandPodCountChange={(planetId, count) => { landPodCounts = { ...landPodCounts, [planetId]: count }; }}
          onInvadeCountChange={(planetId, count) => { invadeCounts = { ...invadeCounts, [planetId]: count }; }}
          {getHighlightForPlanet}
          {computedSelectedTroopCount}
        />
      </aside>

      <nav class="bottom-tabs">
        <button
          class="tab-btn"
          class:active={activeTab === 'map'}
          onclick={() => activeTab = 'map'}
        >Galaxy Map</button>
        <button
          class="tab-btn"
          class:active={activeTab === 'sidebar'}
          onclick={() => activeTab = 'sidebar'}
        >Star System</button>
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
      onNumStarsChange={(v) => settingsNumStars = v}
      onNumPlayersChange={(v) => settingsNumPlayers = v}
      onGalaxyAgeChange={(v) => settingsGalaxyAge = v}
      onAvgPlanetsChange={(v) => settingsAvgPlanets = v}
      onAutoFixEcologyChange={(v) => settingsAutoFixEcology = v}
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
      onClose={() => playersModalOpen = false}
    />
  {/if}


  {#if shipPickerMenu}
    <ShipPickerMenu
      menu={shipPickerMenu}
      ownShips={$ownShips}
      {loading}
      onClose={() => { shipPickerMenu = null; movingShipId = null; }}
      onMoveStart={(ship) => { handleMoveStart(ship); shipPickerMenu = null; }}
      onCombineAndMove={async (ships) => {
        shipPickerMenu = null;
        loading = true;
        error = '';
        try {
          await api.combineShips({ currentPlayer: $currentPlayerId, ship_ids: ships.map((s) => s.id) });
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
      onEndTurnAnyway={() => { dismissWasteModal(false); doEndTurn(); }}
      onNavigateToWarning={navigateToWarning}
      onAutoFixEcologyChange={(v) => settingsAutoFixEcology = v}
    />
  {/if}

  {#if researchOpen && $currentPlayerData}
    <ResearchModal
      research={$researchState}
      liveResearchPerTurn={liveResearchPerTurn}
      researchChance={$currentPlayerData!.research_chance}
      currentPlayer={$currentPlayerId!}
      onClose={() => researchOpen = false}
      onOpenTechTree={(cat: TechCategory) => { techTreeCategory = cat; }}
      highlightCategory={wasteHighlightCat}
    />
  {/if}

  {#if techTreeCategory && researchOpen && $currentPlayerData}
    <TechTreeModal
      research={$researchState}
      currentPlayer={$currentPlayerId!}
      category={techTreeCategory}
      onClose={() => techTreeCategory = null}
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
       playerColors={playerColors}
       shipDesigns={$gameConfig.shipDesigns}
       shipComponents={$gameConfig.shipComponents}
       ownShips={$ownShips}
       detectedShips={$detectedShips}
       opponents={$opponents}
       onClose={() => planetsOpen = false}
      onSelectPlanet={(p: PlanetWithStats) => {
        handleSelectStar(p.star_id); handleSelectPlanet(p);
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
      onClose={() => shipsListOpen = false}
      onselectstar={(starId) => { handleSelectStar(starId); shipsListOpen = false; }}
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
      onClose={() => financesOpen = false}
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
    {@const enemyShip = selectedEnemyShip}
    {@const enemyOpponent = $opponents.find((o) => o.id === enemyShip.owner_id) ?? null}
    {@const enemySpecies = enemyOpponent?.species ?? ''}
    {@const enemyFtlSpeed = enemySpecies ? ($gameConfig.speciesFtlSpeeds[enemySpecies] ?? 0) : 0}
    {@const etaTurns = (() => {
      if (enemyShip.location_type !== 'transit' || enemyShip.dest_star_id == null || !enemyFtlSpeed) return null;
      const originStar = $stars.find((s) => s.id === enemyShip.location_id);
      const destStar = $stars.find((s) => s.id === enemyShip.dest_star_id);
      if (!originStar || !destStar) return null;
      return estimateEtaTurns(enemyShip, originStar, destStar, enemyFtlSpeed);
    })()}
    <DetectedShipModal
      ship={enemyShip}
      ownerName={enemyOpponent?.name ?? 'Unknown'}
      ownerColor={enemyOpponent?.color ?? '#888888'}
      starName={enemyShip.location_type === 'transit' && enemyShip.dest_star_id != null
        ? $stars.find((s) => s.id === enemyShip.dest_star_id)?.name
        : $stars.find((s) => s.id === enemyShip.location_id)?.name}
      etaTurns={etaTurns}
      onclose={() => selectedEnemyShip = null}
    />
  {/if}

  <!-- Battle reports list modal -->
  {#if battlesListOpen}
    <BattleReportsModal
      battles={$battles}
      playerNames={$currentPlayerData ? { ...buildPlayerNameMap($currentPlayerData, $opponents) } : {}}
      onclose={closeBattlesList}
      onselect={(battle) => openBattle(battle)}
      onpartialselect={(battle) => openPartialBattle(battle)}
    />
  {/if}

  <!-- Battle detail modal -->
  {#if selectedBattle}
    <BattleModal
      battle={selectedBattle}
      playerNames={$currentPlayerData ? { ...buildPlayerNameMap($currentPlayerData, $opponents) } : {}}
      onclose={closeBattle}
      battles={$battles}
      onnavigate={(battle) => openBattle(battle)}
    />
  {/if}

  <!-- Intercept target picker modal -->
  {#if interceptingShipId !== null}
    <InterceptModal
      {interceptTargets}
      {interceptTargetShipId}
      opponents={$opponents}
      onSelectTarget={(id) => interceptTargetShipId = id}
      onExecute={executeIntercept}
      onClose={() => interceptingShipId = null}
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
