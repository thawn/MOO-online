import { writable, derived } from 'svelte/store';
import type {
  BattleReport,
  ApiResearchState,
  DiplomaticState,
  GameSnapshot,
  GameStateResponse,
  StoreUserInputRequest,
  TreatyBreakEvent,
  CounterTreatyOffer,
  ResolveTreatyOfferRequest,
} from '@mooo/shared';
import {
  clampStanding,
  round2,
  isValidGameSnapshot,
  stateFromStanding,
  validateReplayFile,
} from '@mooo/shared';
import { USER_WRITABLE_COLUMNS } from '@mooo/shared';
import { api } from '../api/client.js';
import { resetGovernorTutorialSeen } from '../lib/governorTutorial.js';
// ---- Constants ----
const STORAGE_KEY = 'mooo_pending_input';
const INPUT_CONTEXT_KEY = 'mooo_pending_input_context';
const SELECTED_PLANETS_KEY = 'mooo_selected_planets';

type PendingPlanetUpdates = Record<string, Record<string, string | number>>;
type PendingStarUpdates = Record<string, Record<string, string>>;
type PendingShipUpdates = Record<string, Record<string, string | number | boolean>>;

type PendingUserInput = Omit<StoreUserInputRequest, 'currentPlayer'>;

/**
 * Read queued local edits from localStorage.
 *
 * @returns Pending user-input payload containing only planets/stars updates.
 */
