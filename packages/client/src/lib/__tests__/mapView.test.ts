import { describe, it, expect } from 'vitest';
import {
  GALAXY_SIZE,
  MIN_VW,
  MAX_VW,
  deriveVh,
  maxVy,
  maxVx,
  applyDrag,
  applyZoom,
  pixelToSvg,
  computeStarLabelPlacements,
  starOwnerColors,
  recountStarOwners,
  getOwnerFractions,
  buildPieSegments,
  computeNameCharColors,
} from '../mapView.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

/** A square container: pixel aspect ratio 1:1 */
const SQUARE = { w: 800, h: 800 };

/** A landscape container: wider than tall (e.g. 800×400) */
const LANDSCAPE = { w: 800, h: 400 };

/** A portrait container: taller than wide (e.g. 400×800) */
const PORTRAIT = { w: 400, h: 800 };

function state(vx = 0, vy = 0, vw = MAX_VW) {
  return { vx, vy, vw };
}

// ── deriveVh ─────────────────────────────────────────────────────────────────

describe('deriveVh', () => {
  it('equals vw for a square container', () => {
    expect(deriveVh(1000, 800, 800)).toBe(1000);
  });

  it('is half of vw for a 2:1 landscape container', () => {
    expect(deriveVh(1000, 800, 400)).toBe(500);
  });

  it('is double vw for a 1:2 portrait container', () => {
    expect(deriveVh(1000, 400, 800)).toBe(2000);
  });

  it('falls back to vw when pixelWidth is 0 (before mount)', () => {
    expect(deriveVh(1000, 0, 800)).toBe(1000);
  });
});

// ── maxVy / maxVx ─────────────────────────────────────────────────────────────

describe('maxVy', () => {
  it('is 0 when vh equals GALAXY_SIZE (square, fully zoomed out)', () => {
    const vh = deriveVh(MAX_VW, SQUARE.w, SQUARE.h);
    expect(maxVy(vh)).toBe(0);
  });

  it('is positive when container is shorter than the galaxy (landscape)', () => {
    // landscape: vh = 500 when vw = 1000, so maxVy = 500
    const vh = deriveVh(MAX_VW, LANDSCAPE.w, LANDSCAPE.h);
    expect(maxVy(vh)).toBe(500);
  });

  it('is 0 when portrait (vh > GALAXY_SIZE, whole galaxy fits vertically)', () => {
    const vh = deriveVh(MAX_VW, PORTRAIT.w, PORTRAIT.h);
    // vh = 2000 > 1000, so there is nothing to pan: maxVy = 0
    expect(maxVy(vh)).toBe(0);
  });
});

describe('maxVx', () => {
  it('is 0 at full zoom-out', () => {
    expect(maxVx(MAX_VW)).toBe(0);
  });

  it('is positive when zoomed in', () => {
    expect(maxVx(500)).toBe(500);
  });
});

// ── The regression: vertical pan range in a short (landscape) container ──────

describe('vertical pan availability in a landscape (short) container', () => {
  it('allows panning to the bottom of the galaxy when zoomed out', () => {
    // Container is 800×400 pixels. At full zoom-out vw=1000, vh=500.
    // The bottom half of the galaxy (y 500–1000) is off-screen and must be reachable.
    const vh = deriveVh(MAX_VW, LANDSCAPE.w, LANDSCAPE.h);
    expect(maxVy(vh)).toBeGreaterThan(0);
  });

  it('panning down from top reaches the galaxy bottom exactly', () => {
    const { w, h } = LANDSCAPE;
    // Drag the full height of the container downward (i.e. finger moves down → view moves up)
    const s = applyDrag(state(0, 0, MAX_VW), 0, -h, w, h);
    // vy should now equal maxVy (500) — we've scrolled to the galaxy bottom
    const vh = deriveVh(MAX_VW, w, h);
    expect(s.vy).toBe(maxVy(vh));
  });

  it('cannot pan below the galaxy bottom', () => {
    const { w, h } = LANDSCAPE;
    // Try to drag 10× the container height downward
    const s = applyDrag(state(0, 0, MAX_VW), 0, -10 * h, w, h);
    const vh = deriveVh(MAX_VW, w, h);
    expect(s.vy).toBe(maxVy(vh));
  });

  it('cannot pan above the galaxy top', () => {
    const { w, h } = LANDSCAPE;
    const s = applyDrag(state(0, 250, MAX_VW), 0, 10 * h, w, h);
    expect(s.vy).toBe(0);
  });
});

// ── applyDrag ─────────────────────────────────────────────────────────────────

