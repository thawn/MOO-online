import { describe, expect, it } from 'vitest';
import {
  applyTreatyThresholdFactor,
  canInitiateDiplomacy,
  getEffectiveTreatyThreshold,
  getPlayerTradeRevenueFactor,
  getPlayerJointResearchFactor,
  getPlayerTreatyThresholdFactor,
} from '../sociology.js';
import {
  getTreatyGoodwillTarget,
  getTreatyThreshold,
  treatyAcceptanceProbability,
} from '../diplomacy.js';
import { player } from './fixtures.js';

describe('Sociology thresholds', () => {
  it('scales only positive treaty thresholds', () => {
    expect(applyTreatyThresholdFactor(10, 0.5)).toBe(5);
    expect(applyTreatyThresholdFactor(30, 0.5)).toBe(15);
    expect(applyTreatyThresholdFactor(50, 0.5)).toBe(25);
    expect(applyTreatyThresholdFactor(0, 0.5)).toBe(0);
    expect(applyTreatyThresholdFactor(-7, 0.5)).toBe(-7);
    expect(applyTreatyThresholdFactor(-30, 0.5)).toBe(-30);
    expect(applyTreatyThresholdFactor(-50, 0.5)).toBe(-50);
  });

  it('applies the same rule through diplomacy helpers', () => {
    expect(getEffectiveTreatyThreshold('alliance', 0.5)).toBe(25);
    expect(getTreatyThreshold('alliance', 0.5)).toBe(25);
    expect(getTreatyThreshold('peace', 0.5)).toBe(-7);
    expect(getTreatyGoodwillTarget('alliance', 0.5)).toBe(37);
  });

  it('raises acceptance probability for positive thresholds only', () => {
    expect(treatyAcceptanceProbability(25, 'alliance', 0.5)).toBeGreaterThan(
      treatyAcceptanceProbability(25, 'alliance')
    );
    expect(treatyAcceptanceProbability(-7, 'peace', 0.5)).toBeCloseTo(
      treatyAcceptanceProbability(-7, 'peace')
    );
  });
});

describe('Sociology player helpers', () => {
  it('requires the diplomacy flag to initiate diplomacy', () => {
    expect(canInitiateDiplomacy(player({ diplomacy_enabled: 0 }))).toBe(false);
    expect(canInitiateDiplomacy(player({ diplomacy_enabled: 1 }))).toBe(true);
  });

  it('falls back to neutral factors for invalid values', () => {
    expect(getPlayerTreatyThresholdFactor(player({ treaty_threshold_factor: 0.5 }))).toBe(0.5);
    expect(getPlayerTreatyThresholdFactor(player({ treaty_threshold_factor: 0 }))).toBe(1);
    expect(getPlayerTradeRevenueFactor(player({ trade_revenue_factor: 2 }))).toBe(2);
    expect(getPlayerTradeRevenueFactor(player({ trade_revenue_factor: -1 }))).toBe(1);
    expect(getPlayerJointResearchFactor(player({ joint_research_factor: 2 }))).toBe(2);
    expect(getPlayerJointResearchFactor(player({ joint_research_factor: -1 }))).toBe(1);
  });
});
