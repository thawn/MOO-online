/**
 * Pure pan/zoom state machine for the galaxy map.
 *
 * The galaxy occupies a square SVG coordinate space of GALAXY_SIZE × GALAXY_SIZE units.
 * The visible viewport is defined by (vx, vy, vw, vh) where:
 *   - vx, vy  – top-left corner of the viewport in SVG units
 *   - vw      – viewport width in SVG units (the zoom level)
 *   - vh      – viewport height in SVG units, derived from vw and the pixel aspect ratio
 *
 * Because the SVG element always fills its CSS box (width/height: 100%), the pixel
 * aspect ratio of the rendered element drives vh:
 *
 *   vh = vw * (pixelHeight / pixelWidth)
 *
 * This means:
 *   - At full zoom-out (vw = GALAXY_SIZE) the entire galaxy width is visible.
 *   - If the container is shorter than it is wide, vh < GALAXY_SIZE and vertical
 *     panning is enabled over the range [0, GALAXY_SIZE - vh].
 */

export const GALAXY_SIZE = 1000;
export const MIN_VW = 100;
export const MAX_VW = GALAXY_SIZE;

export interface ViewState {
  vx: number;
  vy: number;
  vw: number;
}

/**
 * Label anchor metadata for a star name in SVG space.
 *
 * @property x - SVG x-coordinate where the text anchor point should be placed.
 * @property y - SVG y-coordinate where the text baseline anchor should be placed.
 * @property textAnchor - SVG text-anchor value used to align text around (x, y).
 */
export interface StarLabelPlacement {
  x: number;
  y: number;
  textAnchor: 'start' | 'middle' | 'end';
}

/**
 * Clamp a numeric value into a closed interval.
 *
 * @param v - Input value.
 * @param lo - Lower bound (inclusive).
 * @param hi - Upper bound (inclusive).
 * @returns Clamped value within `[lo, hi]`.
 */
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Derive vh from vw and the pixel dimensions of the rendered SVG element. */
export function deriveVh(vw: number, pixelWidth: number, pixelHeight: number): number {
  if (pixelWidth <= 0) return vw;
  return vw * (pixelHeight / pixelWidth);
}

/** Maximum vy: the furthest down we can pan before the galaxy bottom leaves the viewport. */
export function maxVy(vh: number): number {
  return Math.max(0, GALAXY_SIZE - vh);
}

/** Maximum vx: the furthest right we can pan. */
export function maxVx(vw: number): number {
  return Math.max(0, GALAXY_SIZE - vw);
}

/**
 * Apply a drag delta (in pixels) to the current view state.
 *
 * @param state   Current view state
 * @param dx      Horizontal drag delta in pixels (positive = dragged right)
 * @param dy      Vertical drag delta in pixels (positive = dragged down)
 * @param pixelWidth   Rendered SVG width in pixels
 * @param pixelHeight  Rendered SVG height in pixels
 */
export function applyDrag(
  state: ViewState,
  dx: number,
  dy: number,
  pixelWidth: number,
  pixelHeight: number,
): ViewState {
  const vh = deriveVh(state.vw, pixelWidth, pixelHeight);
  const svgDx = dx * (state.vw / pixelWidth);
  const svgDy = dy * (vh / pixelHeight);
  return {
    vw: state.vw,
    vx: clamp(state.vx - svgDx, 0, maxVx(state.vw)),
    vy: clamp(state.vy - svgDy, 0, maxVy(vh)),
  };
}

/**
 * Apply a wheel zoom event, keeping the cursor position fixed in SVG space.
 *
 * @param state        Current view state
 * @param factor       Zoom factor (>1 zooms out, <1 zooms in)
 * @param cursorSvgX   Cursor X in SVG units
 * @param cursorSvgY   Cursor Y in SVG units
 * @param pixelWidth   Rendered SVG width in pixels
 * @param pixelHeight  Rendered SVG height in pixels
 */
export function applyZoom(
  state: ViewState,
  factor: number,
  cursorSvgX: number,
  cursorSvgY: number,
  pixelWidth: number,
  pixelHeight: number,
): ViewState {
  const oldVh = deriveVh(state.vw, pixelWidth, pixelHeight);
  const newVw = clamp(state.vw * factor, MIN_VW, MAX_VW);
  const newVh = deriveVh(newVw, pixelWidth, pixelHeight);

  const newVx = clamp(
    cursorSvgX - (cursorSvgX - state.vx) * (newVw / state.vw),
    0,
    maxVx(newVw),
  );
  const newVy = clamp(
    cursorSvgY - (cursorSvgY - state.vy) * (newVh / oldVh),
    0,
    maxVy(newVh),
  );

  return { vw: newVw, vx: newVx, vy: newVy };
}

