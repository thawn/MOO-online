import { describe, it, expect } from 'vitest';
import type { Player } from '@mooo/shared';
import { selectAiPlayers } from '../services/nextTurn/aiSelection.js';

function player(id: number, ai_difficulty: string): Player {
  return { id, ai_difficulty } as unknown as Player;
}

describe('selectAiPlayers', () => {
  it('runs every player in trainer allAi mode', () => {
    const players = [player(1, 'human'), player(2, 'easy')];
    expect(selectAiPlayers(players, true).map((p) => p.id)).toEqual([1, 2]);
  });

  it('skips players marked human and runs AI-difficulty players', () => {
    const players = [player(1, 'human'), player(2, 'human'), player(3, 'hard')];
    expect(selectAiPlayers(players).map((p) => p.id)).toEqual([3]);
  });

  it('runs AI-controlled current players and human slots are skipped', () => {
    const players = [player(1, 'easy'), player(2, 'human'), player(3, 'medium')];
    expect(selectAiPlayers(players).map((p) => p.id)).toEqual([1, 3]);
  });
});
