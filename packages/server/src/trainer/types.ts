import type { AiConfig, AiDifficulty, DeepPartial } from '@mooo/ai';

export interface TrainerContestant {
  name: string;
  difficulty?: AiDifficulty;
  config: DeepPartial<AiConfig>;
}

export interface TrainerConfigFile {
  contestants: TrainerContestant[];
}

export interface TrainerOptions {
  contestants: TrainerContestant[];
  games: number;
  turns: number;
  players: number;
  stars: number;
  galaxyAge: string;
  avgPlanetsPerStar: number;
  replayDir: string | null;
  outFile: string | null;
  seed: number | null;
}

export interface TrainerMetrics {
  turn: number;
  population: number;
  gdp: number;
  ownedPlanets: number;
  ownedStarSystems: number;
  totalShips: number;
  warships: number;
  shipsInTransit: number;
  buildQueueLength: number;
  techsResearched: number;
  researchPoints: number;
  exploredStars: number;
}

export interface TreatyEventCounts {
  warsDeclared: number;
  treatiesFormed: number;
  treatiesBroken: number;
  failedActions: number;
}

export interface PlayerSlot {
  slot: number;
  playerId: number;
  contestant: string;
}

export interface GameSummary {
  game: number;
  turnsPlayed: number;
  endedByVictory: boolean;
  winner: {
    contestant: string;
    playerId: number;
    playerName: string;
    victoryType: string;
  } | null;
  slots: PlayerSlot[];
  finalMetrics: Record<string, TrainerMetrics>;
  treatyEvents: Record<string, TreatyEventCounts>;
  replayFile?: string;
}

export interface ContestantSummary {
  name: string;
  games: number;
  wins: number;
  winRate: number;
  diplomacy: TreatyEventCounts;
  avgFinal: {
    population: number;
    gdp: number;
    ownedPlanets: number;
    ownedStarSystems: number;
    totalShips: number;
    warships: number;
    techsResearched: number;
  };
}

export interface TrainerResults {
  options: Omit<TrainerOptions, 'contestants'> & {
    contestants: Array<{
      name: string;
      difficulty?: AiDifficulty;
      config: DeepPartial<AiConfig>;
    }>;
  };
  games: GameSummary[];
  contestants: ContestantSummary[];
}