export function getPendingInput(): PendingUserInput {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? toPendingUserInput(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export const pendingPlanetUpdates = writable<PendingPlanetUpdates>(getPendingInput().planets ?? {});

function toPendingUserInput(data: Record<string, unknown>): PendingUserInput {
  const result: PendingUserInput = {};
  if (isPendingTableMap(data.planets, USER_WRITABLE_COLUMNS.planets)) {
    result.planets = data.planets as PendingPlanetUpdates;
  }
  if (isPendingTableMap(data.stars, USER_WRITABLE_COLUMNS.stars)) {
    result.stars = data.stars as PendingStarUpdates;
  }
  if (isPendingTableMap(data.ships, USER_WRITABLE_COLUMNS.ships, true)) {
    result.ships = data.ships as PendingShipUpdates;
  }
  return result;
}

function isPendingTableMap(
  value: unknown,
  allowed: readonly string[],
  allowBoolean?: boolean
): value is Record<string, Record<string, string | number | boolean>> {
  if (!value || typeof value !== 'object') return false;
  const rowUpdates = value as Record<string, unknown>;
  for (const [rowId, cols] of Object.entries(rowUpdates)) {
    if (typeof rowId !== 'string') return false;
    if (!cols || typeof cols !== 'object') return false;
    for (const [column, updateValue] of Object.entries(cols as Record<string, unknown>)) {
      if (!allowed.includes(column)) return false;
      if (
        typeof updateValue !== 'string' &&
        typeof updateValue !== 'number' &&
        !(allowBoolean && typeof updateValue === 'boolean')
      ) {
        return false;
      }
    }
  }
  return true;
}

function hasPendingInput(pending: PendingUserInput): boolean {
  return (
    Object.keys(pending.planets ?? {}).length > 0 ||
    Object.keys(pending.stars ?? {}).length > 0 ||
    Object.keys(pending.ships ?? {}).length > 0
  );
}

// ---- Core game state store ----

/**
 * Merge incoming game data with previous state, preserving client-side
 * `read` flags on battles whose dbRowId still exists.  Battles deleted
 * from the DB are dropped; brand-new battles stay unread.
 */
function mergeBattleReadState(
  prev: GameStateResponse | null,
  incoming: GameStateResponse
): GameStateResponse {
  if (!prev) return incoming;
  const oldRead = new Map<number, boolean>();
  for (const b of prev.battles ?? []) {
    if (b.dbRowId != null) {
      oldRead.set(b.dbRowId, b.read ?? false);
    }
  }
  return {
    ...incoming,
    battles: (incoming.battles ?? []).map((b) => ({
      ...b,
      read: oldRead.get(b.dbRowId ?? -1) ?? false,
    })),
  };
}

function updateDiplomaticState(
  state: GameStateResponse,
  opponentId: number,
  updater: (diplomaticState: DiplomaticState) => DiplomaticState
): GameStateResponse {
  return {
    ...state,
    diplomaticStates: state.diplomaticStates.map((d) =>
      d.opponentId === opponentId ? updater(d) : d
    ),
  };
}

function withStanding(d: DiplomaticState, delta: number): DiplomaticState {
  const standing = round2(clampStanding(d.standing + delta));
  return { ...d, standing, state: stateFromStanding(standing) };
}

function updateCurrentPlayerCredits(
  state: GameStateResponse,
  updater: (credits: number) => number
): GameStateResponse {
  const playerKeys = Object.keys(state.players.player);
  const currentPlayerId = playerKeys[0];
  const playerObj = state.players.player[currentPlayerId] as import('@mooo/shared').Player;
  return {
    ...state,
    players: {
      ...state.players,
      player: {
        ...state.players.player,
        [currentPlayerId]: { ...playerObj, credits: updater(playerObj.credits ?? 0) },
      },
    },
  };
}

function createGameStore() {
  const { subscribe, set, update } = writable<GameStateResponse | null>(null);

  return {
    subscribe,

    /**
     * Load full game state for one player and replace store contents.
     *
     * @param currentPlayer - Active player id requested from API.
     * @returns Promise that resolves when store is updated.
     */
    async load(currentPlayer: number) {
      const data = await api.getPlayerGameData(currentPlayer);
      syncPendingInputContext(data, currentPlayer);
      update((prev) => {
        const merged = mergeBattleReadState(prev, data);
        return merged;
      });
    },

    /**
     * Generate a fresh galaxy and replace local game state.
     *
     * @param numStars - Requested number of stars for generation.
     * @param numPlayers - Requested number of players for generation.
     * @param currentPlayer - Acting player id for request context.
     * @param speciesNames - Optional species selection per player slot.
     * @returns Promise that resolves when store and persisted player id are updated.
     */
    async newGalaxy(
      numStars: number,
      numPlayers: number | undefined,
      currentPlayer: number,
      speciesNames?: string[],
      galaxyAge?: string,
      avgPlanetsPerStar?: number,
      difficulties?: string[],
      mode?: string
    ) {
      clearPendingInput();
      clearSelectedPlanets();
      const data = await api.newGalaxy(
        numStars,
        numPlayers,
        currentPlayer,
        speciesNames,
        galaxyAge,
        avgPlanetsPerStar,
        difficulties,
        mode
      );
      resetGovernorTutorialSeen();
      const playerId = Number(Object.keys(data.players.player)[0]);
      if (!isNaN(playerId)) {
        currentPlayerId.set(playerId);
        persistPlayerId(playerId);
        syncPendingInputContext(data, playerId);
      }
      set(data);
    },

    /**
     * Flush queued local edits, then advance the turn and refresh game state.
     *
     * @param currentPlayer - Active player id ending the turn.
     * @returns Promise that resolves when new turn state is stored.
     */
    async endTurn(currentPlayer: number) {
      // Submit any pending local changes first, then advance the turn
      let pending = getPendingInput();
      if (hasPendingInput(pending)) {
        const current = await api.getPlayerGameData(currentPlayer);
        if (!syncPendingInputContext(current, currentPlayer)) {
          throw new Error('Unable to verify pending input context');
        }
        pending = getPendingInput();
      }
      if (hasPendingInput(pending)) {
        await api.storeUserInput({ currentPlayer, ...pending });
        clearPendingInput();
      }
      const data = await api.nextTurn(currentPlayer);
      syncPendingInputContext(data, currentPlayer);
      update((prev) => {
        const merged = mergeBattleReadState(prev, data);
        return merged;
      });
    },

    /** Resolve a pending AI treaty offer and continue or pause the turn. */
    async resolveTreatyOffer(
      currentPlayer: number,
      offerId: number,
      action: 'accept' | 'decline' | 'acknowledge' | 'counter',
      counter?: CounterTreatyOffer
    ) {
      const request: ResolveTreatyOfferRequest =
        action === 'counter'
          ? {
              currentPlayer,
              offerId,
              action: 'counter',
              counter: counter ?? {
                treatyType: 'non_aggression',
                sweeteners: { credits: 0, techIds: [], planetIds: [] },
              },
            }
          : { currentPlayer, offerId, action };
      const data = await api.resolveTreatyOffer(request);
      syncPendingInputContext(data, currentPlayer);
      update((prev) => mergeBattleReadState(prev, data));
    },

    /**
     * Load a replay snapshot into the game state.
     * Imports the snapshot to the server DB, then loads the computed state.
     *
     * @param snapshot - Full game state snapshot from replay.
     * @param currentPlayerId - Player perspective to view the replay as.
     * @returns Promise that resolves when store is updated with snapshot state.
     */
    async loadSnapshot(snapshot: GameSnapshot, currentPlayerId: number) {
      if (!isValidGameSnapshot(snapshot)) {
        throw new Error('Invalid replay snapshot');
      }
      clearPendingInput();
      await api.importGame(snapshot);
      const data = await api.getPlayerGameData(currentPlayerId);
      syncPendingInputContext(data, currentPlayerId);
      update((prev) => {
        const merged = mergeBattleReadState(prev, data);
        return merged;
      });
    },

    /**
     * Replace the battles array in the current game state.
     * Used for one-by-one battle dismissal without a full reload.
     *
     * @param battles - New battles array.
     */
    updateBattles(battles: BattleReport[]) {
      update((s) => (s ? { ...s, battles } : null));
    },

    /**
     * Mark a single battle as read by its dbRowId.
     */
    markBattleRead(battleDbRowId: number) {
      update((s) => {
        if (!s) return null;
        const battles = s.battles.map((b) =>
          b.dbRowId === battleDbRowId ? { ...b, read: true } : b
        );
        return { ...s, battles };
      });
    },

    /** Update the standing for a specific opponent and recompute its state. */
    updateStanding(opponentId: number, delta: number) {
      update((s) =>
        s ? updateDiplomaticState(s, opponentId, (d) => withStanding(d, delta)) : null
      );
    },

    /** Add a tech ID to the shared techs for a specific opponent. */
    addSharedTech(opponentId: number, techId: number) {
      update((s) =>
        s
          ? updateDiplomaticState(s, opponentId, (d) =>
              d.techsShared.includes(techId) ? d : { ...d, techsShared: [...d.techsShared, techId] }
            )
          : null
      );
    },

    /** Apply a trade tech result to the local game state. */
    applyTradeResult(
      opponentId: number,
      result: import('@mooo/shared').TradeTechResponse,
      techIdWanted: number,
      techIdOffered: number
    ) {
      update((s) => {
        if (!s || !result.accepted) return s;
        let next = updateDiplomaticState(s, opponentId, (d) => ({
          ...withStanding(d, result.opponentStandingDelta),
          techsShared: [...d.techsShared, techIdWanted, techIdOffered],
          opponentTechIds: [...new Set([...d.opponentTechIds, techIdOffered])],
        }));
        next = updateCurrentPlayerCredits(next, (credits) => credits - result.creditsSpent);
        if (!next.research.researchedTechIds.includes(techIdWanted)) {
          next = {
            ...next,
            research: {
              ...next.research,
              researchedTechIds: [...next.research.researchedTechIds, techIdWanted],
              researchedTechNames: [...next.research.researchedTechNames, result.techRequested],
            },
          };
        }
        return next;
      });
    },

    /** Apply an offer tribute result to the local game state. */
    applyTributeResult(
      opponentId: number,
      delta: number,
      tribute: import('@mooo/shared').ActiveTribute
    ) {
      update((s) =>
        s
          ? updateDiplomaticState(s, opponentId, (d) => ({
              ...withStanding(d, delta),
              activeTribute: tribute,
            }))
          : null
      );
    },

    /** Apply a break tribute result to the local game state. */
    applyBreakTribute(opponentId: number) {
      update((s) =>
        s ? updateDiplomaticState(s, opponentId, (d) => ({ ...d, activeTribute: undefined })) : null
      );
    },

    /** Update the current player's credits balance in the local game state. */
    updateCredits(credits: number) {
      update((s) => (s ? updateCurrentPlayerCredits(s, () => credits) : null));
    },

    /** Apply an offer treaty result to the local game state. */
    applyOfferTreaty(
      opponentId: number,
      accepted: boolean,
      treatyType: import('@mooo/shared').TreatyType,
      delta: number,
      lastProposalTurn: number
    ) {
      update((s) =>
        s
          ? updateDiplomaticState(s, opponentId, (d) => {
              const next = accepted ? withStanding(d, delta) : d;
              return {
                ...next,
                state: accepted && treatyType === 'war' ? 'war' : next.state,
                treaty: accepted && treatyType !== 'trade' ? treatyType : d.treaty,
                tradeActive:
                  accepted && treatyType === 'trade'
                    ? true
                    : accepted && treatyType === 'war'
                      ? false
                      : d.tradeActive,
                lastProposalTurn,
              };
            })
          : null
      );
    },

    /** Apply a break treaty result to the local game state. */
    applyBreakTreaty(opponentId: number, treatyType?: import('@mooo/shared').TreatyType) {
      update((s) =>
        s
          ? updateDiplomaticState(s, opponentId, (d) => {
              if (treatyType === 'trade') {
                const treaty =
                  d.treaty === 'trade'
                    ? d.jointResearchActive
                      ? 'joint_research'
                      : undefined
                    : d.treaty;
                return {
                  ...d,
                  treaty,
                  tradeActive: false,
                  ownTradeIncome: 0,
                  partnerTradeIncome: 0,
                };
              }
              if (treatyType === 'joint_research') {
                const treaty =
                  d.treaty === 'joint_research' ? (d.tradeActive ? 'trade' : undefined) : d.treaty;
                return {
                  ...d,
                  treaty,
                  jointResearchActive: false,
                  ownJointResearchBonus: 0,
                  partnerJointResearchBonus: 0,
                };
              }
              const treaty = d.tradeActive
                ? 'trade'
                : d.jointResearchActive
                  ? 'joint_research'
                  : undefined;
              return {
                ...d,
                treaty,
                ...(treaty === undefined ? { tradeActive: false, jointResearchActive: false } : {}),
              };
            })
          : null
      );
    },
  };
}

export const gameStore = createGameStore();

// ---- Derived stores ----

export const stars = derived(gameStore, ($g) => $g?.stars ?? []);
export const ownedPlanets = derived(gameStore, ($g) => Object.values($g?.planets.owned ?? {}));
export const exploredPlanets = derived(gameStore, ($g) =>
  Object.values($g?.planets.explored ?? {})
);
export const tradeIncomeByPlanet = derived(gameStore, ($g) => $g?.tradeIncomeByPlanet ?? {});
export const currentPlayerData = derived(gameStore, ($g) => {
  if (!$g) return null;
  const entries = Object.values($g.players.player);
  return entries[0] ?? null;
});
export const opponents = derived(gameStore, ($g) => Object.values($g?.players.opponents ?? {}));
export const gameConfig = derived(
  gameStore,
  ($g): GameStateResponse['config'] =>
    $g?.config ?? {
      species: [],
      speciesFtlSpeeds: {},
      planetSpecials: [],
      starTypes: [],
      shipDesigns: [],
      shipBuildQueues: {},
      hullSizes: [],
      shipComponents: [],
      allShipComponents: [],
      planetEnvironments: [],
      planetSizes: [],
      techBonuses: {},
      fleets: [],
      galaxyScale: 100,
    }
);

// ---- Ship derived stores ----

export const turn = derived(gameStore, ($g) => $g?.turn ?? 0);
export const ownShips = derived(gameStore, ($g) => $g?.ships.own ?? []);
export const detectedShips = derived(gameStore, ($g) => $g?.ships.detected ?? []);
export const spottedShips = derived(gameStore, ($g) => $g?.ships.spotted ?? []);

// ---- Fleet derived store ----

export const fleets = derived(gameStore, ($g) => $g?.config?.fleets ?? []);

// ---- Research derived store ----

const emptyResearch: ApiResearchState = {
  points: 0,
  researchPerTurn: 0,
  allocation: {
    industry: 20,
    research: 20,
    defense: 20,
    planetology: 20,
    propulsion: 20,
    sociology: 0,
    focus: 'industry' as import('@mooo/shared').TechCategory,
    lockedCategories: '',
  },
  progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0, sociology: 0 },
  currentLevels: {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
    sociology: 0,
  },
  maxLevels: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0, sociology: 0 },
  researchedTechIds: [],
  researchedTechNames: [],
  visibleTechs: [],
  categoryTechs: {
    industry: [],
    research: [],
    defense: [],
    planetology: [],
    propulsion: [],
    sociology: [],
  },
  completedTechs: [],
};
export const researchState = derived(
  gameStore,
  ($g): ApiResearchState => $g?.research ?? emptyResearch
);

