import { describe, it, expect } from 'vitest';
import { formatKpc } from '../galaxyScale.js';
import { GALAXY_SCALE } from '../generatedConstants.js';

describe('galaxyScale', () => {
  it('default GALAXY_SCALE is 100', () => {
    expect(GALAXY_SCALE).toBe(100);
  });

  describe('formatKpc', () => {
    it('formats value with default galaxy scale', () => {
      expect(formatKpc(0.5)).toBe('50kpc');
    });

    it('formats value with custom galaxy scale', () => {
      expect(formatKpc(0.5, 200)).toBe('100kpc');
    });

    it('rounds to nearest integer', () => {
      expect(formatKpc(0.025, 100)).toBe('3kpc');
    });

    it('handles zero', () => {
      expect(formatKpc(0)).toBe('0kpc');
    });

    it('handles large values', () => {
      expect(formatKpc(999, 100)).toBe('99900kpc');
    });

    it('matches expected range tech values with scale 100', () => {
      expect(formatKpc(0.1)).toBe('10kpc');
      expect(formatKpc(0.15)).toBe('15kpc');
      expect(formatKpc(0.3)).toBe('30kpc');
    });

    it('matches expected speed tech values with scale 100', () => {
      expect(formatKpc(0.0125)).toBe('1kpc');
      expect(formatKpc(0.0175)).toBe('2kpc');
      expect(formatKpc(0.025)).toBe('3kpc');
      expect(formatKpc(0.0375)).toBe('4kpc');
    });
  });
});
