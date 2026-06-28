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
  import PlanetPanel from './lib/PlanetPanel.svelte';

  import ShipPanel from './lib/ShipPanel.svelte';
  import DetectedShipModal from './lib/DetectedShipModal.svelte';
  import BattleModal from './lib/BattleModal.svelte';
  import BattleReportsModal from './lib/BattleReportsModal.svelte';
  import PlayerInfo from './lib/PlayerInfo.svelte';
  import PlayersModal from './lib/PlayersModal.svelte';
  import ImageWithFallback from './lib/ImageWithFallback.svelte';
  import InlineRename from './lib/InlineRename.svelte';
  import Toast from './lib/Toast.svelte';
import ResearchModal from './lib/ResearchModal.svelte';
import VictoryScreen from './lib/VictoryScreen.svelte';
  import TechTreeModal from './lib/TechTreeModal.svelte';
  import PlanetsModal from './lib/PlanetsModal.svelte';

  import ShipListModal from './lib/ShipsModal.svelte';
  import FinancesModal from './lib/FinancesModal.svelte';
import ReplayOverlay from './lib/ReplayOverlay.svelte';
import type { ShipDesign, ShipComponent } from '@mooo/shared';
  import type { PlanetWithStats, Ship, TechCategory, BattleResult, BattleReport, Player, PlayerPublic, Fleet } from '@mooo/shared';
  import { designHasColonyBase, designColonyPodPop, designHasTroopPods, designHasFTL, computeFleetTroops, computeShipAttack, getPlanetSizeClass, getEnvironmentTier, calculatePlanetStats, calculateResearchOutput, computeTechBonuses, starDistance, formatKpc, isEnvironmentColonizable, detectResourceWaste, applySliderChange, ensureSliderSum, estimateEtaTurns, buildShipMenuEntries, buildShipMenuEntriesWithAll, computeReachableStars, getBlockadingPlayerIds, isWithinInterceptRange, computeTotalCreditGeneration, computeTotalUpkeep, computeShipUpkeep, SHIP_UPKEEP_CONFIG, computeEmergencyFunding, computeStarShipOutputs } from '@mooo/shared';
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

  const FOCUS_LABELS: Record<string, string> = {
    industryResources: 'Industry',
    ecoResources: 'Ecology',
    researchResources: 'Research',
    shipResources: 'Ships',
    defenseResources: 'Defense',
  };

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
    const first = wasteWarnings[0];
    if (!navigate) {
      wasteHighlightCat = null;
      return;
    }
    if (!first) return;
    if (first.researchCategory) {
      wasteHighlightCat = first.researchCategory;
      researchOpen = true;
      return;
    }
    if (first.starId !== undefined) {
      handleSelectStar(first.starId);
      if (first.planetId !== undefined) {
        const p = [...$ownedPlanets, ...$exploredPlanets].find((pl) => pl.id === first.planetId);
        if (p) handleSelectPlanet(p);
      }
    }
  }

  /** Navigate to the warning's planet panel or research modal (for clicking on a warning item). */
  function navigateToWarning(warning: WasteWarning) {
    if (warning.researchCategory) {
      wasteHighlightCat = warning.researchCategory;
      researchOpen = true;
      return;
    }
    if (warning.starId !== undefined) {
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

  /** Colony ship at the selected star that has a colony base */
  const colonyShipForPlanet = $derived(
    colonyShipAtStar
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

  <header>
    <h1>Master of Orion Online</h1>
    <div class="header-controls">
      <button class="credits-btn mobile-credits-btn" onclick={() => financesOpen = true} disabled={loading} title="Empire Finances">
        <span class="coin-icon">&#x1F4B0;</span>
        <span class="credits-value {(() => { const b = ($currentPlayerData?.credits ?? 0) + creditsIncomePerTurn; return b < 0 ? 'emergency-active' : '' })()}">{$currentPlayerData ? ($currentPlayerData.credits ?? 0).toFixed(1) : '0.0'}</span>
        <span class="credits-income {creditsIncomePerTurn >= 0 ? 'income-positive' : 'income-negative'}">
          {creditsIncomePerTurn >= 0 ? '▲' : '▼'} {creditsIncomePerTurn >= 0 ? '+' : ''}{creditsIncomePerTurn.toFixed(1)}
        </span>
      </button>
      <button class="primary mobile-end-turn" onclick={handleEndTurn} disabled={loading}>
        End Turn ({$turn})
      </button>
      <div class="buttons">
        <button onclick={() => toggleSettings(true)} disabled={loading} aria-label="Settings" title="Settings" class="settings-btn">⚙</button>
        <button onclick={() => playersModalOpen = true} disabled={loading}>
          <span class="btn-icon">👥</span>
          <span class="btn-label">Players</span>
        </button>
        <button onclick={() => researchOpen = true} disabled={loading}>
          <span class="btn-icon">🔬</span>
          <span class="btn-label">Research</span>
        </button>
        <button onclick={() => planetsOpen = true} disabled={loading}>
          <span class="btn-icon">🪐</span>
          <span class="btn-label">Planets</span>
        </button>
        <button onclick={() => shipsListOpen = true} disabled={loading}>
          <span class="btn-icon">🚀</span>
          <span class="btn-label">Ships</span>
        </button>
        <button class="battles-btn {$battles.length > 0 ? 'has-battles' : ''}" onclick={openBattles}>
          Battles
          {#if $battles.some((b) => !b.read)}
          <span class="battle-count">{$battles.filter((b) => !b.read).length}</span>
          {/if}
        </button>
        <span class="empire-focus-header-btn">
          <span class="empire-focus-label">Empire focus: </span>
          <span class="empire-focus-value">
            {$currentPlayerData ? (FOCUS_LABELS[$currentPlayerData.empire_focus] ?? $currentPlayerData.empire_focus) : 'Industry'}
          </span>
          <select
            class="empire-focus-select"
            value={$currentPlayerData?.empire_focus ?? 'industryResources'}
            disabled={loading || empireFocusSaving}
            onchange={(e) => setEmpireFocus((e.target as HTMLSelectElement).value)}
          >
            <option value="industryResources">Industry</option>
            <option value="ecoResources">Ecology</option>
            <option value="researchResources">Research</option>
            <option value="shipResources">Ships</option>
            <option value="defenseResources">Defense</option>
          </select>
        </span>
        <button class="credits-btn" onclick={() => financesOpen = true} disabled={loading} title="Empire Finances">
            <span class="coin-icon">&#x1F4B0;</span>
            <span class="credits-value {(() => { const b = ($currentPlayerData?.credits ?? 0) + creditsIncomePerTurn; return b < 0 ? 'emergency-active' : '' })()}">{$currentPlayerData ? ($currentPlayerData.credits ?? 0).toFixed(1) : '0.0'}</span>
            <span class="credits-income {creditsIncomePerTurn >= 0 ? 'income-positive' : 'income-negative'}">
              {creditsIncomePerTurn >= 0 ? '▲' : '▼'} {creditsIncomePerTurn >= 0 ? '+' : ''}{creditsIncomePerTurn.toFixed(1)}
            </span>
        </button>
        <button class="primary" onclick={handleEndTurn} disabled={loading}>
          End Turn ({$turn})
        </button>
      </div>
      <button class="hamburger-btn" onclick={() => menuOpen = !menuOpen} aria-label="Menu" aria-expanded={menuOpen}>
        <span></span>
        <span></span>
        <span></span>
      </button>
      {#if menuOpen}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div class="mobile-menu" role="navigation" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
          <button onclick={() => { toggleSettings(true); menuOpen = false; }}>⚙ Settings</button>
          <button onclick={() => { researchOpen = true; menuOpen = false; }}>🔬 Research</button>
          <button onclick={() => { playersModalOpen = true; menuOpen = false; }}>👥 Players</button>
          <button onclick={() => { planetsOpen = true; menuOpen = false; }}>🪐 Planets</button>
          <button onclick={() => { shipsListOpen = true; menuOpen = false; }}>🚀 Ships</button>
          <button onclick={() => { financesOpen = true; menuOpen = false; }}>Finances</button>
          <button onclick={() => { openBattles(); menuOpen = false; }}>
            Battles
            {#if $battles.some((b) => !b.read)}
              <span class="battle-count">{$battles.filter((b) => !b.read).length}</span>
            {/if}
          </button>
          <button onclick={() => { menuOpen = false; }}>
            Empire Focus
          </button>
        </div>
      {/if}
    </div>
  </header>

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
        {#if sidebarStarData !== null}
          <div class="star-tab" class:hovered-target={movingShipId != null && hoverDestStar !== null} onclick={() => { if (movingShipId == null) handleSelectStar(sidebarStarData.id); }} role="button" tabindex="0" onkeydown={(e) => { if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); if (movingShipId == null) handleSelectStar(sidebarStarData.id); } }}>
            <ImageWithFallback
              className="star-image star-image-tab"
              src="/images/stars/{sidebarStarData.type}.png"
              alt="{sidebarStarData.type} star"
              fallback="/images/stars/yellow.png"
            />
            <div class="tab-label">
              <span class="tab-name"><InlineRename value={sidebarStarData.name ?? ''} onSave={(n) => { if (movingShipId == null) queueStarUpdate(sidebarStarData.id, 'name', n); }} /></span>
              <span class="tab-type">{sidebarStarData.type.replace("-", " ")}</span>
              {#if movingShipId != null && hoverDestStar !== null}
                <span class="tab-distance">move target</span>
              {:else if nearestOwnedDistStr}
                <span class="tab-distance">{nearestOwnedDistStr} from nearest owned system</span>
              {/if}
            </div>
            {#if sidebarStarIsOwned && movingShipId == null}
              <div class="star-focus-wrapper">
                <label class="star-focus-label" for="star-focus-{sidebarStarData.id}">System focus:</label>
                <select
                  id="star-focus-{sidebarStarData.id}"
                  class="star-focus-select"
                  value={sidebarStarData.system_focus ?? ''}
                  disabled={systemFocusSaving}
                  onclick={(e) => e.stopPropagation()}
                  onchange={(e) => setSystemFocus(sidebarStarData.id, (e.target as HTMLSelectElement).value || null)}
                >
                  <option value="">Empire Focus</option>
                  <option value="industryResources">Industry</option>
                  <option value="ecoResources">Ecology</option>
                  <option value="researchResources">Research</option>
                  <option value="shipResources">Ships</option>
                  <option value="defenseResources">Defense</option>
                </select>
              </div>
            {/if}
          </div>
        {/if}

        {#if sidebarStarPlanets.length > 0}
          <div class="planet-entries">
            {#each sidebarStarPlanets as p (p.id)}
              {@const pOwnerColor = playerColors[p.owner_id ?? -1] ?? '#8b949e'}
              {@const isActive = selectedPlanet?.id === p.id}
              {@const pStats = $currentPlayerData ? calculatePlanetStats(p, $currentPlayerData, $gameConfig.planetSpecials) : null}
              <div class="planet-entry" class:active={isActive} style="border-left-color: {pOwnerColor}"
                    onclick={() => handleSelectPlanet(p)}
                    role="button"
                    tabindex="0"
                    onkeydown={(e) => { if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); handleSelectPlanet(p); } }}>
                <div class="planet-entry-header">
                  <ImageWithFallback
                     className="planet-image {getPlanetSizeClass(p.size)}"
                    src="/images/planets/{p.environment}.jpg"
                    alt="{p.environment} {p.size} planet"
                    fallback="/images/planets/terran.jpg"
                  />
                  <div class="planet-entry-info">
                    <span class="planet-entry-name">{#if p.owner_id === $currentPlayerId}<InlineRename value={p.name ?? ''} onSave={(n) => queuePlanetUpdate(p.id, 'name', n)} />{:else}<span ondblclick={(e) => e.stopPropagation()} role="presentation">{p.name}</span>{/if}</span>
                    <div class="planet-entry-meta">
                      <span class="tag">{p.size}</span>
                       <span class="tag env-{getEnvironmentTier(p.environment, $currentPlayerData?.colonizable_env)}">{p.environment}</span>
                      {#if p.special !== 'none'}
                        {#each p.special.split(',').map((s) => s.trim()) as sp}
                          <span class="tag special" title={$gameConfig.planetSpecials.find((si) => si.special === sp)?.description ?? sp}>{sp}</span>
                        {/each}
                      {/if}
                    </div>
                    <div class="planet-entry-stats">
                      <span class="mini-stat" title="Population / Max Pop">👤 {p.population.toFixed(1)} / {p.max_pop.toFixed(1)}</span>
                      <span class="mini-stat" title="Industry">⚙️ {p.industry.toFixed(1)}</span>
                      <span class="mini-stat" title="Defense">🛡️ {p.defense.toFixed(1)}</span>
                      <span class="mini-stat" title="GDP">💰 {pStats ? pStats.current_gdp.toFixed(1) : '–'}</span>
                      <span class="mini-stat" title="Stationed Troops">🗡 {(p.troops ?? 0).toFixed(1)}</span>
                      {#if p.pollution > 0}
                        <span class="mini-stat warn" title="Pollution">☢️ {p.pollution.toFixed(2)}</span>
                      {/if}
                      {#if p.terraform_progress != null && p.terraform_progress > 0}
                        <span class="mini-stat" title="Terraforming in progress">🌱</span>
                      {/if}
                    </div>
                    {#if p.owner_id === $currentPlayerId && colonyPodShipsAtStar.length > 0}
                      <div class="land-inline-row">
                        {#if colonyPodShipsAtStar.length > 1}
                          <input
                            type="number"
                            class="land-count-input"
                            min="1"
                            max={colonyPodShipsAtStar.length}
                            value={landPodCounts[p.id] ?? 1}
                            onclick={(e) => e.stopPropagation()}
                            oninput={(e) => {
                              const v = Math.min(
                                colonyPodShipsAtStar.length,
                                Math.max(1, Number((e.currentTarget as HTMLInputElement).value)),
                              );
                              landPodCounts = { ...landPodCounts, [p.id]: v };
                            }}
                            disabled={loading}
                            title={`Pods to land on ${p.name ?? ''}`}
                          />
                          <span class="land-count-label">pod{(landPodCounts[p.id] ?? 1) > 1 ? 's' : ''}</span>
                        {/if}
                        <button
                          class="land-btn"
                          onclick={(e) => { e.stopPropagation(); handleLandColonists(p.id); }}
                          disabled={loading}
                          title={`Land colonists from ${colonyPodShipsAtStar.length} colony pod${colonyPodShipsAtStar.length > 1 ? 's' : ''} onto ${p.name ?? ''}`}
                        >Land Colonists</button>
                      </div>
                    {/if}
                  </div>
                </div>
                {#if isActive}
                  {#if p.owner_id === $currentPlayerId && $currentPlayerData}
                    <div class="planet-detail">
                      <PlanetPanel
                        planet={p}
                        player={$currentPlayerData}
                        planetSpecials={$gameConfig.planetSpecials}
                        planetEnvironments={$gameConfig.planetEnvironments}
                        planetSizes={$gameConfig.planetSizes}
                        techBonuses={$gameConfig.techBonuses}
                        onsliderchange={(planetId, sliders) => {
                          livePlanetSliders = { ...livePlanetSliders, [planetId]: sliders };
                        }}
                        highlightSlider={getHighlightForPlanet(p.id)}
                      />
                    </div>
                  {:else}
                    <div class="planet-detail unowned-detail">
                      {#if p.max_pop != null}
                        <p class="unowned-stat">Max Pop: {p.max_pop.toFixed(1)}</p>
                      {/if}
                        {#if p.owner_id === null}
                        <p class="unowned-label">Uncolonized</p>
                        {#if colonyShipForPlanet !== null && isColonizable && selectedPlanet?.id === p.id}
                          <button
                            class="primary colonize-btn"
                            onclick={(e) => { e.stopPropagation(); handleColonize(p.id, colonyShipForPlanet!.id); }}
                            disabled={loading}
                            title="Use colony ship to colonize this planet"
                          >
                            Colonize
                          </button>
                        {:else if colonyShipAtStar !== null && !isColonizable && selectedPlanet?.id === p.id}
                          <p class="unowned-label">Cannot colonize {p.environment} world</p>
                        {/if}
                {:else}
                         {@const owner = $opponents.find((o) => o.id === p.owner_id)}
                         <p class="unowned-label">
                           <span class="owner-dot" style="background: {pOwnerColor}"></span>
                           {owner ? `Owned by ${owner.name}` : `Owned by Player ${p.owner_id}`}
                         </p>
                            {#if troopPodShipsNotOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id) && selectedPlanet?.id === p.id}
                              <div class="invasion-row">
                               <div class="invasion-stats">
                                 <span class="mini-stat inv-troops" title="Attacking troops from selected pods">
                                   {computedSelectedTroopCount(p.id).toFixed(1)} attacking
                                 </span>
                                 <span class="mini-stat inv-def" title="Defender's defending troops">
                                   vs {(p.troops ?? 0).toFixed(1)} defending
                                 </span>
                               </div>
                               <div class="land-inline-row">
                                 <input
                                   type="number"
                                   class="land-count-input"
                                   min="1"
                                   max={troopPodShipsNotOnSelectedPlanet.length}
                                   value={invadeCounts[p.id] ?? 1}
                                   onclick={(e) => e.stopPropagation()}
                                   oninput={(e) => {
                                     const v = Math.min(
                                       troopPodShipsNotOnSelectedPlanet.length,
                                       Math.max(1, Number((e.currentTarget as HTMLInputElement).value)),
                                     );
                                     invadeCounts = { ...invadeCounts, [p.id]: v };
                                   }}
                                   title={`Pods to land`}
                                 />
                                 <span class="land-count-label">pod{(invadeCounts[p.id] ?? 1) > 1 ? 's' : ''}</span>
                                 <button
                                   class="primary invade-btn"
                                   onclick={(e) => { e.stopPropagation(); handleLandTroops(p.id); }}
                                   title="Send selected troop pods to orbit this planet for invasion next turn"
                                 >
                                   Invade
                                 </button>
                               </div>
                             </div>
                           {/if}
                           {#if troopPodShipsOnSelectedPlanet.length > 0 && !enemyCombatPlanetIds.has(p.id) && selectedPlanet?.id === p.id}
                             <span class="inv-ready" title="Troop ships are orbiting — invasion will trigger next turn">
                               {troopPodShipsOnSelectedPlanet.length} pod{(troopPodShipsOnSelectedPlanet.length > 1 ? 's' : '')} orbiting (invade next turn)
                             </span>
                           {/if}
                       {/if}
                    </div>
                  {/if}
                {/if}
              </div>
            {/each}
          </div>

           <ShipPanel
             ships={$ownShips}
             designs={$gameConfig.shipDesigns}
             currentPlayer={$currentPlayerId}
             starId={sidebarStar ?? -1}
             stars={$stars}
             starPlanets={sidebarStarPlanets}
             ownedStarPlanets={sidebarStarPlanets.filter((p) => p.owner_id === $currentPlayerId)}
             shipBuildQueues={$gameConfig.shipBuildQueues}
              movingShipId={movingShipId}
             player={$currentPlayerData}
             selectedShipId={selectedShipId}
             livePlanetSliders={livePlanetSliders}
             hullSizes={$gameConfig.hullSizes}
             shipComponents={$gameConfig.shipComponents}
             fleets={$fleets}
              reachableStarIds={reachableStarIds}
               emergencyFundingPp={emergencyFundingPpByStar.get(sidebarStar ?? -1) ?? 0}
             onmovestart={handleMoveStart}
             onmovecancel={handleMoveCancel}
             onInterceptStart={handleInterceptStart}
             warnShipWaste={sidebarStar ? shipWaste.get(sidebarStar) ?? false : false}
             onbuildcomplete={refreshWasteWarnings}
           />
        {:else if sidebarStar !== null}
          {#if exploredStarIds.has(sidebarStar)}
            <p class="no-planets">No planets in this system.</p>
          {:else}
            <p class="no-planets unexplored">Unexplored</p>
          {/if}
        {:else}
          <p class="hint">Click a star to view its planets.</p>
        {/if}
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
    <div class="modal-backdrop" role="presentation" onclick={() => toggleSettings(false)}>
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Galaxy settings"
        tabindex="-1"
        onclick={(event) => event.stopPropagation()}
        onkeydown={(event) => event.stopPropagation()}
      >
        <h2>Galaxy Settings</h2>
        <div class="settings-grid">
          <label>
            Number of Stars
            <input
              type="number"
              min={settingsNumPlayers * MIN_STARS_PER_PLAYER}
              max={MAX_STARS}
              step="1"
              bind:value={settingsNumStars}
            />
          </label>
          <label>
            Number of Players
            <input
              type="number"
              min={MIN_PLAYERS}
              max={MAX_PLAYERS}
              step="1"
              bind:value={settingsNumPlayers}
            />
          </label>
          <label>
            Galaxy Age
            <select bind:value={settingsGalaxyAge}>
              <option value="young">Young</option>
              <option value="average">Average</option>
              <option value="old">Old</option>
            </select>
            <span class="setting-hint">
              {#if settingsGalaxyAge === 'young'}
                More blue &amp; white stars; fewer red dwarfs and black holes.
              {:else if settingsGalaxyAge === 'old'}
                More red dwarfs, neutron stars, and black holes; fewer hot stars.
              {:else}
                Balanced mix of all star types.
              {/if}
            </span>
          </label>
          <label>
            Avg. Planets per Star
            <input
              type="number"
              min="1"
              max="10"
              step="1"
              bind:value={settingsAvgPlanets}
            />
            <span class="setting-hint">Mean of a Poisson distribution; higher values produce denser systems.</span>
          </label>
          {#if $gameConfig.species.length > 0}
            {#each Array.from({ length: settingsNumPlayers }, (_, i) => i) as playerIndex}
              <label>
                Player {playerIndex + 1} Species
                <select
                  value={selectedSpecies[playerIndex] ?? $gameConfig.species[0]}
                  onchange={(event) => setSpeciesSelection(playerIndex, (event.currentTarget as HTMLSelectElement).value)}
                >
                  {#each $gameConfig.species as species}
                    <option value={species}>{species}</option>
                  {/each}
                </select>
              </label>
            {/each}
          {/if}
        </div>
        <div class="settings-checklist">
          <label class="settings-checkbox" title="When enabled, the end-of-turn warning modal will show with all ecology problems automatically fixed. Only non-eco warnings (ship production, research, industry) will remain.">
            <input type="checkbox" bind:checked={settingsAutoFixEcology} />
            <span>Auto-fix ecology problems</span>
            <span style="font-size: 0.8rem; color: #6e7681;">— automatically fix eco sliders each turn to prevent pollution</span>
          </label>
        </div>
        <div class="modal-actions">
          <button onclick={triggerReplayLoad} disabled={loading}>Load Replay</button>
          <button onclick={() => toggleSettings(false)} disabled={loading}>Cancel</button>
          <button onclick={handleCombatArena} disabled={loading} title="Single-star combat arena with pre-loaded combat and troop fleets">Combat Arena</button>
          <button class="primary" onclick={handleNewGalaxy} disabled={loading}>Create Galaxy</button>
        </div>
      </div>
    </div>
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
    <div
      class="modal-backdrop"
      role="presentation"
      onclick={() => { shipPickerMenu = null; movingShipId = null; }}
      style="position: fixed; inset: 0; z-index: 2000;"
    >
      <div
        class="modal"
        role="menu"
        aria-label="Select ship to move"
        tabindex="-1"
        style="position: absolute; left: {shipPickerMenu.x}px; top: {shipPickerMenu.y}px; min-width: 200px; max-width: 300px; max-height: 400px; overflow: auto; padding: 0.5rem;"
        onclick={(event) => event.stopPropagation()}
        onkeydown={(event) => event.stopPropagation()}
      >
        {#each shipPickerMenu.ships as entry}
          <button
            class="ship-menu-item"
            class:fleet-entry={entry.isFleet}
            class:combine-all-entry={entry.isCombineAll}
            onclick={async () => {
              if (entry.isCombineAll && entry.fleetShips && entry.fleetShips.length >= 2) {
                shipPickerMenu = null;
                loading = true;
                error = '';
                try {
                  await api.combineShips({ currentPlayer: $currentPlayerId, ship_ids: entry.fleetShips.map((s: Ship) => s.id) });
                  await gameStore.load($currentPlayerId);
                  handleMoveStart(entry.fleetShips[0]);
                } catch (e) {
                  error = e instanceof Error ? e.message : String(e);
                } finally {
                  loading = false;
                }
              } else if (entry.isFleet && entry.fleetShips) {
                handleMoveStart(entry.fleetShips[0]);
              } else {
                const ship = $ownShips.find((s: Ship) => s.id === entry.id);
                if (ship) handleMoveStart(ship);
              }
              if (!entry.isCombineAll) shipPickerMenu = null;
            }}
            style="width: 100%; padding: 0.5rem; margin: 0.25rem 0; background: {entry.isCombineAll ? '#1a3a1a' : entry.isFleet ? '#1a1a3a' : '#21262d'}; border: 1px solid {entry.isCombineAll ? '#2ea043' : entry.isFleet ? '#3d3d8f' : '#30363d'}; border-radius: 4px; color: #c9d1d9; text-align: left; cursor: pointer;"
          >
            {entry.isCombineAll ? '✦' : entry.isFleet ? '⚓' : '🚀'} <strong>{entry.name}</strong>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if wasteModalOpen && wasteWarnings.length > 0}
    <div class="modal-backdrop" role="presentation" onclick={() => wasteModalOpen = false}>
      <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
      <div
        class="modal waste-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Resource Waste Warning"
        tabindex="-1"
        onclick={(event) => event.stopPropagation()}
        onkeydown={(event) => event.stopPropagation()}
      >
        <h2 style="color: #d29922;">⚠ Resource Waste Warning</h2>
        <p class="waste-intro">Ending this turn will waste resources. Adjust allocations or end anyway.</p>
          <div class="waste-list">
            {#each wasteWarnings as warning}
              <div class="waste-item" onclick={(e) => { e.stopPropagation(); navigateToWarning(warning); }}
                    style="cursor: pointer;"
                    role="button"
                    tabindex="0"
                    onkeydown={(e) => { if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); navigateToWarning(warning); } }}>
                <span class="waste-type-tag">{warning.type.replace('-', ' ')}</span>
                <span class="waste-msg">{warning.message}</span>
                {#if warning.suggestedFixValue !== undefined && warning.sliderKey === 'ecoResources'}
                  <button class="eco-fix-btn" onclick={(ev) => { ev.stopPropagation(); fixEcoWarning(warning); }}>Fix</button>
                {/if}
              </div>
            {/each}
        </div>
        <div class="modal-actions">
          <label class="waste-checkbox" title="When enabled, ecology problems are automatically fixed whenever this modal appears.">
            <input type="checkbox" bind:checked={settingsAutoFixEcology} onclick={(e) => e.stopPropagation()} />
            <span>Auto-fix ecology</span>
          </label>
          <button class="waste-fix-btn" onclick={() => fixAllWarnings()}>
            Fix all ecology issues
          </button>
          <button class="waste-fix-btn" onclick={() => dismissWasteModal(true)}>
            Review &amp; Fix
          </button>
          <button onclick={() => dismissWasteModal(false)}>Dismiss</button>
          <button class="primary" onclick={() => { dismissWasteModal(false); doEndTurn(); }}>
            End Turn Anyway
          </button>
        </div>
      </div>
    </div>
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
    <div class="modal-backdrop" role="presentation" onclick={() => interceptingShipId = null}>
      <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
       <div class="modal intercept-modal" role="dialog" aria-modal="true" aria-label="Select intercept target" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <h2>Intercept Target</h2>
          <button class="close-btn" onclick={() => interceptingShipId = null} aria-label="Close">&times;</button>
        </div>
        <p class="intercept-hint">Select an enemy ship in transit to intercept:</p>
        {#each interceptTargets as target}
          <div class="intercept-target" class:selected={interceptTargetShipId === target.id} onclick={() => interceptTargetShipId = target.id} role="button" tabindex="0" onkeydown={(e) => { if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); interceptTargetShipId = target.id; } }}>
            <span class="target-name">{target.name}</span>
            <span class="target-owner">
              {($opponents.find((o) => o.id === target.owner_id)?.name ?? `Player ${target.owner_id}`)}
            </span>
          </div>
        {/each}
        {#if interceptTargets.length === 0}
          <p class="no-targets">No enemy ships in transit within interception range.</p>
        {/if}
        <div class="modal-actions">
          <button class="primary" onclick={executeIntercept} disabled={interceptTargetShipId == null}>
            Intercept
          </button>
          <button class="secondary" onclick={() => interceptingShipId = null}>
            Cancel
          </button>
        </div>
      </div>
    </div>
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

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 1rem;
    background: #0d1117;
    border-bottom: 1px solid #30363d;
    gap: 1rem;
  }

  h1 {
    display: flex;
    align-items: center;
    margin: 0;
    font-size: 1.1rem;
    color: #e6edf3;
    flex: 0 0 16%;
    min-width: 0;
    white-space: normal;
  }



  .header-controls {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex: 0 0 84%;
    justify-content: flex-end;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }

  .header-controls::-webkit-scrollbar {
    display: none;
  }

  .buttons {
    display: flex;
    gap: 0.5rem;
    min-width: 0;
  }

  .buttons button,
  .buttons .empire-focus-header-btn {
    flex-shrink: 1;
    min-width: 0;
    white-space: normal;
    text-align: center;
    line-height: 1.2;
  }

  .settings-btn {
    font-size: 1.7rem;
    line-height: 0.8;
    padding: 0rem 0.8rem;
  }

  .credits-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.7rem;
    background: #1c1a10;
    border: 1px solid #e3b341;
    border-radius: 4px;
    color: #e3b341;
    font-weight: 600;
    font-family: monospace;
    font-size: 0.8rem;
    cursor: pointer;
    transition: all 0.15s;
  }

  .credits-btn:hover:not(:disabled) {
    background: #2a2400;
  }

  .credits-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .coin-icon {
    font-size: 1rem;
  }

  .credits-income {
    font-size: 0.75rem;
    margin-left: 0.3rem;
    font-weight: 500;
  }

  .credits-income.income-positive {
    color: #3fb950;
  }

  .credits-income.income-negative {
    color: #f85149;
  }

  .credits-value.emergency-active {
    color: #f85149;
  }

  .empire-focus-header-btn {
    display: inline-block;
    position: relative;
    background: #1a2e1a;
    border: 1px solid #3fb950;
    border-radius: 4px;
    color: #3fb950;
    font-weight: 600;
    padding: 0.6rem 1rem;
    font-family: monospace;
    font-size: 0.8rem;
    cursor: pointer;
  }

  .empire-focus-label {
    opacity: 0.7;
  }

  .empire-focus-select {
    position: absolute;
    inset: 0;
    opacity: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    cursor: pointer;
  }

  .empire-focus-select:disabled {
    cursor: not-allowed;
  }

  .empire-focus-header-btn:has(.empire-focus-select:disabled) {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .empire-focus-header-btn:hover {
    background: #2a3e2a;
  }

  .empire-focus-header-btn:has(.empire-focus-select:disabled):hover {
    background: #1a2e1a;
  }

  .mobile-end-turn {
    display: none;
  }

  .mobile-credits-btn {
    display: none;
  }

  .hamburger-btn {
    display: none;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 4px;
    width: 32px;
    height: 32px;
    padding: 0;
    background: transparent;
    border: none;
    cursor: pointer;
  }

  .hamburger-btn span {
    display: block;
    width: 20px;
    height: 2px;
    background: #c9d1d9;
    border-radius: 1px;
  }

  .mobile-menu {
    display: none;
  }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    width: min(520px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }

  .settings-grid label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.8rem;
    color: #8b949e;
  }

  .setting-hint {
    font-size: 0.72rem;
    color: #6e7681;
    line-height: 1.3;
  }

  .settings-checklist {
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid #30363d;
  }

  .settings-checkbox {
    display: inline-flex;
    align-items: flex-start;
    gap: 0.5rem;
    cursor: pointer;
    font-size: 0.85rem;
    color: #c9d1d9;
    user-select: none;
  }

  .settings-checkbox input[type="checkbox"] {
    margin-top: 2px;
    accent-color: #388bfd;
  }

  .settings-grid input,
  .settings-grid select {
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.35rem 0.5rem;
    font-family: monospace;
    font-size: 0.8rem;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  button {
    padding: 0.35rem 0.8rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.85rem;
  }

  button:hover:not(:disabled) {
    background: #30363d;
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  button.primary {
    background: #1f6feb;
    border-color: #1f6feb;
    color: #fff;
  }

  button.primary:hover:not(:disabled) {
    background: #388bfd;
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

  /* Narrower sidebar for medium-width screens, icons-only buttons. */
  @media (max-width: 1200px) {
    .layout {
      grid-template-columns: 1fr 340px;
    }

    .buttons .btn-label {
      display: none;
    }

    .buttons .btn-icon {
      font-size: 1.7rem;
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
    header {
      flex-wrap: wrap;
      gap: 0.5rem;
      padding: 0.4rem 0.5rem;
      position: relative;
    }

    h1 {
      flex: unset;
      font-size: 0.95rem;
    }

    .header-controls {
      flex: unset;
      flex-wrap: wrap;
      gap: 0.4rem;
      position: relative;
      overflow: visible;
    }

    .buttons {
      display: none;
    }

    .header-player-info {
      display: none;
    }

    .hamburger-btn {
      display: flex;
    }

    .mobile-end-turn {
      display: inline-flex;
    }

    .mobile-credits-btn {
      display: inline-flex;
    }

    .mobile-menu {
      display: flex;
      flex-direction: column;
      position: absolute;
      top: 100%;
      right: 0;
      background: #0d1117;
      border: 1px solid #30363d;
      border-radius: 6px;
      padding: 0.5rem;
      gap: 0.3rem;
      z-index: 950;
      min-width: 180px;
    }

    .mobile-menu button {
      width: 100%;
      text-align: left;
      padding: 0.5rem 0.75rem;
      font-size: 0.85rem;
      border-radius: 4px;
    }

    .mobile-menu button:hover:not(:disabled) {
      background: #30363d;
    }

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

    .settings-grid {
      grid-template-columns: 1fr;
    }

    .modal-actions {
      flex-wrap: wrap;
    }
  }

  @media (max-width: 600px) {
    h1 {
      font-size: 0.85rem;
    }

    .header-controls {
      gap: 0.3rem;
    }

    .buttons {
      gap: 0.2rem;
    }

    .buttons button {
      padding: 0.25rem 0.4rem;
      font-size: 0.7rem;
    }

    .player-info {
      font-size: 0.7rem;
    }

    .card {
      min-width: 0;
      padding: 0.2rem 0.3rem;
      font-size: 0.7rem;
    }

    .section-label {
      display: none;
    }

    .waste-modal {
      min-width: unset;
      width: 95vw;
      max-width: 95vw;
    }

    .waste-intro {
      font-size: 0.75rem;
    }

    .mini-stat {
      font-size: 0.65rem;
    }

    .modal {
      width: 95vw !important;
      min-width: 0 !important;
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

  .planet-entries {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-bottom: 0.75rem;
  }

  .planet-entry {
    border-left: 3px solid #30363d;
    padding: 0.5rem 0.5rem 0.5rem 0.5rem;
    border-radius: 0 4px 4px 0;
    background: #161b22;
    cursor: pointer;
    transition: background 0.15s;
  }

  .planet-entry:hover {
    background: #1c2129;
  }

  .planet-entry.active {
    background: #1c2129;
  }

  .planet-entry-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }


  .planet-entry-info {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }

  .planet-entry-name {
    font-size: 0.9rem;
    font-weight: 600;
    color: #e6edf3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .planet-entry-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
  }

  .planet-entry-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 0.6rem;
  }

  .mini-stat {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .mini-stat.warn {
    color: #f85149;
  }

  .land-inline-row {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.72rem;
  }

  .land-count-input {
    width: 2.5rem;
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.2rem;
    font-family: monospace;
    font-size: 0.7rem;
    text-align: center;
  }

  .land-count-input:disabled {
    opacity: 0.5;
  }

  .land-count-label {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .land-btn {
    background: #1a2e3a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.7rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .land-btn:hover:not(:disabled) {
    background: #1f3d5a;
  }

  .land-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .planet-detail {
    padding-top: 0.5rem;
    margin-top: 0.5rem;
    border-top: 1px solid #30363d;
  }

  .unowned-detail {
    padding: 0.5rem 0.75rem;
  }

  .owner-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    margin-right: 0.35rem;
    vertical-align: middle;
  }

  .star-tab {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.5rem 0.5rem 0.5rem;
    margin-bottom: 0.5rem;
    border-left: 3px solid #d29922;
    border-radius: 0 4px 4px 0;
    background: #161b22;
    cursor: pointer;
    transition: background 0.15s;
  }

  .star-tab:hover {
    background: #1c2129;
  }

  .star-tab.hovered-target {
    border-left-color: #1f6feb;
    background: #0d2240;
    cursor: default;
  }


  .tab-label {
    display: flex;
    flex-direction: column;
  }

  .tab-name {
    font-size: 0.95rem;
    font-weight: 600;
    color: #e6edf3;
  }

  .tab-type {
    font-size: 0.75rem;
    color: #8b949e;
    text-transform: capitalize;
  }

  .tab-distance {
    font-size: 0.68rem;
    color: #7d8590;
  }

  .star-focus-select {
    background: #1a2e1a;
    border: 1px solid #3fb950;
    border-radius: 3px;
    color: #3fb950;
    font-family: monospace;
    font-size: 0.7rem;
    padding: 0.15rem 0.3rem;
    cursor: pointer;
    outline: none;
    margin-left: auto;
  }

  .star-focus-select:hover {
    background: #2a3e2a;
  }

  .star-focus-wrapper {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.1rem;
    margin-left: auto;
  }

  .star-focus-label {
    font-size: 0.6rem;
    color: #3fb950;
    opacity: 0.7;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e6edf3;
  }

  .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }

  .modal-error {
    margin: 0;
    font-size: 0.75rem;
    color: #f85149;
  }

  .hint,
  .no-planets {
    color: #8b949e;
    font-size: 0.85rem;
    text-align: center;
    margin-top: 2rem;
  }

  .no-planets.unexplored {
    color: #6e7681;
    font-style: italic;
  }

  .tag.env-safe {
    border-color: #3fb950;
    color: #3fb950;
  }

  .tag.env-marginal {
    border-color: #d29922;
    color: #d29922;
  }

  .tag.env-harsh {
    border-color: #f85149;
    color: #f85149;
  }

  .tag {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.4rem;
    font-size: 0.75rem;
  }

  .tag.special {
    border-color: #d29922;
    color: #d29922;
  }

  .unowned-label {
    color: #8b949e;
    font-size: 0.8rem;
  }

  .unowned-stat {
    color: #8b949e;
    font-size: 0.8rem;
    margin: 0.15rem 0;
  }

  .colonize-btn {
    margin-top: 0.5rem;
    font-size: 0.8rem;
    padding: 0.3rem 0.7rem;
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

  .waste-modal {
    min-width: 460px;
  }

  .waste-intro {
    font-size: 0.85rem;
    color: #8b949e;
    margin: 0.25rem 0 0.75rem;
  }

  .waste-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    max-height: 300px;
    overflow-y: auto;
    margin-bottom: 1rem;
  }

  .waste-item {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.4rem 0.6rem;
    background: rgba(210, 153, 34, 0.08);
    border: 1px solid #d2992244;
    border-radius: 4px;
  }

  .waste-type-tag {
    font-size: 0.65rem;
    color: #d29922;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .waste-msg {
    font-size: 0.8rem;
    color: #c9d1d9;
  }

  .waste-fix-btn {
    background: #2a1f00;
    border: 1px solid #d29922;
    color: #d29922;
  }

  .waste-fix-btn:hover:not(:disabled) {
    background: #3d2e00;
  }

  .battle-notification {
    background: #1c1308;
    border: 1px solid #d29922;
    color: #d29922;
    padding: 0.6rem 1rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.8rem;
    font-weight: 600;
    animation: fadeSlideUp 0.3s ease-out;
  }

  .battle-notification:hover {
    background: #2a1f00;
  }

  .battles-btn {
    position: relative;
    background: #0d1a2d;
    border: 1px solid #1e3a5f;
    color: #4a9eff;
    padding: 0.6rem 1rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.8rem;
    font-weight: 600;
  }

  .battles-btn.has-battles {
    border-color: #d29922;
    background: #1c1308;
    color: #d29922;
  }

  .battles-btn:hover {
    background: #1a2d4d;
  }

  .battle-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.1rem;
    height: 1.1rem;
    padding: 0 0.3rem;
    margin-left: 0.3rem;
    background: #c9443a;
    color: #fff;
    font-size: 0.65rem;
    font-weight: 700;
    border-radius: 10px;
    vertical-align: middle;
  }

  .intercept-modal .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
  }

  .intercept-modal .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e0e8f0;
  }

  .intercept-modal .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .intercept-modal .close-btn:hover {
    color: #e0e8f0;
  }

  .intercept-hint {
    font-size: 0.75rem;
    color: #6b7b8d;
    margin-bottom: 0.5rem;
  }

  .intercept-target {
    display: flex;
    justify-content: space-between;
    padding: 0.4rem 0.6rem;
    margin-bottom: 0.2rem;
    border-radius: 4px;
    background: #0d131f;
    border: 1px solid #1e2d42;
    cursor: pointer;
    font-size: 0.75rem;
  }

  .intercept-target:hover {
    border-color: #3a59b0;
  }

  .intercept-target.selected {
    border-color: #f85149;
    background: rgba(248, 81, 73, 0.08);
  }

  .target-name {
    color: #c5d0de;
  }

  .target-owner {
    color: #6b7b8d;
  }

  .no-targets {
    font-size: 0.75rem;
    color: #6b7b8d;
    font-style: italic;
    text-align: center;
    padding: 1rem;
  }

  .intercept-modal .modal-actions {
    display: flex;
    justify-content: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .intercept-modal .modal-actions button {
    padding: 0.4rem 1.2rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .intercept-modal .modal-actions button.primary {
    background: #3a59b0;
    color: #e0e8f0;
  }

  .intercept-modal .modal-actions button.primary:hover:not(:disabled) {
    background: #4a6fc7;
  }

  .intercept-modal .modal-actions button.primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .intercept-modal .modal-actions button.secondary {
    background: transparent;
    border: 1px solid #2a3950;
    color: #6b7b8d;
  }

  .intercept-modal .modal-actions button.secondary:hover {
    border-color: #6b7b8d;
    color: #c5d0de;
  }

  @keyframes fadeSlideUp {
    from {
      opacity: 0;
      transform: translateY(1rem);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .invasion-row {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    margin-top: 0.5rem;
    padding-top: 0.4rem;
    border-top: 1px solid #0a0e14;
  }

  .invasion-stats {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }

  .inv-troops {
    color: #58a6ff !important;
  }

  .inv-def {
    color: #f85149 !important;
  }

  .invade-btn {
    padding: 0.25rem 0.6rem;
    background: #da3633;
    border: 1px solid #da3633;
    color: #ffffff;
    border-radius: 3px;
    cursor: pointer;
    font-family: inherit;
    font-size: 0.75rem;
  }

  .invade-btn:hover {
    background: #f85149;
  }

  .inv-ready {
    font-size: 0.7rem;
    color: #d29922;
    font-style: italic;
  }
</style>