/** Ephemeral battle results from the last turn. Auto-removed after game refresh. */
export const battles = derived(gameStore, ($g): BattleReport[] => $g?.battles ?? []);

/** Whether the game is over (an opponent has lost all planets). */
export const gameOver = derived(gameStore, ($g) => $g?.gameOver ?? false);

/** Winner info when game is over; null otherwise. */
export const winner = derived(gameStore, ($g) => $g?.winner ?? null);

/** Victory type when game is over; null otherwise. */
export const victoryType = derived(gameStore, ($g) => $g?.victoryType ?? null);

/** Diplomatic state per opponent the player has made contact with (ship detected at a shared star). */
export const diplomaticStates = derived(
  gameStore,
  ($g): import('@mooo/shared').DiplomaticState[] => $g?.diplomaticStates ?? []
);

/** Ephemeral toast notifications for completed techs. One entry per completedTechs, auto-removed after game refresh. */
interface Toast {
  id: number;
  message: string;
}
export const toasts = derived(gameStore, ($g): Toast[] => {
  const techs = $g?.research?.completedTechs ?? [];
  return techs.map((t, i) => ({
    id: i,
    message: t.lucky
      ? `Lucky researchers! Level ${t.level} ${t.category}: ${t.names.join(', ')} completed early (against the odds).`
      : `Research completed: Level ${t.level} ${t.category}: ${t.names.join(', ')}`,
  }));
});

