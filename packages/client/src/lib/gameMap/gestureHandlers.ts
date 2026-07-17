/**
 * Pan/zoom + gesture handling for the galaxy map.
 *
 * Pure helpers live here; the reactive state ($state vx/vy/vw, svgEl) stays
 * in GameMap.svelte.  This module exports functions that read / mutate that
 * state through a context object.
 */

import {
  deriveVh,
  maxVy,
  maxVx,
  applyDrag,
  applyZoom,
  pixelToSvg,
  MAX_VW,
  MIN_VW,
  GALAXY_SIZE,
} from '../mapView.js';

export const mapViewKey = 'mooo_map_view';
export const DRAG_THRESHOLD = 4;

export interface GestureState {
  vx: number;
  vy: number;
  vw: number;
  svgWidth: number;
  svgHeight: number;
  dragging: boolean;
  svgEl: SVGSVGElement;
}

export interface PanHandlers {
  onPointerDown: (e: PointerEvent) => void;
  onPointerMove: (e: PointerEvent) => void;
  onPointerUp: (e: PointerEvent) => void;
  onWheel: (e: WheelEvent) => void;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** Restore persisted viewBox from localStorage or use defaults. */
export function loadViewState(): { vx: number; vy: number; vw: number } {
  try {
    const raw = localStorage.getItem(mapViewKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        typeof parsed.vx === 'number' &&
        typeof parsed.vy === 'number' &&
        typeof parsed.vw === 'number'
      ) {
        return {
          vx: clamp(parsed.vx, 0, GALAXY_SIZE),
          vy: clamp(parsed.vy, 0, GALAXY_SIZE),
          vw: clamp(parsed.vw, MIN_VW, MAX_VW),
        };
      }
    }
  } catch {
    /* ignore */
  }
  return { vx: 0, vy: 0, vw: MAX_VW };
}

/** Persist viewBox to localStorage. */
export function saveViewState(vx: number, vy: number, vw: number) {
  try {
    localStorage.setItem(mapViewKey, JSON.stringify({ vx, vy, vw }));
  } catch {
    /* ignore */
  }
}

/** Calculate distance between two points. */
export function pointerDistance(
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Calculate the center point between two pointers. */
export function pointerCenter(
  p1: { x: number; y: number },
  p2: { x: number; y: number }
): { x: number; y: number } {
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

export function createPanHandlers(state: GestureState): PanHandlers {
  // Pinch internal mutable state
  const pinchActiveFlag = { value: false };
  const pinchPointerIds = new Set<number>();
  const pinchPointerPositions = new Map<number, { x: number; y: number }>();
  let pinchStartDist = 0;
  let pinchCenterSvg = { x: 0, y: 0 };

  // Drag internal mutable state
  let dragPending = false;
  let pendingPointerId = -1;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartState = { vx: 0, vy: 0, vw: MAX_VW };

  return {
    onPointerDown(e: PointerEvent) {
      if (e.button !== 0 && e.pointerType !== 'touch') return;

      const rect = state.svgEl.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const pos = { x: px, y: py };

      pinchPointerPositions.set(e.pointerId, pos);

      if (pinchPointerIds.size === 1) {
        const firstId = [...pinchPointerIds][0];
        const firstPos = pinchPointerPositions.get(firstId)!;
        pinchStartDist = pointerDistance(firstPos, pos);
        const center = pointerCenter(firstPos, pos);
        pinchCenterSvg = pixelToSvg(
          { vx: state.vx, vy: state.vy, vw: state.vw },
          center.x,
          center.y,
          state.svgWidth,
          state.svgHeight
        );
        pinchActiveFlag.value = true;
        pinchPointerIds.add(e.pointerId);
        state.dragging = false;
        dragPending = false;
        return;
      }

      dragPending = true;
      pendingPointerId = e.pointerId;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragStartState = { vx: state.vx, vy: state.vy, vw: state.vw };
      pinchPointerIds.add(e.pointerId);
    },

    onPointerMove(e: PointerEvent) {
      const rect = state.svgEl.getBoundingClientRect();
      pinchPointerPositions.set(e.pointerId, {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });

      if (pinchActiveFlag.value && pinchPointerIds.size === 2) {
        const ids = [...pinchPointerIds];
        const p1 = pinchPointerPositions.get(ids[0])!;
        const p2 = pinchPointerPositions.get(ids[1])!;
        const currentDist = pointerDistance(p1, p2);
        const logDelta = Math.log(pinchStartDist / currentDist);
        const dampedFactor = Math.exp((logDelta * 200) / state.svgWidth);
        const next = applyZoom(
          { vx: state.vx, vy: state.vy, vw: state.vw },
          dampedFactor,
          pinchCenterSvg.x,
          pinchCenterSvg.y,
          state.svgWidth,
          state.svgHeight
        );
        state.vx = next.vx;
        state.vy = next.vy;
        state.vw = next.vw;
        pinchStartDist = currentDist;
        return;
      }

      if (!dragPending && !state.dragging) return;
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      if (!state.dragging) {
        if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
        state.dragging = true;
        dragPending = false;
        (e.currentTarget as Element).setPointerCapture(pendingPointerId);
      }
      const next = applyDrag(dragStartState, dx, dy, state.svgWidth, state.svgHeight);
      state.vx = next.vx;
      state.vy = next.vy;
    },

    onPointerUp(e: PointerEvent) {
      pinchPointerIds.delete(e.pointerId);
      pinchPointerPositions.delete(e.pointerId);

      if (pinchActiveFlag.value && pinchPointerIds.size <= 1) {
        pinchActiveFlag.value = false;
        if (pinchPointerIds.size === 1) {
          const remainingId = [...pinchPointerIds][0];
          const remainingPos = pinchPointerPositions.get(remainingId)!;
          const rect = state.svgEl.getBoundingClientRect();
          dragPending = true;
          pendingPointerId = remainingId;
          state.dragging = false;
          dragStartX = remainingPos.x + rect.left;
          dragStartY = remainingPos.y + rect.top;
          dragStartState = { vx: state.vx, vy: state.vy, vw: state.vw };
        } else {
          state.dragging = false;
          dragPending = false;
        }
      } else if (!pinchActiveFlag.value) {
        state.dragging = false;
        dragPending = false;
      }
    },

    onWheel(e: WheelEvent) {
      e.preventDefault();
      const rect = state.svgEl.getBoundingClientRect();
      const cursor = pixelToSvg(
        { vx: state.vx, vy: state.vy, vw: state.vw },
        e.clientX - rect.left,
        e.clientY - rect.top,
        state.svgWidth,
        state.svgHeight
      );
      const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15;
      const next = applyZoom(
        { vx: state.vx, vy: state.vy, vw: state.vw },
        factor,
        cursor.x,
        cursor.y,
        state.svgWidth,
        state.svgHeight
      );
      state.vx = next.vx;
      state.vy = next.vy;
      state.vw = next.vw;
    },
  };
}
