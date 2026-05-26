import { test, expect, viteBaseUrl } from './fixtures/api.js';
import type { APIRequestContext } from '@playwright/test';
import { extractMetrics, generateChart } from './fixtures/chartHelpers.js';
import type { MetricsRecord, SeriesPoint } from './fixtures/chartHelpers.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { apiBaseUrl } from './fixtures/api.js';
const NUM_TURNS = 200;
const NUM_PLAYERS = 2;
const NUM_STARS = 50;

/**
 * Run a N-turn AI-vs-AI simulation and return metrics for each player.
 */
async function runAISimulation(
  request: APIRequestContext,
  numTurns: number,
  numStars: number,
): Promise<{ p1Metrics: MetricsRecord[]; p2Metrics: MetricsRecord[] }> {
  const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
    data: { num_stars: numStars, num_players: NUM_PLAYERS, currentPlayer: 1 },
  });
  expect(galaxyResp.status()).toBe(200);

  const p1Metrics: MetricsRecord[] = [];
  const p2Metrics: MetricsRecord[] = [];

  for (let turn = 1; turn <= numTurns; turn++) {
    const currentPlayer = turn % 2 === 0 ? 2 : 1;
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer } });
    const [gs1, gs2] = await Promise.all([
      request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } }).then((r) => r.json()),
      request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } }).then((r) => r.json()),
    ]);
    p1Metrics.push(extractMetrics(gs1, turn));
    p2Metrics.push(extractMetrics(gs2, turn));
  }

  return { p1Metrics, p2Metrics };
}

test.describe('AI vs AI 200-turn simulation', () => {
  test.setTimeout(120_000);

  test('both AI players colonize additional planets over 200 turns', async ({ request }) => {
    const { p1Metrics, p2Metrics } = await runAISimulation(request, NUM_TURNS, NUM_STARS);
    const lastP1 = p1Metrics[NUM_TURNS - 1];
    const lastP2 = p2Metrics[NUM_TURNS - 1];

    // Each AI must have at least 6 colonized star systems
    expect(lastP1.ownedStarSystems).toBeGreaterThanOrEqual(6);
    expect(lastP2.ownedStarSystems).toBeGreaterThanOrEqual(6);

    console.log(`Turn ${NUM_TURNS}: P1 stars=${lastP1.ownedStarSystems} planets=${lastP1.ownedPlanets} ships=${lastP1.totalShips} transit=${lastP1.shipsInTransit}, P2 stars=${lastP2.ownedStarSystems} planets=${lastP2.ownedPlanets} ships=${lastP2.totalShips} transit=${lastP2.shipsInTransit}`);
  });

  test('both AI players research techs over 200 turns', async ({ request }) => {
    const { p1Metrics, p2Metrics } = await runAISimulation(request, NUM_TURNS, NUM_STARS);
    const lastP1 = p1Metrics[NUM_TURNS - 1];
    const lastP2 = p2Metrics[NUM_TURNS - 1];

    expect(lastP1.techsResearched).toBeGreaterThanOrEqual(1);
    expect(lastP2.techsResearched).toBeGreaterThanOrEqual(1);

    console.log(`Turn ${NUM_TURNS}: P1 techs=${lastP1.techsResearched}, P2 techs=${lastP2.techsResearched}`);
  });

  test('both AI players send ships out to explore and colonize', async ({ request }) => {
    // Shorter run to just check that ships are moving and not stuck at homeworld
    const { p1Metrics, p2Metrics } = await runAISimulation(request, 50, NUM_STARS);
    const lastP1 = p1Metrics[49];
    const lastP2 = p2Metrics[49];

    // Ships should have moved out of homeworld — explored stars > 1 per player
    expect(lastP1.exploredStars).toBeGreaterThanOrEqual(2);
    expect(lastP2.exploredStars).toBeGreaterThanOrEqual(2);

    // Total ships should be increasing (AI is building colony ships)
    expect(lastP1.totalShips).toBeGreaterThanOrEqual(2);
    expect(lastP2.totalShips).toBeGreaterThanOrEqual(2);

    console.log(`Turn 50: P1 ships=${lastP1.totalShips} explored=${lastP1.exploredStars}, P2 ships=${lastP2.totalShips} explored=${lastP2.exploredStars}`);
  });

  test('both AI players expand and develop over 200 turns', async ({ request, page }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        num_stars: NUM_STARS,
        num_players: NUM_PLAYERS,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);

    const p1Metrics: MetricsRecord[] = [];
    const p2Metrics: MetricsRecord[] = [];
    const replaySnapshots: any[] = [];

    const initialSnapshot = await request.get(`${apiBaseUrl()}/api/export_game`).then(r => r.json());
    replaySnapshots.push(initialSnapshot);

    for (let turn = 1; turn <= NUM_TURNS; turn++) {
      const currentPlayer = turn % 2 === 0 ? 2 : 1;
      await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer } });
      const [gs1, gs2, snapshot] = await Promise.all([
        request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 1 } }).then(r => r.json()),
        request.post(`${apiBaseUrl()}/api/get_player_game_data`, { data: { currentPlayer: 2 } }).then(r => r.json()),
        request.get(`${apiBaseUrl()}/api/export_game`).then(r => r.json()),
      ]);
      p1Metrics.push(extractMetrics(gs1, turn));
      p2Metrics.push(extractMetrics(gs2, turn));
      replaySnapshots.push(snapshot);
    }

    const lastP1 = p1Metrics[NUM_TURNS - 1];
    const lastP2 = p2Metrics[NUM_TURNS - 1];

    expect(lastP1.population).toBeGreaterThan(2);
    expect(lastP2.population).toBeGreaterThan(2);
    expect(lastP1.techsResearched).toBeGreaterThanOrEqual(1);
    expect(lastP2.techsResearched).toBeGreaterThanOrEqual(1);
    expect(lastP1.gdp).toBeGreaterThan(0);
    expect(lastP2.gdp).toBeGreaterThan(0);

    console.log(`Turn ${NUM_TURNS} results:`);
    console.log(`  P1: pop=${lastP1.population} gdp=${lastP1.gdp} planets=${lastP1.ownedPlanets} star_systems=${lastP1.ownedStarSystems} ships=${lastP1.totalShips} techs=${lastP1.techsResearched} explored=${lastP1.exploredStars}`);
    console.log(`  P2: pop=${lastP2.population} gdp=${lastP2.gdp} planets=${lastP2.ownedPlanets} star_systems=${lastP2.ownedStarSystems} ships=${lastP2.totalShips} techs=${lastP2.techsResearched} explored=${lastP2.exploredStars}`);

    // ── Save replay file ──
    try {
      const replayDir = 'test-results';
      const replayPath = join(replayDir, 'ai-vs-ai.replay.json');
      writeFileSync(replayPath, JSON.stringify(replaySnapshots, null, 0));
      console.log(`Saved replay: ${replayPath}`);
    } catch (err) {
      console.error('Failed to save replay file:', err);
    }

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
      { title: 'Owned Star Systems', key: 'ownedStarSystems', yUnit: 'Star Systems', seriesKeyP1: 'P1 Star Systems', seriesKeyP2: 'P2 Star Systems' },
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

