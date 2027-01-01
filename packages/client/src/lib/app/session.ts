import { get } from 'svelte/store';
import type {
  ApiResearchState,
  BattleReport,
  DiplomaticState,
  EffectivePlanetAllocation,
  Fleet,
  GameStateResponse,
  PlanetWithStats,
  Player,
  PlayerPublic,
  Ship,
  ShipMenuEntry,
  SliderKey,
  TechCategory,
  WasteWarning,
} from '@mooo/shared';
import { currentPlayerId as currentPlayerIdStore } from '../../stores/sessionState.js';
import {
  currentPlayerData,
  detectedShips,
  diplomaticStates,
  exploredPlanets,
  fleets,
  gameConfig,
  opponents,
  ownedPlanets,
  ownShips,
  researchState,
} from '../../stores/gameState.js';
import { getSelectedPlanetForStar, selectPlanet } from '../../stores/localViewState.js';
import { queuePlanetUpdate } from '../../stores/pendingInput.js';
import { endTurn, loadGame } from './gameController.js';
import * as navActions from './navActions.js';
import type { GameViewContext } from '../viewModel/gameContext.js';
import type { SelectionView } from '../viewModel/selection.js';

export interface SessionUiState {
  selectedStar: number | null;
  selectedPlanetId: number | null;
  sidebarEl: HTMLElement | null;
  systemFocusSaving: boolean;
  empireFocusSaving: boolean;
  deploymentSourceStarId: number | null;
  changeAllForStarId: number | null;
  hoverDestStar: number | null;
  activeTab: 'map' | 'sidebar';
  shipPickerMenu: { ships: ShipMenuEntry[]; x: number; y: number } | null;
  interceptingShipId: number | null;
  interceptTargetShipId: number | null;
  loading: boolean;
  error: string;
  wasteWarnings: WasteWarning[];
  wasteModalOpen: boolean;
  wasteHighlightCat: TechCategory | null;
  livePlanetSliders: Record<number, Record<SliderKey, number>>;
  researchOpen: boolean;
  landPodCounts: Record<number, number>;
  invadeCounts: Record<number, number>;
  settingsAutoFixEcology: boolean;
}

export interface SessionView {
  context: GameViewContext;
  selection: SelectionView;
}

export interface SessionCallbacks {
  sidebarScrollKeyPrefix: string;
  setMapCenter: (starId: number) => void;
  openBattle: (battle: import('@mooo/shared').BattleReport) => void;
}

export type AppSession = SessionUiState & {
  readonly currentPlayerId: number;
  readonly currentPlayerData: Player | null;
  readonly ownedPlanets: PlanetWithStats[];
  readonly exploredPlanets: PlanetWithStats[];
  readonly ownShips: Ship[];
  readonly diplomaticStatesStore: DiplomaticState[];
  readonly opponents: PlayerPublic[];
  readonly gameConfig: GameStateResponse['config'];
  readonly fleets: Fleet[];
  readonly detectedShips: Ship[];
  readonly researchState: ApiResearchState;
  readonly techBonuses: Record<string, number>;
  readonly planetAllocations: Record<number, EffectivePlanetAllocation>;
  readonly governedPlanetIds: Set<number>;
  readonly colonyPodShipsAtStar: Ship[];
  readonly troopPodShipsNotOnSelectedPlanet: Ship[];
  gameStoreLoad: (playerId: number) => Promise<void>;
  gameStoreEndTurn: (playerId: number) => Promise<void>;
  queuePlanetUpdate: typeof queuePlanetUpdate;
  selectPlanet: typeof selectPlanet;
  getSelectedPlanetForStar: typeof getSelectedPlanetForStar;
  sidebarScrollKeyPrefix: string;
  centerMapOnStar: (starId: number) => void;
  onOpenBattle: (battle: BattleReport) => void;
  handleSelectStar: (starId: number) => void;
  handleSelectPlanet: (planet: PlanetWithStats) => void;
};

export function createAppSession(
  ui: SessionUiState,
  view: SessionView,
  callbacks: SessionCallbacks
) {
  const session = {} as AppSession;
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(ui))) {
    if (key !== '__proto__') Object.defineProperty(session, key, descriptor);
  }

  const sessionApi = {
    get currentPlayerId() {
      return get(currentPlayerIdStore);
    },
    get currentPlayerData() {
      return get(currentPlayerData);
    },
    get ownedPlanets() {
      return get(ownedPlanets);
    },
    get exploredPlanets() {
      return get(exploredPlanets);
    },
    get ownShips() {
      return get(ownShips);
    },
    get diplomaticStatesStore() {
      return get(diplomaticStates);
    },
    get opponents() {
      return get(opponents);
    },
    get gameConfig() {
      return get(gameConfig);
    },
    get fleets() {
      return get(fleets) ?? [];
    },
    get detectedShips() {
      return get(detectedShips);
    },
    get researchState() {
      return get(researchState);
    },
    get techBonuses() {
      return view.context.techBonuses;
    },
    get planetAllocations() {
      return view.context.allocations;
    },
    get governedPlanetIds() {
      return view.context.governedPlanetIds;
    },
    get colonyPodShipsAtStar() {
      return view.selection.colonyPodShipsAtStar;
    },
    get troopPodShipsNotOnSelectedPlanet() {
      return view.selection.troopPodShipsNotOnSelectedPlanet;
    },
    gameStoreLoad: loadGame,
    gameStoreEndTurn: endTurn,
    queuePlanetUpdate,
    selectPlanet,
    getSelectedPlanetForStar,
    sidebarScrollKeyPrefix: callbacks.sidebarScrollKeyPrefix,
    centerMapOnStar: callbacks.setMapCenter,
    onOpenBattle: callbacks.openBattle,
  };
  Object.defineProperties(session, Object.getOwnPropertyDescriptors(sessionApi));

  session.handleSelectStar = (starId: number) =>
    navActions.handleSelectStar(session as never, starId);
  session.handleSelectPlanet = (planet: PlanetWithStats) =>
    navActions.handleSelectPlanet(session as never, planet);

  return session;
}