/**
 * Convert a pointer position (pixels relative to the SVG element's top-left)
 * into SVG coordinate space.
 */
export function pixelToSvg(
  state: ViewState,
  px: number,
  py: number,
  pixelWidth: number,
  pixelHeight: number,
): { x: number; y: number } {
  const vh = deriveVh(state.vw, pixelWidth, pixelHeight);
  return {
    x: state.vx + (px / pixelWidth) * state.vw,
    y: state.vy + (py / pixelHeight) * vh,
  };
}

type LabelCandidate = {
  x: number;
  y: number;
  textAnchor: 'start' | 'middle' | 'end';
};

type Rect = { x1: number; y1: number; x2: number; y2: number };

/**
 * Stable ordering for star-label placement pass (top-to-bottom, then left-to-right).
 *
 * @param a - First star point in map space.
 * @param b - Second star point in map space.
 * @returns Negative/zero/positive comparator result for `Array.prototype.sort`.
 */
function compareStarsByPosition(
  a: { id: number; x: number; y: number },
  b: { id: number; x: number; y: number },
): number {
  return a.y !== b.y ? a.y - b.y : (a.x !== b.x ? a.x - b.x : a.id - b.id);
}

/**
 * Check rectangle overlap in 2D Cartesian coordinates.
 *
 * @param a - First rectangle.
 * @param b - Second rectangle.
 * @returns `true` when rectangles overlap, otherwise `false`.
 */
function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
}

/**
 * Check whether a point lies inside a rectangle.
 *
 * @param px - Point x-coordinate.
 * @param py - Point y-coordinate.
 * @param rect - Rectangle to test against.
 * @returns `true` when point is inside the rectangle bounds.
 */
function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x1 && px <= rect.x2 && py >= rect.y1 && py <= rect.y2;
}

/**
 * Estimate a text bounding rectangle for collision checks.
 *
 * @param candidate - Proposed label anchor and alignment.
 * @param label - Label text content.
 * @returns Estimated rectangle occupied by the text.
 */
function estimateLabelRect(candidate: LabelCandidate, label: string): Rect {
  const charWidth = 5.4;
  const textWidth = Math.max(10, label.length * charWidth);
  const textHeight = 10;
  const yTop = candidate.y - textHeight * 0.65;
  const yBottom = yTop + textHeight;

  if (candidate.textAnchor === 'start') {
    return { x1: candidate.x, y1: yTop, x2: candidate.x + textWidth, y2: yBottom };
  }
  if (candidate.textAnchor === 'end') {
    return { x1: candidate.x - textWidth, y1: yTop, x2: candidate.x, y2: yBottom };
  }
  return {
    x1: candidate.x - textWidth / 2,
    y1: yTop,
    x2: candidate.x + textWidth / 2,
    y2: yBottom,
  };
}

/**
 * Compute non-overlapping label placements for stars on the SVG galaxy map.
 *
 * @param stars - Stars with `id`, `x`, `y`, and `name` where `x`/`y` are normalized 0..1 positions.
 * @returns A mapping from star id to label placement (anchor point + text alignment).
 */
export function computeStarLabelPlacements(
  stars: Array<{ id: number; x: number; y: number; name: string }>,
): Record<number, StarLabelPlacement> {
  const placedRects: Rect[] = [];
  const placements: Record<number, StarLabelPlacement> = {};
  const starPoints = stars.map((s) => ({ id: s.id, x: s.x * GALAXY_SIZE, y: s.y * GALAXY_SIZE, name: s.name }));

  const sorted = [...starPoints].sort(compareStarsByPosition);
  for (const star of sorted) {
    const candidates: LabelCandidate[] = [
      { x: star.x + 8, y: star.y + 4, textAnchor: 'start' },
      { x: star.x - 8, y: star.y + 4, textAnchor: 'end' },
      { x: star.x, y: star.y - 8, textAnchor: 'middle' },
      { x: star.x, y: star.y + 12, textAnchor: 'middle' },
    ];

    let bestCandidate = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const rect = estimateLabelRect(candidate, star.name);
      let score = 0;

      for (const existing of placedRects) {
        if (rectsOverlap(rect, existing)) score += 100;
      }

      for (const other of starPoints) {
        const distanceX = Math.abs(other.x - star.x);
        const distanceY = Math.abs(other.y - star.y);
        if (distanceX > 40 || distanceY > 40) continue;
        if (pointInRect(other.x, other.y, rect)) {
          score += other.id === star.id ? 5 : 40;
        }
      }

      if (score < bestScore) {
        bestScore = score;
        bestCandidate = candidate;
      }
      if (score === 0) break;
    }

    placements[star.id] = bestCandidate;
    placedRects.push(estimateLabelRect(bestCandidate, star.name));
  }

  return placements;
}