describe('applyDrag', () => {
  it('does not move when drag delta is zero', () => {
    const s = applyDrag(state(100, 100, 500), 0, 0, SQUARE.w, SQUARE.h);
    expect(s).toEqual({ vx: 100, vy: 100, vw: 500 });
  });

  it('moves left when dragging right (positive dx)', () => {
    // dragging right → viewport moves left → vx decreases
    const s = applyDrag(state(200, 0, 500), 100, 0, SQUARE.w, SQUARE.h);
    // 100 px at scale 500/800 = 62.5 SVG units
    expect(s.vx).toBeCloseTo(200 - 62.5);
  });

  it('moves up when dragging down (positive dy)', () => {
    const s = applyDrag(state(0, 200, 500), 0, 100, SQUARE.w, SQUARE.h);
    expect(s.vy).toBeCloseTo(200 - 62.5);
  });

  it('clamps vx to 0', () => {
    const s = applyDrag(state(10, 0, 500), 1000, 0, SQUARE.w, SQUARE.h);
    expect(s.vx).toBe(0);
  });

  it('clamps vx to maxVx', () => {
    const s = applyDrag(state(490, 0, 500), -1000, 0, SQUARE.w, SQUARE.h);
    expect(s.vx).toBe(maxVx(500));
  });

  it('does not change vw', () => {
    const s = applyDrag(state(0, 0, 600), 50, 50, SQUARE.w, SQUARE.h);
    expect(s.vw).toBe(600);
  });
});

// ── applyZoom ─────────────────────────────────────────────────────────────────

describe('applyZoom', () => {
  it('zooming in reduces vw', () => {
    const s = applyZoom(state(0, 0, MAX_VW), 1 / 1.15, 500, 500, SQUARE.w, SQUARE.h);
    expect(s.vw).toBeLessThan(MAX_VW);
  });

  it('zooming out increases vw', () => {
    const s = applyZoom(state(0, 0, 500), 1.15, 250, 250, SQUARE.w, SQUARE.h);
    expect(s.vw).toBeGreaterThan(500);
  });

  it('does not exceed MAX_VW when zooming out repeatedly', () => {
    let s = state(0, 0, 900);
    for (let i = 0; i < 20; i++) s = applyZoom(s, 1.15, 500, 500, SQUARE.w, SQUARE.h);
    expect(s.vw).toBe(MAX_VW);
  });

  it('does not go below MIN_VW when zooming in repeatedly', () => {
    let s = state(0, 0, 200);
    for (let i = 0; i < 20; i++) s = applyZoom(s, 1 / 1.15, 100, 100, SQUARE.w, SQUARE.h);
    expect(s.vw).toBe(MIN_VW);
  });

  it('keeps the cursor point fixed in SVG space', () => {
    // Cursor is at SVG (300, 300), zoom in by factor 0.5
    const cursorSvgX = 300,
      cursorSvgY = 300;
    const s = applyZoom(state(0, 0, MAX_VW), 0.5, cursorSvgX, cursorSvgY, SQUARE.w, SQUARE.h);
    // After zoom, cursor pixel position should map back to same SVG coords
    const pt = pixelToSvg(
      s,
      (cursorSvgX / MAX_VW) * SQUARE.w,
      (cursorSvgY / MAX_VW) * SQUARE.h,
      SQUARE.w,
      SQUARE.h
    );
    expect(pt.x).toBeCloseTo(cursorSvgX, 5);
    expect(pt.y).toBeCloseTo(cursorSvgY, 5);
  });

  it('clamps vy to maxVy after zooming in a landscape container', () => {
    // Start scrolled to the bottom of the galaxy in a landscape container
    const { w, h } = LANDSCAPE;
    const vh0 = deriveVh(MAX_VW, w, h); // 500
    const s0 = state(0, maxVy(vh0), MAX_VW); // vy=500

    // Zoom in: vw shrinks, so vh shrinks too, and maxVy grows — vy should still be valid
    const s1 = applyZoom(s0, 1 / 1.15, 0, 500, w, h);
    const vh1 = deriveVh(s1.vw, w, h);
    expect(s1.vy).toBeGreaterThanOrEqual(0);
    expect(s1.vy).toBeLessThanOrEqual(maxVy(vh1) + 0.001);
  });
});

// ── pixelToSvg ────────────────────────────────────────────────────────────────

describe('pixelToSvg', () => {
  it('maps top-left pixel to vx, vy', () => {
    const pt = pixelToSvg(state(100, 200, 500), 0, 0, SQUARE.w, SQUARE.h);
    expect(pt).toEqual({ x: 100, y: 200 });
  });

  it('maps center pixel to SVG center of viewport', () => {
    const s = state(0, 0, 1000);
    const pt = pixelToSvg(s, SQUARE.w / 2, SQUARE.h / 2, SQUARE.w, SQUARE.h);
    expect(pt.x).toBeCloseTo(500);
    expect(pt.y).toBeCloseTo(500);
  });

  it('accounts for non-square pixel aspect ratio', () => {
    // Landscape 800×400, vw=1000 → vh=500
    // Bottom-right pixel should map to (1000, 500)
    const pt = pixelToSvg(state(0, 0, MAX_VW), LANDSCAPE.w, LANDSCAPE.h, LANDSCAPE.w, LANDSCAPE.h);
    expect(pt.x).toBeCloseTo(GALAXY_SIZE);
    expect(pt.y).toBeCloseTo(500);
  });
});

