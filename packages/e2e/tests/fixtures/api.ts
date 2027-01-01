import { test as base, expect as _expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';
import type { GameStateResponse } from '@mooo/shared';
import { resolveWorkerPort } from '../../runtime.js';

export const expect = _expect;

export function resolveApiBaseUrl(parallelIndex: number): string {
  return `http://127.0.0.1:${resolveWorkerPort(parallelIndex)}`;
}

export function resolveViteBaseUrl(parallelIndex: number): string {
  return `http://127.0.0.1:${resolveWorkerPort(parallelIndex)}`;
}

let _parallelIndex = 0;

export const test = base.extend<{ _workerSetup: void }>({
  _workerSetup: [
    async ({}, use, testInfo) => {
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

/* Derive the app base URL from the parallel index set by the auto-fixture.
 * Each per-worker API server also serves the built client bundle at `/`. */
export function viteBaseUrl(): string {
  return resolveViteBaseUrl(_parallelIndex);
}

export async function newGalaxy(request: APIRequestContext): Promise<GameStateResponse> {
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
  let body = await res.json();

  for (let attempts = 0; attempts < 10; attempts++) {
    const offers = (
      body as {
        pendingTreatyOffers?: Array<{ id: number; treatyType: string }>;
      }
    ).pendingTreatyOffers;
    if (!offers || offers.length === 0) break;

    const offer = offers[0];
    const action = offer.treatyType === 'war' ? 'acknowledge' : 'decline';
    const resolveRes = await request.post(`${apiBaseUrl()}/api/resolve_treaty_offer`, {
      data: { currentPlayer, offerId: offer.id, action },
    });
    body = await resolveRes.json();
  }

  return body;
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
    player_credits?: Record<string, number>;
    production_ready?: boolean;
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
