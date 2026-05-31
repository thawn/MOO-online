/**
 * Deterministic galaxy fixture for E2E tests.
 *
 * Seeds a known game state via API calls so E2E tests have predictable
 * star/planet IDs and spatial relationships regardless of random galaxy
 * generation. Stars are placed so that:
 *
 *   - P1 homeworld (star 1) at (0.1, 0.1)
 *   - Star 2 at (0.13, 0.13) — distance 0.042, within 0.1 range
 *   - Star 3 at (0.15, 0.08) — distance 0.054, within 0.1 range  (for redirect)
 *   - P2 homeworld (star 4) at (0.13, 0.18) — distance 0.082 from star 1, within range
 *   - Far stars (stars 5-10) at (0.5–0.9, 0.5–0.9) for general testing
 *
 * Planets:
 *   - Star 1: 3 planets (1 owned by P1, 2 uncolonized, one with special='rich')
 *   - Star 4: 1 planet (owned by P2, homeworld)
 *   - Stars 5-10: 1-2 uncolonized planets each
 *
 * Ships:
 *   - P1: 2 Scouts + 1 Colony Ship + 1 Destroyer at star 1
 *   - P2: 2 Scouts + 1 Colony Ship + 1 Destroyer at star 4
 *
 * Star 10 at (0.9, 0.9) has NO planets → will never be explored.
 *
 * All E2E tests that need a predictable galaxy should import this module and
 * call `seedTestGalaxy(request)` in their `beforeEach` instead of `newGalaxy`.
 *
 * Tests that explicitly test galaxy generation (e.g. ui.spec.ts app shell,
 * api-new-galaxy-validation.spec.ts) should continue using `new_galaxy`.
 */

import type { APIRequestContext } from '@playwright/test';
import { apiBaseUrl } from './api.js';

/** Star definitions for the deterministic test galaxy. */
export interface StarDef {
  id: number;  // will be assigned by DB during insert; we predict them
  name: string;
  type: string;
  x: number;
  y: number;
}

/** Planet definitions for the deterministic test galaxy. */
export interface PlanetDef {
  name: string;
  star_id: number;
  environment: string;
  size: string;
  special: string;
  owner_id: number | null;
  population: number;
  industry: number;
}

/** P1 homeworld star — where P1's ships start and homeworld planet sits. */
export const P1_HOMESTAR_ID = 1;

/** Star within range of P1 homeworld for ship movement tests. */
export const STAR_WITHIN_RANGE = 2;

/** Second star within range for redirect tests (different from STAR_WITHIN_RANGE). */
export const STAR_WITHIN_RANGE_2 = 3;

/** P2 homeworld star. */
export const P2_HOMESTAR_ID = 4;

/** P1 homeworld planet (owned by P1, at star 1). */
export const P1_HOMEPLANET_ID = 1;

/** Uncolonized planet at P1 homeworld star for colonize tests. */
export const P1_UNCOLONIZED_PLANET_ID = 2;

/** Uncolonized planet at P1 homeworld with special trait. */
export const P1_UNCOLONIZED_SPECIAL_ID = 3;

/** Uncolonized toxic planet at P1 homeworld star — not colonizable by default. */
export const P1_UNCOLONIZED_TOXIC_ID = 4;

/** P2 homeworld planet (owned by P2, at star 4). */
export const P2_HOMEPLANET_ID = 5;

/** Far star with no planets — never explored by either player. */
export const FAR_UNEXPLORED_STAR = 10;

/** Far star for general testing. */
export const FAR_STAR_ID = 5;

/** Ship IDs — assigned sequentially during galaxy seed.
 * P1 ship 1 = Scout, ship 2 = Colony Ship (the order from newGalaxy route).
 * Wait — newGalaxy spawns 2 scouts then 1 colony ship. But with our fixture
 * we use the seed endpoint which follows the same pattern.) */

/** Ship design IDs for predefined designs. */
export const SCOUT_DESIGN_NAME = 'Scout';
export const COLONY_SHIP_DESIGN_NAME = 'Colony Ship';

export async function seedTestGalaxy(request: APIRequestContext): Promise<{
  firstPlayerId: number;
}> {
  const res = await request.post(`${apiBaseUrl()}/api/seed_test_galaxy`, {
    data: {},
  });
  if (res.status() !== 200) {
    throw new Error(`seed_test_galaxy failed: ${await res.text()}`);
  }
  return res.json();
}
