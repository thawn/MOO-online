import { describe, it, expect } from 'vitest';
import type { Player } from '@mooo/shared';
import { selectAiPlayers } from '../services/nextTurn/aiSelection.js';

function player(id: number, ai_difficulty?: string | null): Player {
  return { id, ai_difficulty } as unknown as Player;
}

describe('selectAiPlayers', () => {
  it('runs every player in trainer allAi mode', () => {
    const players = [player(1, 'human'), player(2, 'easy')];
    expect(selectAiPlayers(players, 1, true).map((p) => p.id)).toEqual([1, 2]);
  });

  it('keeps legacy behavior when ai_difficulty is null', () => {
    const players = [player(1, null), player(2, null), player(3, null)];
    expect(selectAiPlayers(players, 1).map((p) => p.id)).toEqual([2, 3]);
  });

  it('skips players marked human and runs AI-difficulty players', () => {
    const players = [player(1, 'human'), player(2, 'human'), player(3, 'hard')];
    expect(selectAiPlayers(players, 1).map((p) => p.id)).toEqual([3]);
  });

  it('runs the current player when explicitly marked with an AI difficulty', () => {
    const players = [player(1, 'easy'), player(2, 'human'), player(3, 'medium')];
    expect(selectAiPlayers(players, 1).map((p) => p.id)).toEqual([1, 3]);
  });

  it('skips a human current player', () => {
    const players = [player(1, 'human'), player(2, 'hard')];
    expect(selectAiPlayers(players, 1).map((p) => p.id)).toEqual([2]);
  });
});
