import { test as base, expect as _expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

export const expect = _expect;

/** Resolve per-worker API base URL using Playwright parallel index */
export function resolveApiBaseUrl(parallelIndex: number): string {
  return `http://127.0.0.1:${4000 + parallelIndex}`;
}

/** Resolve per-worker Vite base URL using Playwright parallel index */
export function resolveViteBaseUrl(parallelIndex: number): string {
  return `http://127.0.0.1:${4074 + parallelIndex}`;
}

/** Module-local parallel index, set by the _workerSetup auto-fixture. */
let _parallelIndex = 0;

/**
 * API-only test fixture.  The `_workerSetup` fixture runs automatically for
 * every test (via `{ auto: true }`) and captures the parallel index from
 * `testInfo` **before** the test+beforeEach execute.  Unlike `workerIndex`,
 * `parallelIndex` is stable across worker restarts and guaranteed unique
 * among concurrently running workers.
 */
export const test = base.extend<{ _workerSetup: void }>({
  _workerSetup: [
    async ({}, use, testInfo) => {
      _parallelIndex = testInfo.parallelIndex;
      await use(undefined);
    },
    { auto: true },
  ],
});

/**
 * UI test fixture — always uses worker 0's API since Vite proxies to 4000.
 */
export const uiTest = test.extend<{ _uiWorkerSetup: void }>({
  _uiWorkerSetup: [
    async ({}, use) => {
      _parallelIndex = 0;
      await use(undefined);
    },
    { auto: true },
  ],
});

/** Get API base URL for the current worker */
export function apiBaseUrl(): string {
  return resolveApiBaseUrl(_parallelIndex);
}

export async function newGalaxy(request: APIRequestContext): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
    data: { currentPlayer: 1, num_stars: 10, num_players: 2 },
  });
  expect(res.status()).toBe(200);
  return res.json();
}

export async function seedTestGalaxy(request: APIRequestContext): Promise<{ firstPlayerId: number }> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, { data: {} });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed: ${await res.text()}`);
  }
  return res.json();
}

export async function nextTurn(request: APIRequestContext, currentPlayer: number): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/next_turn`, {
    data: { currentPlayer },
  });
  return res.json();
}

export async function getGameState(request: APIRequestContext, currentPlayer: number): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
    data: { currentPlayer },
  });
  return res.json();
}

export async function seedWithTechs(
  request: APIRequestContext,
  techIds: number[],
  opts?: { terraform_planet_id?: number },
): Promise<unknown> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
    data: {
      grant_techs: { '1': techIds },
      ...(opts?.terraform_planet_id ? { terraform_planet_id: opts.terraform_planet_id } : {}),
    },
  });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed (${res.status()}): ${await res.text()}`);
  }
  return res.json();
}

export async function waitForReady(page: Page): Promise<void> {
  await expect(page.getByText('Loading...')).toBeHidden({ timeout: 20_000 });
}