// ── computeStarLabelPlacements ───────────────────────────────────────────────

describe('computeStarLabelPlacements', () => {
  // Labels can extend slightly beyond the map edge because text anchor offsets
  // are applied near borders and we do not hard-clamp text geometry.
  const LABEL_PADDING = 20;
  it('returns one placement for every star id', () => {
    const placements = computeStarLabelPlacements([
      { id: 1, x: 0.1, y: 0.1, name: 'Sol' },
      { id: 2, x: 0.2, y: 0.2, name: 'Vega' },
    ]);
    expect(Object.keys(placements).sort()).toEqual(['1', '2']);
  });

  it('chooses different anchors for very close neighboring stars', () => {
    const placements = computeStarLabelPlacements([
      { id: 1, x: 0.5, y: 0.5, name: 'Alpha' },
      { id: 2, x: 0.505, y: 0.5, name: 'Beta' },
    ]);
    expect(placements[1].textAnchor).not.toBe(placements[2].textAnchor);
  });

  it('keeps labels within map bounds for edge stars', () => {
    const placements = computeStarLabelPlacements([
      { id: 1, x: 0.0, y: 0.0, name: 'EdgeA' },
      { id: 2, x: 1.0, y: 1.0, name: 'EdgeB' },
    ]);
    for (const p of Object.values(placements)) {
      expect(p.x).toBeGreaterThanOrEqual(-LABEL_PADDING);
      expect(p.x).toBeLessThanOrEqual(GALAXY_SIZE + LABEL_PADDING);
      expect(p.y).toBeGreaterThanOrEqual(-LABEL_PADDING);
      expect(p.y).toBeLessThanOrEqual(GALAXY_SIZE + LABEL_PADDING);
    }
  });
});

// ── starOwnerColors ───────────────────────────────────────────────────────────

describe('starOwnerColors', () => {
  const PLAYERS: Record<number, string> = { 1: '#ff0000', 2: '#00ff00', 3: '#0000ff' };

  it('returns empty array when no planets have an owner', () => {
    const planets = [{ owner_id: null }, { owner_id: null }];
    expect(starOwnerColors(planets, PLAYERS)).toEqual([]);
  });

  it('returns a single entry for a star with one owner', () => {
    const planets = [{ owner_id: 1 }, { owner_id: null }];
    const result = starOwnerColors(planets, PLAYERS);
    expect(result).toEqual([{ id: 1, color: '#ff0000', count: 0 }]);
  });

  it('returns two entries in ascending id order for two owners', () => {
    const planets = [{ owner_id: 2 }, { owner_id: 1 }];
    const result = starOwnerColors(planets, PLAYERS);
    expect(result).toEqual([
      { id: 1, color: '#ff0000', count: 0 },
      { id: 2, color: '#00ff00', count: 0 },
    ]);
  });

  it('deduplicates: two planets with the same owner produce one entry', () => {
    const planets = [{ owner_id: 1 }, { owner_id: 1 }];
    const result = starOwnerColors(planets, PLAYERS);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(1);
  });

  it('skips owner ids not present in the players map', () => {
    const planets = [{ owner_id: 99 }];
    expect(starOwnerColors(planets, PLAYERS)).toEqual([]);
  });

  it('returns empty array for an empty planet list', () => {
    expect(starOwnerColors([], PLAYERS)).toEqual([]);
  });
});

// ── buildPieSegments ──────────────────────────────────────────────────────────

