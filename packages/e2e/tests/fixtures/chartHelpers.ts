import type { Page } from '@playwright/test';
import type { GameStateResponse } from '@mooo/shared';

export interface MetricsRecord {
  turn: number;
  population: number;
  gdp: number;
  ownedPlanets: number;
  ownedStarSystems: number;
  totalShips: number;
  shipsInTransit: number;
  buildQueueLength: number;
  techsResearched: number;
  researchPoints: number;
  exploredStars: number;
}

export function extractMetrics(state: GameStateResponse, turn: number): MetricsRecord {
  const owned = Object.values(state.planets.owned);
  const population = owned.reduce((s, p) => s + p.population, 0);
  const gdp = owned.reduce((s, p) => s + (p.stats?.current_gdp ?? 0), 0);
  const ownedPlanets = owned.length;
  const ownedStarIds = new Set<number>();
  for (const p of owned) ownedStarIds.add(p.star_id);
  const ownedStarSystems = ownedStarIds.size;
  const totalShips = state.ships.own.length;
  const shipsInTransit = state.ships.own.filter((s) => s.location_type === 'transit').length;
  const buildQueueLength = Object.values(state.config.shipBuildQueues).reduce(
    (s, q) => s + q.length,
    0
  );
  const techsResearched = state.research.researchedTechIds.length;
  const researchPoints = state.research.points;

  const exploredStarIds = new Set<number>();
  for (const p of Object.values(state.planets.owned)) exploredStarIds.add(p.star_id);
  for (const p of Object.values(state.planets.explored)) exploredStarIds.add(p.star_id);
  const exploredStars = exploredStarIds.size;

  return {
    turn,
    population: Math.round(population * 10) / 10,
    gdp: Math.round(gdp * 10) / 10,
    ownedPlanets,
    ownedStarSystems,
    totalShips,
    shipsInTransit,
    buildQueueLength,
    techsResearched,
    researchPoints: Math.round(researchPoints * 10) / 10,
    exploredStars,
  };
}

export interface SeriesPoint {
  turn: number;
  value: number;
}

interface ChartSeries {
  label: string;
  color: string;
  data: SeriesPoint[];
}

function buildSVG(title: string, series: ChartSeries[], yUnit: string = ''): string {
  const W = 900;
  const H = 450;
  const pad = { top: 50, right: 160, bottom: 50, left: 70 };
  const pw = W - pad.left - pad.right;
  const ph = H - pad.top - pad.bottom;

  const allVals = series.flatMap((s) => s.data.map((d) => d.value));
  const minV = Math.min(...allVals);
  const maxV = Math.max(...allVals);
  const range = maxV - minV || 1;
  const yMin = Math.min(0, minV - range * 0.05);
  const yMax = maxV + range * 0.05;

  const maxTurn = 200;

  const xScale = (t: number) => pad.left + (t / maxTurn) * pw;
  const yScale = (v: number) => pad.top + ph - ((v - yMin) / (yMax - yMin)) * ph;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">`;
  svg += `<rect width="${W}" height="${H}" fill="#fafafa"/>`;

  // Title
  svg += `<text x="${W / 2}" y="30" text-anchor="middle" font-size="18" font-weight="bold" fill="#333">${title}</text>`;

  // Grid
  const nGridY = 6;
  for (let i = 0; i <= nGridY; i++) {
    const val = yMin + (i / nGridY) * (yMax - yMin);
    const y = yScale(val);
    svg += `<line x1="${pad.left}" y1="${y}" x2="${pad.left + pw}" y2="${y}" stroke="#ddd" stroke-width="1"/>`;
    svg += `<text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#888">${formatNum(val)}</text>`;
  }

  // X axis ticks
  for (let t = 0; t <= maxTurn; t += 20) {
    const x = xScale(t);
    svg += `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + ph}" stroke="#eee" stroke-width="1"/>`;
    svg += `<text x="${x}" y="${pad.top + ph + 18}" text-anchor="middle" font-size="11" fill="#888">${t}</text>`;
  }
  svg += `<text x="${pad.left + pw / 2}" y="${H - 5}" text-anchor="middle" font-size="12" fill="#666">Turn</text>`;
  svg += `<text x="15" y="${pad.top + ph / 2}" text-anchor="middle" font-size="12" fill="#666" transform="rotate(-90,15,${pad.top + ph / 2})">${yUnit}</text>`;

  // Border
  svg += `<rect x="${pad.left}" y="${pad.top}" width="${pw}" height="${ph}" fill="none" stroke="#ccc" stroke-width="1"/>`;

  // Series lines + dots
  for (const s of series) {
    if (s.data.length < 2) continue;
    let pathD = '';
    for (let i = 0; i < s.data.length; i++) {
      const x = xScale(s.data[i].turn);
      const y = yScale(s.data[i].value);
      pathD += (i === 0 ? 'M' : 'L') + `${x},${y}`;
    }
    svg += `<path d="${pathD}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round"/>`;

    // Dots at sampled points (every 5th)
    for (let i = 0; i < s.data.length; i += 5) {
      const x = xScale(s.data[i].turn);
      const y = yScale(s.data[i].value);
      svg += `<circle cx="${x}" cy="${y}" r="2.5" fill="${s.color}"/>`;
    }
  }

  // Legend
  const legendX = pad.left + pw - 140;
  let legendY = pad.top + 16;
  for (const s of series) {
    svg += `<rect x="${legendX}" y="${legendY - 10}" width="14" height="14" rx="2" fill="${s.color}"/>`;
    svg += `<text x="${legendX + 20}" y="${legendY + 2}" font-size="12" fill="#444">${s.label}</text>`;
    legendY += 22;
  }

  svg += '</svg>';
  return svg;
}

function formatNum(n: number): string {
  if (Math.abs(n) >= 1000) return Math.round(n).toLocaleString();
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

export async function generateChart(
  page: Page,
  title: string,
  series1: { label: string; data: SeriesPoint[] },
  series2: { label: string; data: SeriesPoint[] },
  outputPath: string,
  yUnit: string = ''
): Promise<void> {
  const svg = buildSVG(
    title,
    [
      { label: series1.label, color: '#3b82f6', data: series1.data },
      { label: series2.label, color: '#ef4444', data: series2.data },
    ],
    yUnit
  );

  await page.setViewportSize({ width: 960, height: 512 });
  await page.setContent(
    `<!DOCTYPE html><html><body style="margin:0;padding:30px;display:flex;justify-content:center;align-items:center;background:white;">${svg}</body></html>`,
    { waitUntil: 'load' }
  );

  await page.screenshot({ path: outputPath, type: 'png', fullPage: false });
}