/** Ephemeral treaty break events from the last turn. Auto-cleared on next turn. */
export const treatyBreakEvents = derived(
  gameStore,
  ($g): TreatyBreakEvent[] => $g?.treatyBreakEvents ?? []
);

/** AI treaty offers awaiting a player decision; non-empty while the turn is paused. */
export const pendingTreatyOffers = derived(
  gameStore,
  ($g): import('@mooo/shared').PendingTreatyOffer[] => $g?.pendingTreatyOffers ?? []
);

/** Outcome of the most recent treaty offer resolution, if any. */
export const treatyOfferResolution = derived(
  gameStore,
  ($g): import('@mooo/shared').TreatyOfferResolution | null => $g?.treatyOfferResolution ?? null
);

// ── persisted() localStorage helper ────────────────────────────────────────

/**
 * Create a Svelte store that persists its value to localStorage.
 * The store automatically reads from localStorage on init and writes
 * on every change.
 */
function _persisted<T>(key: string, defaultValue: T) {
  let value: T = defaultValue;
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = JSON.parse(raw);
  } catch {
    /* ignore */
  }

  const { subscribe, set } = writable(value);

  return {
    subscribe,
    set(v: T) {
      set((value = v));
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        /* ignore */
      }
    },
    update(fn: (v: T) => T) {
      value = fn(value);
      set(value);
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* ignore */
      }
    },
  };
}

