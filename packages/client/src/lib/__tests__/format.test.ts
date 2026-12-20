import { describe, it, expect } from 'vitest';
import { formatSignedStanding, formatStanding } from '../format.js';

describe('formatStanding', () => {
  it('rounds to at most two decimals without float artifacts', () => {
    expect(formatStanding(2.99999999996)).toBe('3');
    expect(formatStanding(2.5)).toBe('2.5');
    expect(formatStanding(2.995)).toBe('3');
    expect(formatStanding(-0)).toBe('0');
  });

  it('keeps two decimal precision', () => {
    expect(formatStanding(2.25)).toBe('2.25');
    expect(formatStanding(-14.85)).toBe('-14.85');
  });
});

describe('formatSignedStanding', () => {
  it('adds a plus sign only to positive values', () => {
    expect(formatSignedStanding(2.5)).toBe('+2.5');
    expect(formatSignedStanding(-2.5)).toBe('-2.5');
    expect(formatSignedStanding(0)).toBe('0');
  });
});
