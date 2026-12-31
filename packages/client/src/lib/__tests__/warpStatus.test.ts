import { describe, it, expect } from 'vitest';
import {
  aggregateGroupWarpStatus,
  DEEP_WARP_BUBBLE_BADGE,
  getShipWarpBadges,
  isRedirectBlockedByWarp,
  REDIRECT_BLOCKED_TITLE,
  WARP_DISRUPTED_BADGE,
} from '../warpStatus.js';

describe('warpStatus badges', () => {
  it('returns a disrupted badge for slowed ships', () => {
    expect(getShipWarpBadges({ warp_disrupted: true })).toEqual([WARP_DISRUPTED_BADGE]);
  });

  it('returns a bubble badge for protected passing ships', () => {
    expect(getShipWarpBadges({ deep_warp_bubble_active: true })).toEqual([DEEP_WARP_BUBBLE_BADGE]);
  });

  it('returns badges in consistent order when both flags are set', () => {
    const badges = getShipWarpBadges({
      warp_disrupted: true,
      deep_warp_bubble_active: true,
    });
    expect(badges.map((b) => b.key)).toEqual(['disrupted', 'bubble']);
  });

  it('returns no badges for unaffected ships', () => {
    expect(getShipWarpBadges({})).toEqual([]);
  });
});

describe('aggregateGroupWarpStatus', () => {
  it('counts disrupted and bubble ships and tracks blocked redirects', () => {
    const status = aggregateGroupWarpStatus([
      { warp_disrupted: true, warp_redirect_blocked: true },
      { warp_disrupted: true },
      { deep_warp_bubble_active: true },
      {},
    ]);
    expect(status).toEqual({
      disruptedCount: 2,
      bubbleCount: 1,
      anyRedirectBlocked: true,
    });
  });

  it('returns zeroed status for empty or unaffected groups', () => {
    expect(aggregateGroupWarpStatus([])).toEqual({
      disruptedCount: 0,
      bubbleCount: 0,
      anyRedirectBlocked: false,
    });
  });
});

describe('isRedirectBlockedByWarp', () => {
  it('reads the server redirect-block flag', () => {
    expect(isRedirectBlockedByWarp({ warp_redirect_blocked: true })).toBe(true);
    expect(isRedirectBlockedByWarp({ warp_redirect_blocked: false })).toBe(false);
    expect(isRedirectBlockedByWarp({})).toBe(false);
  });

  it('explains why redirect is blocked', () => {
    expect(REDIRECT_BLOCKED_TITLE).toMatch(/warp field disruptor/i);
  });
});