describe('buildPieSegments', () => {
  it('returns empty array for empty input', () => {
    expect(buildPieSegments([], 10)).toEqual([]);
  });

  it('returns a single full-circle segment for one color', () => {
    const segs = buildPieSegments([{ color: '#ff0000', fraction: 1 }], 10);
    expect(segs).toHaveLength(1);
    expect(segs[0].color).toBe('#ff0000');
    expect(segs[0].d.match(/A/g)).toHaveLength(2);
  });

  it('returns N segments for N entries', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 1 / 3 },
        { color: '#00ff00', fraction: 1 / 3 },
        { color: '#0000ff', fraction: 1 / 3 },
      ],
      10
    );
    expect(segs).toHaveLength(3);
  });

  it('each segment has the correct color', () => {
    const segs = buildPieSegments(
      [
        { color: '#aabbcc', fraction: 0.5 },
        { color: '#112233', fraction: 0.5 },
      ],
      10
    );
    expect(segs.map((s) => s.color)).toEqual(['#aabbcc', '#112233']);
  });

  it('multi-segment paths start at origin (M 0 0)', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 0.5 },
        { color: '#00ff00', fraction: 0.5 },
      ],
      10
    );
    for (const seg of segs) {
      expect(seg.d).toMatch(/^M 0 0/);
    }
  });

  it('uses large-arc flag for 50/50 split (each segment is a semicircle)', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 0.5 },
        { color: '#00ff00', fraction: 0.5 },
      ],
      10
    );
    for (const seg of segs) {
      const arcMatch = seg.d.match(/A \d+ \d+ 0 (\d) 1/);
      expect(arcMatch?.[1]).toBe('1');
    }
  });

  it('uses large-arc flag when fraction >= 0.5', () => {
    const segs = buildPieSegments(
      [
        { color: '#f00', fraction: 0.75 },
        { color: '#0f0', fraction: 0.25 },
      ],
      10
    );
    expect(segs[0].d).toMatch(/A 10 10 0 1 1/);
    expect(segs[1].d).toMatch(/A 10 10 0 0 1/);
  });

  it('produces proportional segments for 2:1 ratio', () => {
    const segs = buildPieSegments(
      [
        { color: '#ff0000', fraction: 2 / 3 },
        { color: '#00ff00', fraction: 1 / 3 },
      ],
      10
    );
    expect(segs).toHaveLength(2);
    expect(segs[0].color).toBe('#ff0000');
    expect(segs[1].color).toBe('#00ff00');
  });
});

// ── recountStarOwners ─────────────────────────────────────────────────────────

describe('recountStarOwners', () => {
  it('counts planets per owner: 2 vs 1', () => {
    const owners = [
      { id: 1, color: 'red', count: 0 },
      { id: 2, color: 'green', count: 0 },
    ];
    const planets = [{ owner_id: 1 }, { owner_id: 1 }, { owner_id: 2 }];
    const result = recountStarOwners(owners, planets);
    expect(result[0].count).toBe(2);
    expect(result[1].count).toBe(1);
  });

  it('ignores unowned planets', () => {
    const owners = [{ id: 1, color: 'red', count: 0 }];
    const planets = [{ owner_id: 1 }, { owner_id: null }];
    const result = recountStarOwners(owners, planets);
    expect(result[0].count).toBe(1);
  });
});

// ── getOwnerFractions ─────────────────────────────────────────────────────────

describe('getOwnerFractions', () => {
  it('returns [2/3, 1/3] for 2 vs 1 planets', () => {
    const owners = [
      { id: 1, color: 'red', count: 2 },
      { id: 2, color: 'green', count: 1 },
    ];
    expect(getOwnerFractions(owners)).toEqual([2 / 3, 1 / 3]);
  });

  it('returns equal fractions when all counts are 0', () => {
    const owners = [
      { id: 1, color: 'red', count: 0 },
      { id: 2, color: 'green', count: 0 },
    ];
    expect(getOwnerFractions(owners)).toEqual([0.5, 0.5]);
  });
});

// ── computeNameCharColors ──────────────────────────────────────────────────────

describe('computeNameCharColors', () => {
  it('assigns first 4 to owner 0, last 2 to owner 1 (2:1, 6-char name)', () => {
    const result = computeNameCharColors('Alpha ', [2 / 3, 1 / 3]);
    expect(result[0].colorIdx).toBe(0);
    expect(result[3].colorIdx).toBe(0);
    expect(result[4].colorIdx).toBe(1);
    expect(result[5].colorIdx).toBe(1);
  });

  it('assigns all chars to owner 0 for single owner', () => {
    const result = computeNameCharColors('Sol', [1]);
    expect(result.every((c) => c.colorIdx === 0)).toBe(true);
    expect(result.map((c) => c.ch)).toEqual(['S', 'o', 'l']);
  });

  it('handles 3-char name with 2:1 ratio', () => {
    const result = computeNameCharColors('Foo', [2 / 3, 1 / 3]);
    expect(result[0].colorIdx).toBe(0);
    expect(result[1].colorIdx).toBe(0);
    expect(result[2].colorIdx).toBe(1);
  });

  it('9 chars, 2:1 ratio → 6 chars owner 0, 3 chars owner 1', () => {
    const result = computeNameCharColors('Aldebaran', [2 / 3, 1 / 3]);
    const p0Count = result.filter((c) => c.colorIdx === 0).length;
    const p1Count = result.filter((c) => c.colorIdx === 1).length;
    // ceil(9 * 2/3) = 6 for owner 0, remainder 3 for owner 1
    expect(p0Count).toBe(6);
    expect(p1Count).toBe(3);
  });
});
