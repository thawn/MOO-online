/**
 * Star click / tap / long-press / keyboard interaction handlers for the galaxy map.
 *
 * Exports `createStarInteractionHandlers` which returns an object of event
 * handlers.  Reactive state is accessed through the provided context.
 */

import type { Star } from '@mooo/shared';
import { starDistance } from '@mooo/shared';

export const STAR_COLORS: Record<string, string> = {
  'red-dwarf': '#aa2222',
  red: '#ff4444',
  orange: '#ffaa44',
  yellow: '#ffee44',
  white: '#ffffff',
  blue: '#6699ff',
  neutron: '#cc88ff',
  blackhole: '#444466',
};

/** Resolve a rendered star color from a star type name. */
export function starColor(type: string): string {
  return STAR_COLORS[type] ?? '#ffffff';
}

export interface StarInteractionCtx {
  targetSelectionMode: boolean;
  deploymentMode: boolean;
  getOriginStarId: () => number | null;

  getMovingShipId: () => number | null;
  getDeploymentSourceStarId: () => number | null;
  getHoveredDestStarId: () => number | null;
  setHoveredDestStarId: (id: number | null) => void;

  starsById: Record<number, Star>;
  getFtlSpeed: () => number;

  onselectstar?: (starId: number) => void;
  onmovetostar?: (starId: number) => void;
  ondeploytostar?: (starId: number | null) => void;
  onmovecancel?: () => void;
  ondeploycancel?: () => void;
  onstarselect?: (starId: number) => void;
  onhoverdeststar?: (starId: number | null) => void;
  ondeploymentstart?: (starId: number) => void;
}

export interface StarInteractionHandlers {
  handleStarClick: (starId: number) => void;
  handleStarKeydown: (event: KeyboardEvent, starId: number) => void;
  startLongPress: (starId: number) => void;
  cancelLongPress: () => void;
  handleTouchTap: (e: PointerEvent, starId: number) => void;
  cancelSingleTap: () => void;
  handleMapKeydown: (e: KeyboardEvent) => void;
  handleBackgroundClick: (e: MouseEvent | KeyboardEvent, dragging: boolean) => void;
  etaToStar: (destStarId: number) => number | null;
  readonly touchHandled: boolean;
}

export const LONG_PRESS_MS = 400;
export const DOUBLE_TAP_MS = 350;

export function createStarInteractionHandlers(ctx: StarInteractionCtx): StarInteractionHandlers {
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTapTime = 0;
  let lastTapStarId: number | null = null;
  let singleTapTimer: ReturnType<typeof setTimeout> | null = null;
  let touchHandled = false;

  function handleStarClick(starId: number) {
    if (ctx.targetSelectionMode) {
      if (starId !== ctx.getOriginStarId()) {
        if (ctx.getMovingShipId() != null) {
          ctx.onmovetostar?.(starId);
        } else {
          ctx.ondeploytostar?.(starId);
        }
      } else {
        if (ctx.getMovingShipId() != null) {
          // no-op
        } else {
          ctx.ondeploytostar?.(null);
        }
      }
    } else {
      ctx.onselectstar?.(starId);
    }
  }

  function handleStarKeydown(event: KeyboardEvent, starId: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleStarClick(starId);
    }
  }

  function startLongPress(starId: number) {
    if (longPressTimer !== null) clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      ctx.onstarselect?.(starId);
    }, LONG_PRESS_MS);
  }

  function cancelLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function handleTouchTap(e: PointerEvent, starId: number) {
    if (singleTapTimer !== null) {
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
    }

    const now = Date.now();
    if (now - lastTapTime < DOUBLE_TAP_MS && lastTapStarId === starId) {
      ctx.onstarselect?.(starId);
      lastTapTime = 0;
      lastTapStarId = null;
      touchHandled = true;
      return;
    }

    lastTapTime = now;
    lastTapStarId = starId;
    touchHandled = true;
    singleTapTimer = setTimeout(() => {
      singleTapTimer = null;
      lastTapTime = 0;
      lastTapStarId = null;
      touchHandled = false;
      handleStarClick(starId);
    }, DOUBLE_TAP_MS);
  }

  function cancelSingleTap() {
    if (singleTapTimer !== null) {
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
    }
    touchHandled = false;
  }

  function handleMapKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && ctx.targetSelectionMode) {
      e.preventDefault();
      if (ctx.getMovingShipId() != null) ctx.onmovecancel?.();
      if (ctx.getDeploymentSourceStarId() != null) ctx.ondeploycancel?.();
    }
  }

  function handleBackgroundClick(_e: MouseEvent | KeyboardEvent, dragging: boolean) {
    if (!dragging && ctx.targetSelectionMode) {
      if (ctx.getMovingShipId() != null) ctx.onmovecancel?.();
      if (ctx.getDeploymentSourceStarId() != null) ctx.ondeploycancel?.();
    }
  }

  function etaToStar(destStarId: number): number | null {
    const originStarId = ctx.getOriginStarId();
    if (originStarId === null) return null;
    const originStar = ctx.starsById[originStarId];
    if (!originStar) return null;
    const destStar = ctx.starsById[destStarId];
    if (!destStar) return null;
    const dist = starDistance(originStar, destStar);
    if (dist === 0) return 0;
    return Math.ceil(dist / (ctx.getFtlSpeed() ?? 0.01));
  }

  const handlers = {
    handleStarClick,
    handleStarKeydown,
    startLongPress,
    cancelLongPress,
    handleTouchTap,
    cancelSingleTap,
    handleMapKeydown,
    handleBackgroundClick,
    etaToStar,
    get touchHandled(): boolean {
      return touchHandled;
    },
  };

  return handlers;
}