test.describe('Replay UI', () => {
  test.setTimeout(30_000);

  test('replay overlay appears after loading replay file via browser', async ({ request, page }) => {
    // Create a fresh galaxy
    await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: { num_stars: 10, num_players: 2, currentPlayer: 1 },
    });

    // Build 3 snapshots for replay
    const snap0 = await request.get(`${apiBaseUrl()}/api/export_game`).then(r => r.json());
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 1 } });
    const snap1 = await request.get(`${apiBaseUrl()}/api/export_game`).then(r => r.json());
    await request.post(`${apiBaseUrl()}/api/next_turn`, { data: { currentPlayer: 2 } });
    const snap2 = await request.get(`${apiBaseUrl()}/api/export_game`).then(r => r.json());
    const replay = [snap0, snap1, snap2];

    // Write temporary replay file
    const tmpPath = 'test-results/tmp-replay-test.json';
    writeFileSync(tmpPath, JSON.stringify(replay));

    // Navigate to the app and wait for load
    await page.goto(viteBaseUrl());
    const logs: string[] = [];
    page.on('console', (msg) => logs.push(msg.text()));
    page.on('pageerror', (err) => logs.push(`PAGEERROR: ${err.message}`));
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function', { timeout: 15_000 });
    await expect(page.getByText('Loading...')).toBeHidden({ timeout: 15_000 });

    // Open Settings modal and load replay via file input
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByText('Galaxy Settings')).toBeVisible();

    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Load Replay' }).click();
    const fc = await fileChooserPromise;
    await fc.setFiles(tmpPath);

    // Wait for Settings modal to close and replay to initialize
    await expect(page.getByText('Galaxy Settings')).toBeHidden({ timeout: 10_000 });

    // Verify replay overlay appears
    await expect(page.locator('.replay-overlay').first()).toBeVisible({ timeout: 15_000 });

    // Verify replay controls are present
    await expect(page.getByLabel('Play', { exact: true }).first()).toBeVisible();
    await expect(page.getByLabel('Exit replay').first()).toBeVisible();

    // Click Exit Replay should hide overlay
    await page.evaluate(() => {
      document.querySelector('[aria-label="Exit replay"]')?.dispatchEvent(new Event('click', { bubbles: true }));
    });
    await expect(page.locator('.replay-overlay').first()).toBeHidden({ timeout: 5000 });
  });
});
