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
