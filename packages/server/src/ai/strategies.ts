import type { AiGameState, AiAction, AiConfig, AiPlanningContext } from '@mooo/ai';
import { runAITurn } from '@mooo/ai';
import type { Player } from '@mooo/shared';
import { resolveAiConfigForPlayer } from './config.js';

/** Strategy backend that decides actions for an AI player. */
export interface AiStrategy {
  chooseActions(state: AiGameState, context?: AiPlanningContext): Promise<AiAction[]>;
}

/** Scoring-based deterministic AI. */
export class HeuristicStrategy implements AiStrategy {
  constructor(private readonly config?: AiConfig) {}

  chooseActions(state: AiGameState, context?: AiPlanningContext): Promise<AiAction[]> {
    return Promise.resolve(runAITurn(state, this.config, context));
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
 *
 * Heuristic configs are resolved from AI_CONFIG / AI_CONFIG_FILE unless an
 * explicit override is supplied (used by the trainer).
 */
export function resolveStrategy(player: Player | number, configOverride?: AiConfig): AiStrategy {
  const mode = process.env.AI_STRATEGY ?? 'heuristic';
  const playerId = typeof player === 'number' ? player : player.id;
  switch (mode) {
    case 'rl':
      return new RlStrategy();
    case 'mixed': {
      if (playerId % 2 !== 0) return new RlStrategy();
      const config =
        configOverride ??
        resolveAiConfigForPlayer(typeof player === 'number' ? { id: player } : player);
      return new HeuristicStrategy(config);
    }
    default: {
      const config =
        configOverride ??
        resolveAiConfigForPlayer(typeof player === 'number' ? { id: player } : player);
      return new HeuristicStrategy(config);
    }
  }
}
