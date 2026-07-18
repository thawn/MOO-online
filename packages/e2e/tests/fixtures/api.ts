import { test as base, expect as _expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

export const expect = _expect;

const API_BASE = 4000;
const VITE_BASE = 4074;

export function resolveApiBaseUrl(parallelIndex: number): string {
  return `http://127.0.0.1:${API_BASE + parallelIndex}`;
}

export function resolveViteBaseUrl(parallelIndex: number): string {
  return `http://127.0.0.1:${VITE_BASE + parallelIndex}`;
}

let _parallelIndex = 0;

export const test = base.extend<{ _workerSetup: void }>({
  _workerSetup: [
    async ({}, use, testInfo) => {
      // eslint-disable-line no-empty-pattern
      _parallelIndex = testInfo.parallelIndex;
      await use(undefined);
    },
    { auto: true },
  ],
});

/* Derive API base URL from the parallel index set by the auto-fixture. */
export function apiBaseUrl(): string {
  return resolveApiBaseUrl(_parallelIndex);
}

/* Derive Vite base URL from the parallel index set by the auto-fixture.
 * Call from page.goto() to reach the correct per-worker Vite dev server. */
export function viteBaseUrl(): string {
  return resolveViteBaseUrl(_parallelIndex);
}

export async function newGalaxy(request: APIRequestContext): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

export async function seedTestGalaxy(
  request: APIRequestContext
): Promise<{ firstPlayerId: number }> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, { data: {} });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed: ${await res.text()}`);
  }
  return res.json();
}

export async function seedFastTestGalaxy(
  request: APIRequestContext
): Promise<{ firstPlayerId: number }> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_fast_test_galaxy`, { data: {} });
  if (res.status() !== 200) {
    throw new Error(`seed_fast_test_galaxy failed: ${await res.text()}`);
  }
  return { firstPlayerId: 1 };
}

export async function seedWarTestGalaxy(
  request: APIRequestContext
): Promise<{ firstPlayerId: number }> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_war_test_galaxy`, { data: {} });
  if (res.status() !== 200) {
    throw new Error(`seed_war_test_galaxy failed: ${await res.text()}`);
  }
  return res.json();
}

export async function seedCombatTestGalaxy(
  request: APIRequestContext
): Promise<{ firstPlayerId: number }> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
    data: { scenario: 'combat_test' },
  });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy (combat_test) failed: ${await res.text()}`);
  }
  return res.json();
}

export async function nextTurn(
  request: APIRequestContext,
  currentPlayer: number
): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
    data: { currentPlayer },
  });
  return res.json();
}

export async function getGameState(
  request: APIRequestContext,
  currentPlayer: number
): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer },
  });
  return res.json();
}

export async function seedWithOpts(
  request: APIRequestContext,
  opts: {
    grant_techs?: Record<string, string[]>;
    terraform_planet_id?: number;
    eliminate_players?: number[];
    scenario?: string;
  }
): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
    data: opts,
  });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed (${res.status()}): ${await res.text()}`);
  }
  return res.json();
}

export async function seedWithTechs(
  request: APIRequestContext,
  techNames: string[],
  seedOpts?: { terraform_planet_id?: number }
): Promise<unknown> {
  return seedWithOpts(request, {
    grant_techs: { '1': techNames },
    ...seedOpts,
  });
}

export async function waitForReady(page: Page): Promise<void> {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}

/** Clear persisted battle results so BattleModal does not auto-open on page load. */
export async function clearBattles(request: APIRequestContext, currentPlayer = 1): Promise<void> {
  await request.post(`${apiBaseUrl()}/api/clear_battles`, { data: { currentPlayer } });
}
