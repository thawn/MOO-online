import { describe, it, expect } from 'vitest';
import { DEFAULT_AI_CONFIG } from '../config.js';
import { AI_DIFFICULTIES, isAiDifficulty, resolveDifficultyConfig } from '../difficulty.js';

describe('AI difficulty presets', () => {
  it('recognizes known difficulty names', () => {
    for (const name of AI_DIFFICULTIES) {
      expect(isAiDifficulty(name)).toBe(true);
    }
    expect(isAiDifficulty('legendary')).toBe(false);
  });

  it('medium matches the default AI config', () => {
    expect(resolveDifficultyConfig('medium')).toEqual(DEFAULT_AI_CONFIG);
  });

  it('scales economy, military, and diplomacy aggressiveness by difficulty', () => {
    const easy = resolveDifficultyConfig('easy');
    const medium = resolveDifficultyConfig('medium');
    const hard = resolveDifficultyConfig('hard');
    const impossible = resolveDifficultyConfig('impossible');

    expect(easy.economy.industryPriority).toBeLessThan(medium.economy.industryPriority);
    expect(medium.economy.industryPriority).toBeLessThan(hard.economy.industryPriority);
    expect(hard.economy.industryPriority).toBeLessThan(impossible.economy.industryPriority);

    expect(easy.military.maxQueueItems).toBeLessThan(medium.military.maxQueueItems);
    expect(medium.military.maxQueueItems).toBeLessThan(hard.military.maxQueueItems);
    expect(hard.military.maxQueueItems).toBeLessThanOrEqual(impossible.military.maxQueueItems);

    expect(easy.military.offensiveMilitaryRatio).toBeGreaterThan(
      medium.military.offensiveMilitaryRatio
    );
    expect(medium.military.offensiveMilitaryRatio).toBeGreaterThan(
      hard.military.offensiveMilitaryRatio
    );
    expect(medium.military.offensiveMilitaryRatio).toBeGreaterThan(
      impossible.military.offensiveMilitaryRatio
    );

    expect(easy.diplomacy.treatyThresholdMultiplier.alliance).toBeGreaterThan(
      hard.diplomacy.treatyThresholdMultiplier.alliance
    );
    expect(easy.diplomacy.treatyThresholdMultiplier.alliance).toBeGreaterThan(
      impossible.diplomacy.treatyThresholdMultiplier.alliance
    );
  });

  it('sets military matching defaults per difficulty', () => {
    const easy = resolveDifficultyConfig('easy');
    const medium = resolveDifficultyConfig('medium');
    const hard = resolveDifficultyConfig('hard');
    const impossible = resolveDifficultyConfig('impossible');

    expect(medium.military.militaryRatioToOpponent).toBe(1);
    expect(medium.military.minWarships).toBe(4);
    expect(medium.military.warshipBuffer).toBe(2);

    expect(easy.military.militaryRatioToOpponent).toBe(0.8);
    expect(easy.military.minWarships).toBe(2);
    expect(easy.military.warshipBuffer).toBe(1);

    expect(hard.military.militaryRatioToOpponent).toBe(1.3);
    expect(hard.military.minWarships).toBe(5);
    expect(hard.military.warshipBuffer).toBe(3);

    expect(impossible.military.militaryRatioToOpponent).toBe(1.3);
    expect(impossible.military.minWarships).toBe(6);
    expect(impossible.military.warshipBuffer).toBe(3);
  });

  it('merges explicit overrides on top of a preset', () => {
    const config = resolveDifficultyConfig('hard', {
      military: { minWarships: 9 },
    });
    expect(config.military.minWarships).toBe(9);
    expect(config.economy.industryPriority).toBe(1.2);
    expect(config.military.maxQueueItems).toBe(4);
  });
});
