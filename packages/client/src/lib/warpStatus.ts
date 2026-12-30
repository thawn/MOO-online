import type { Ship } from '@mooo/shared';

export type WarpBadgeTone = 'warning' | 'bubble';

export interface WarpStatusBadge {
  key: 'disrupted' | 'bubble';
  label: string;
  description: string;
  tone: WarpBadgeTone;
}

export const WARP_DISRUPTED_BADGE: WarpStatusBadge = {
  key: 'disrupted',
  label: 'Warp disrupted',
  description: 'Slowed by a hostile warp field disruptor',
  tone: 'warning',
};

export const DEEP_WARP_BUBBLE_BADGE: WarpStatusBadge = {
  key: 'bubble',
  label: 'Deep Warp Bubble',
  description: 'Passing through a hostile warp field — disruptor negated',
  tone: 'bubble',
};

export const REDIRECT_BLOCKED_TITLE =
  'Cannot redirect — ship is under the effect of a warp field disruptor';

type WarpStatusShip = Pick<
  Ship,
  'warp_disrupted' | 'deep_warp_bubble_active' | 'warp_redirect_blocked'
>;

export interface GroupWarpStatus {
  disruptedCount: number;
  bubbleCount: number;
  anyRedirectBlocked: boolean;
}

export function getShipWarpBadges(ship: WarpStatusShip): WarpStatusBadge[] {
  const badges: WarpStatusBadge[] = [];
  if (ship.warp_disrupted) badges.push(WARP_DISRUPTED_BADGE);
  if (ship.deep_warp_bubble_active) badges.push(DEEP_WARP_BUBBLE_BADGE);
  return badges;
}

export function aggregateGroupWarpStatus(ships: WarpStatusShip[]): GroupWarpStatus {
  let disruptedCount = 0;
  let bubbleCount = 0;
  let anyRedirectBlocked = false;
  for (const ship of ships) {
    if (ship.warp_disrupted) disruptedCount++;
    if (ship.deep_warp_bubble_active) bubbleCount++;
    if (ship.warp_redirect_blocked) anyRedirectBlocked = true;
  }
  return { disruptedCount, bubbleCount, anyRedirectBlocked };
}

export function isRedirectBlockedByWarp(ship: Pick<Ship, 'warp_redirect_blocked'>): boolean {
  return ship.warp_redirect_blocked === true;
}