// ---- Current player ID store (persisted across reloads) ----

const PLAYER_ID_KEY = 'mooo_current_player_id';

/**
 * Read current player id from localStorage.
 *
 * @returns Parsed player id, or `1` when absent/invalid.
 */
function loadPersistedPlayerId(): number {
  try {
    const raw = localStorage.getItem(PLAYER_ID_KEY);
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (!isNaN(parsed)) return parsed;
    }
  } catch {
    /* ignore */
  }
  return 1;
}

/**
 * Persist current player id to localStorage.
 *
 * @param id - Player id to persist.
 * @returns {void}.
 */
function persistPlayerId(id: number) {
  try {
    localStorage.setItem(PLAYER_ID_KEY, String(id));
  } catch {
    /* ignore */
  }
}

export const currentPlayerId = writable<number>(loadPersistedPlayerId());

// ---- Pending input (localStorage) ----

let activeInputContext: string | null = null;

function syncPendingInputContext(data: GameStateResponse, playerId: number) {
  activeInputContext = JSON.stringify({ gameId: data.gameId, playerId, turn: data.turn });
  return ensureActivePendingInputContext();
}

function ensureActivePendingInputContext() {
  try {
    if (
      activeInputContext !== null &&
      localStorage.getItem(INPUT_CONTEXT_KEY) !== activeInputContext
    ) {
      clearPendingInput();
      localStorage.setItem(INPUT_CONTEXT_KEY, activeInputContext);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Persist queued local edits to localStorage.
 *
 * @param data - Pending-input payload to persist.
 * @returns {void}.
 */
function savePendingInput(data: PendingUserInput) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

/**
 * Remove queued local edits from localStorage.
 *
 * @returns {void}.
 */
function clearPendingInput() {
  localStorage.removeItem(STORAGE_KEY);
  pendingPlanetUpdates.set({});
}

/**
 * Queue a writable column update for a planet.
 * Only columns in USER_WRITABLE_COLUMNS.planets are accepted.
 *
 * @param planetId - Target planet id.
 * @param col - Writable planet column name.
 * @param value - New value to persist for the column.
 * @returns {void}.
 */
export function queuePlanetUpdate(
  planetId: number,
  col: (typeof USER_WRITABLE_COLUMNS.planets)[number],
  value: string | number
) {
  if (!ensureActivePendingInputContext()) throw new Error('Unable to verify pending input context');
  const pending = getPendingInput();
  pending.planets ??= {};
  pending.planets[planetId] ??= {};
  pending.planets[planetId][col] = value;
  savePendingInput(pending);
  pendingPlanetUpdates.set(pending.planets);
}

/**
 * Queue a writable column update for a star.
 *
 * @param starId - Target star id.
 * @param col - Writable star column name.
 * @param value - New value to persist for the column.
 * @returns {void}.
 */
export function queueStarUpdate(
  starId: number,
  col: (typeof USER_WRITABLE_COLUMNS.stars)[number],
  value: string
) {
  if (!ensureActivePendingInputContext()) throw new Error('Unable to verify pending input context');
  const pending = getPendingInput();
  pending.stars ??= {};
  pending.stars[starId] ??= {};
  pending.stars[starId][col] = value;
  savePendingInput(pending);
}

/**
 * Queue a writable column update for a ship.
 *
 * @param shipId - Target ship id.
 * @param col - Writable ship column name.
 * @param value - New value to persist for the column.
 * @returns {void}.
 */
export function queueShipUpdate(
  shipId: number,
  col: (typeof USER_WRITABLE_COLUMNS.ships)[number],
  value: string | boolean
) {
  if (!ensureActivePendingInputContext()) throw new Error('Unable to verify pending input context');
  const pending = getPendingInput();
  pending.ships ??= {};
  pending.ships[shipId] ??= {};
  (pending.ships[shipId] as Record<string, unknown>)[col] = value;
  savePendingInput(pending);
}

// ---- Selected planet per star (persisted across reloads) ----

/**
 * Read star→planet tab selections from localStorage.
 *
 * @returns Map keyed by star id with selected planet id values.
 */
function getSelectedPlanets(): Record<number, number> {
  try {
    const raw = localStorage.getItem(SELECTED_PLANETS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Clear stored star→planet tab selections.
 *
 * @returns {void}.
 */
function clearSelectedPlanets() {
  localStorage.removeItem(SELECTED_PLANETS_KEY);
}

/**
 * Persist selected planet for a star system tab.
 *
 * @param starId - Star id used as tab key.
 * @param planetId - Selected planet id in that star system.
 * @returns {void}.
 */
export function selectPlanet(starId: number, planetId: number) {
  const map = getSelectedPlanets();
  map[starId] = planetId;
  localStorage.setItem(SELECTED_PLANETS_KEY, JSON.stringify(map));
}

/**
 * Retrieve remembered selected planet id for one star system.
 *
 * @param starId - Star id used as tab key.
 * @returns Stored planet id, or `null` when missing.
 */
export function getSelectedPlanetForStar(starId: number): number | null {
  return getSelectedPlanets()[starId] ?? null;
}

// ---- Replay state ----

interface ReplayState {
  /** Array of snapshots, one per turn. */
  snapshots: GameSnapshot[];
  /** Currently displayed turn index (into snapshots array). */
  currentTurnIndex: number;
  /** Whether playback is active. */
  active: boolean;
  /** Which player to view as (for fog-of-war filtering). */
  viewPlayerId: number;
  /** Playback speed in turns per second. */
  speed: number;
  /** Whether auto-play is running. */
  playing: boolean;
}

// Use spread pattern — same as gameStore — so Svelte 5 auto-subscription works
const _replayWritable = writable<ReplayState>({
  snapshots: [],
  currentTurnIndex: 0,
  active: false,
  viewPlayerId: 1,
  speed: 2,
  playing: false,
});

export const replayStore = {
  ..._replayWritable,
  /** Load a replay file (array of snapshots) and activate replay mode. */
  loadSnapshots(snapshots: GameSnapshot[]) {
    const validated = validateReplayFile(snapshots);
    _replayWritable.set({
      snapshots: validated,
      currentTurnIndex: 0,
      active: true,
      viewPlayerId: 1,
      speed: 2,
      playing: false,
    });
  },
  /** Deactivate replay mode and return to live game. */
  deactivate() {
    _replayWritable.update((s) => ({ ...s, active: false, playing: false }));
  },
  /** Move to a specific turn index. */
  goTo(index: number) {
    _replayWritable.update((s) => ({ ...s, currentTurnIndex: index }));
  },
  /** Set playback speed. */
  setSpeed(speed: number) {
    _replayWritable.update((s) => ({ ...s, speed }));
  },
  /** Toggle play/pause. */
  setPlaying(playing: boolean) {
    _replayWritable.update((s) => ({ ...s, playing }));
  },
  /** Switch which player to view. */
  setViewPlayer(playerId: number) {
    _replayWritable.update((s) => ({ ...s, viewPlayerId: playerId }));
  },
};
