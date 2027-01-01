import { derived, writable } from 'svelte/store';
import type {
  ApiResearchState,
  BattleReport,
  DiplomaticState,
  GameStateResponse,
  PendingTreatyOffer,
  TreatyBreakEvent,
  TreatyOfferResolution,
} from '@mooo/shared';
import { EMPTY_GAME_CONFIG, EMPTY_RESEARCH_STATE } from '../lib/viewModel/gameContext.js';
import {
  battleReadState,
  clearLocalBattlesOverride,
  localBattlesOverride,
  pruneBattleReadState,
} from './localViewState.js';

export type GameStateSource = 'live' | 'replay';

export interface GameStateRequest {
  id: number;
  source: GameStateSource;
}

export const gameState = writable<GameStateResponse | null>(null);

let requestCounter = 0;
let latestRequestId = 0;
let activeSource: GameStateSource | null = null;

export function beginGameStateRequest(source: GameStateSource): GameStateRequest {
  const request = { id: ++requestCounter, source };
  latestRequestId = request.id;
  return request;
}

export function isGameStateRequestCurrent(request: GameStateRequest): boolean {
  return request.id === latestRequestId;
}

export function commitGameState(request: GameStateRequest, data: GameStateResponse): boolean {
  if (!isGameStateRequestCurrent(request)) return false;
  activeSource = request.source;
  clearLocalBattlesOverride();
  pruneBattleReadState(data.battles ?? []);
  gameState.set(data);
  return true;
}

export function activeGameStateSource(): GameStateSource | null {
  return activeSource;
}

export function invalidateGameStateRequests() {
  latestRequestId = ++requestCounter;
}

export const stars = derived(gameState, ($g) => $g?.stars ?? []);
export const ownedPlanets = derived(gameState, ($g) => Object.values($g?.planets.owned ?? {}));
export const exploredPlanets = derived(gameState, ($g) =>
  Object.values($g?.planets.explored ?? {})
);
export const tradeIncomeByPlanet = derived(gameState, ($g) => $g?.tradeIncomeByPlanet ?? {});
export const currentPlayerData = derived(gameState, ($g) => {
  if (!$g) return null;
  return Object.values($g.players.player)[0] ?? null;
});
export const opponents = derived(gameState, ($g) => Object.values($g?.players.opponents ?? {}));
export const gameConfig = derived(
  gameState,
  ($g): GameStateResponse['config'] => $g?.config ?? EMPTY_GAME_CONFIG
);
export const turn = derived(gameState, ($g) => $g?.turn ?? 0);
export const ownShips = derived(gameState, ($g) => $g?.ships.own ?? []);
export const detectedShips = derived(gameState, ($g) => $g?.ships.detected ?? []);
export const spottedShips = derived(gameState, ($g) => $g?.ships.spotted ?? []);
export const fleets = derived(gameState, ($g) => $g?.config?.fleets ?? []);
export const researchState = derived(
  gameState,
  ($g): ApiResearchState => $g?.research ?? EMPTY_RESEARCH_STATE
);

export const battles = derived(
  [gameState, battleReadState, localBattlesOverride],
  ([$g, $read, $override]): BattleReport[] => {
    const source = $override ?? $g?.battles ?? [];
    return source.map((battle) => {
      const localRead = $read[String(battle.dbRowId ?? '')];
      if (localRead === undefined) return battle;
      return { ...battle, read: localRead };
    });
  }
);

export const gameOver = derived(gameState, ($g) => $g?.gameOver ?? false);
export const winner = derived(gameState, ($g) => $g?.winner ?? null);
export const victoryType = derived(gameState, ($g) => $g?.victoryType ?? null);
export const diplomaticStates = derived(
  gameState,
  ($g): DiplomaticState[] => $g?.diplomaticStates ?? []
);

interface Toast {
  id: number;
  message: string;
}
export const toasts = derived(gameState, ($g): Toast[] => {
  const techs = $g?.research?.completedTechs ?? [];
  return techs.map((t, i) => ({
    id: i,
    message: t.lucky
      ? `Lucky researchers! Level ${t.level} ${t.category}: ${t.names.join(', ')} completed early (against the odds).`
      : `Research completed: Level ${t.level} ${t.category}: ${t.names.join(', ')}`,
  }));
});

export const treatyBreakEvents = derived(
  gameState,
  ($g): TreatyBreakEvent[] => $g?.treatyBreakEvents ?? []
);
export const pendingTreatyOffers = derived(
  gameState,
  ($g): PendingTreatyOffer[] => $g?.pendingTreatyOffers ?? []
);
export const treatyOfferResolution = derived(
  gameState,
  ($g): TreatyOfferResolution | null => $g?.treatyOfferResolution ?? null
);
