import type { AiGameState, AiAction } from '@mooo/ai';
import { runAITurn } from '@mooo/ai';

/** Strategy backend that decides actions for an AI player. */
export interface AiStrategy {
  chooseActions(state: AiGameState): Promise<AiAction[]>;
}

/** Scoring-based deterministic AI. */
export class HeuristicStrategy implements AiStrategy {
  chooseActions(state: AiGameState): Promise<AiAction[]> {
    return Promise.resolve(runAITurn(state));
  }
}

/** RL agent via HTTP to the Python ML server. */
export class RlStrategy implements AiStrategy {
  private readonly url: string;

  constructor(url?: string) {
    this.url = url ?? process.env.AI_RL_URL ?? 'http://localhost:8080';
  }

  async chooseActions(state: AiGameState): Promise<AiAction[]> {
    const res = await fetch(`${this.url}/api/ai_turn`, {
      method: 'POST',
      body: JSON.stringify(state),
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`RL server returned ${res.status}: ${await res.text()}`);
    }
    return res.json();
  }
}

/**
 * Resolve the strategy for a given player.
 * AI_STRATEGY env var: 'heuristic' | 'rl' | 'mixed'
 * 'mixed': even player IDs use heuristic, odd use rl
 * Default: 'heuristic'
 */
export function resolveStrategy(playerId: number): AiStrategy {
  const mode = process.env.AI_STRATEGY ?? 'heuristic';
  switch (mode) {
    case 'rl':
      return new RlStrategy();
    case 'mixed':
      return playerId % 2 === 0 ? new HeuristicStrategy() : new RlStrategy();
    default:
      return new HeuristicStrategy();
  }
}
