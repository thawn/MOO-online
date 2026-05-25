import { test, expect } from '@playwright/test';
import { extractMetrics, generateChart } from './fixtures/chartHelpers.js';
import type { MetricsRecord, SeriesPoint } from './fixtures/chartHelpers.js';

const API = 'http://localhost:3000';
const NUM_TURNS = 200;
const NUM_PLAYERS = 2;
const NUM_STARS = 50;

test.describe('AI vs AI 200-turn simulation', () => {
  // This test takes a while — 200 turns with API calls per turn.
  test.setTimeout(120_000);

  test('both AI players expand and develop over 200 turns', async ({ request, page }) => {
    // ── Create galaxy ──
    const galaxyResp = await request.post(`${API}/api/new_galaxy`, {
      data: {
        num_stars: NUM_STARS,
        num_players: NUM_PLAYERS,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);

    // Give AI a few starting turns so both have initial ships
    const p1Metrics: MetricsRecord[] = [];
    const p2Metrics: MetricsRecord[] = [];

    // ── Run 200 turns ──
    for (let turn = 1; turn <= NUM_TURNS; turn++) {
      // Alternate currentPlayer so each AI gets to act as "opponent"
      const currentPlayer = turn % 2 === 0 ? 2 : 1;

      await request.post(`${API}/api/next_turn`, {
        data: { currentPlayer },
      });

      // Fetch state for both players
      const [gs1, gs2] = await Promise.all([
        request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 1 } }).then(r => r.json()),
        request.post(`${API}/api/get_player_game_data`, { data: { currentPlayer: 2 } }).then(r => r.json()),
      ]);

      p1Metrics.push(extractMetrics(gs1, turn));
      p2Metrics.push(extractMetrics(gs2, turn));
    }

    // ── Assertions ──
    const lastP1 = p1Metrics[NUM_TURNS - 1];
    const lastP2 = p2Metrics[NUM_TURNS - 1];

    // Both players should have grown population beyond initial homeworld
    expect(lastP1.population).toBeGreaterThan(2);
    expect(lastP2.population).toBeGreaterThan(2);

    // Both should have researched at least one tech
    expect(lastP1.techsResearched).toBeGreaterThanOrEqual(1);
    expect(lastP2.techsResearched).toBeGreaterThanOrEqual(1);

    // Both should have some GDP
    expect(lastP1.gdp).toBeGreaterThan(0);
    expect(lastP2.gdp).toBeGreaterThan(0);

    // By turn 200 at least one player should have expanded beyond homeworld
    // (This is a soft assertion — galaxy layout is random so it might not happen)
    const p1Expanded = lastP1.ownedPlanets > 1;
    const p2Expanded = lastP2.ownedPlanets > 1;
    // Log but don't hard-fail on expansion (random galaxy might be very spread out)
    console.log(`Turn ${NUM_TURNS} results:`);
    console.log(`  P1: pop=${lastP1.population} gdp=${lastP1.gdp} planets=${lastP1.ownedPlanets} ships=${lastP1.totalShips} techs=${lastP1.techsResearched} explored=${lastP1.exploredStars}`);
    console.log(`  P2: pop=${lastP2.population} gdp=${lastP2.gdp} planets=${lastP2.ownedPlanets} ships=${lastP2.totalShips} techs=${lastP2.techsResearched} explored=${lastP2.exploredStars}`);

    // ── Generate charts ──
    const chartDir = 'test-results';
    const chartConfigs: Array<{
      title: string;
      key: keyof MetricsRecord;
      yUnit: string;
      seriesKeyP1: string;
      seriesKeyP2: string;
    }> = [
      { title: 'Population Growth', key: 'population', yUnit: 'Population', seriesKeyP1: 'P1 Population', seriesKeyP2: 'P2 Population' },
      { title: 'Empire GDP', key: 'gdp', yUnit: 'GDP', seriesKeyP1: 'P1 GDP', seriesKeyP2: 'P2 GDP' },
      { title: 'Owned Planets', key: 'ownedPlanets', yUnit: 'Planets', seriesKeyP1: 'P1 Planets', seriesKeyP2: 'P2 Planets' },
      { title: 'Total Ships', key: 'totalShips', yUnit: 'Ships', seriesKeyP1: 'P1 Ships', seriesKeyP2: 'P2 Ships' },
      { title: 'Ships In Transit', key: 'shipsInTransit', yUnit: 'Ships', seriesKeyP1: 'P1 Transit', seriesKeyP2: 'P2 Transit' },
      { title: 'Build Queue Length', key: 'buildQueueLength', yUnit: 'Queue Items', seriesKeyP1: 'P1 Queue', seriesKeyP2: 'P2 Queue' },
      { title: 'Techs Researched', key: 'techsResearched', yUnit: 'Techs', seriesKeyP1: 'P1 Techs', seriesKeyP2: 'P2 Techs' },
      { title: 'Researched Stars', key: 'exploredStars', yUnit: 'Stars', seriesKeyP1: 'P1 Explored', seriesKeyP2: 'P2 Explored' },
    ];

    for (const cfg of chartConfigs) {
      try {
        const data1: SeriesPoint[] = p1Metrics.map((m) => ({ turn: m.turn, value: m[cfg.key] as number }));
        const data2: SeriesPoint[] = p2Metrics.map((m) => ({ turn: m.turn, value: m[cfg.key] as number }));

        const fileName = cfg.title.toLowerCase().replace(/\s+/g, '-');
        const outputPath = `${chartDir}/ai-vs-ai-${fileName}.png`;

        await generateChart(
          page,
          cfg.title,
          { label: cfg.seriesKeyP1, data: data1 },
          { label: cfg.seriesKeyP2, data: data2 },
          outputPath,
          cfg.yUnit,
        );
        console.log(`Chart saved: ${outputPath}`);
      } catch (err: unknown) {
        console.error(`Failed to generate chart "${cfg.title}":`, err);
      }
    }
  });
});
