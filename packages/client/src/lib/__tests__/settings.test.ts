import { describe, it, expect } from 'vitest';
import {
  ensureDifficultySelectionsLogic,
  ensureSpeciesSelectionsLogic,
  playerControlLabel,
} from '../settings.js';

describe('ensureDifficultySelectionsLogic', () => {
  it('defaults player 1 to human and later players to AI medium', () => {
    expect(ensureDifficultySelectionsLogic(3, [])).toEqual(['human', 'medium', 'medium']);
  });

  it('pads missing selections with human/medium defaults', () => {
    expect(ensureDifficultySelectionsLogic(3, ['hard'])).toEqual(['hard', 'medium', 'medium']);
  });

  it('allows at most one human selection', () => {
    expect(ensureDifficultySelectionsLogic(3, ['human', 'human', 'easy'])).toEqual([
      'human',
      'medium',
      'easy',
    ]);
  });

  it('trims extra selections and replaces invalid values', () => {
    expect(ensureDifficultySelectionsLogic(2, ['easy', 'legendary', 'hard'])).toEqual([
      'easy',
      'medium',
    ]);
    expect(ensureDifficultySelectionsLogic(2, ['legendary', 'hard'])).toEqual(['human', 'hard']);
  });

  it('keeps valid selections unchanged', () => {
    expect(ensureDifficultySelectionsLogic(2, ['impossible', 'easy'])).toEqual([
      'impossible',
      'easy',
    ]);
  });

  it('formats Human and AI-prefixed labels', () => {
    expect(playerControlLabel('human')).toBe('Human');
    expect(playerControlLabel('easy')).toBe('AI Easy');
    expect(playerControlLabel('impossible')).toBe('AI Impossible');
  });
});

describe('ensureSpeciesSelectionsLogic', () => {
  it('returns current when species pool is empty', () => {
    expect(ensureSpeciesSelectionsLogic([], 2, ['Human', 'Vulcan'])).toEqual(['Human', 'Vulcan']);
  });

  it('pads selections when fewer than playerCount', () => {
    const result = ensureSpeciesSelectionsLogic(['Human', 'Klingon'], 4, ['Human']);
    expect(result).toEqual(['Human', 'Human', 'Human', 'Human']);
  });

  it('trims selections when more than playerCount', () => {
    const result = ensureSpeciesSelectionsLogic(['Human', 'Klingon'], 1, [
      'Human',
      'Klingon',
      'Vulcan',
    ]);
    expect(result).toEqual(['Human']);
  });

  it('replaces invalid selections with first available species', () => {
    const result = ensureSpeciesSelectionsLogic(['Human', 'Klingon'], 2, ['Human', 'Invalid']);
    expect(result).toEqual(['Human', 'Human']);
  });

  it('keeps valid selections unchanged', () => {
    const result = ensureSpeciesSelectionsLogic(['Human', 'Klingon'], 2, ['Human', 'Klingon']);
    expect(result).toEqual(['Human', 'Klingon']);
  });

  it('handles empty current selections', () => {
    const result = ensureSpeciesSelectionsLogic(['Human', 'Klingon'], 3, []);
    expect(result).toEqual(['Human', 'Human', 'Human']);
  });

  it('does not mutate original array', () => {
    const current = ['Human'];
    const result = ensureSpeciesSelectionsLogic(['Human', 'Klingon'], 2, current);
    expect(result).toEqual(['Human', 'Human']);
    expect(current).toEqual(['Human']);
  });
});
