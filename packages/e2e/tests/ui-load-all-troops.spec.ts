import {
  test,
  expect,
  apiBaseUrl,
  getGameState,
  seedTestGalaxy,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import { P1_HOMEPLANET_ID, P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

for (const scenario of ['all', 'limited', 'failure'] as const) {
  test(`loads troops across collapsed fleet ships: ${scenario}`, async ({ page, request }) => {
    const state = (await getGameState(request, 1)) as any;
    const targets = state.ships.own.filter(
      (ship: any) => ship.design?.name === 'Interstellar Troop Transport'
    );
    expect(targets).toHaveLength(2);
    const combined = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
      data: { currentPlayer: 1, ship_ids: targets.map((ship: any) => ship.id) },
    });
    expect(combined.status()).toBe(200);
    const fleetId = (await combined.json()).fleet_id;
    const regularDesign = state.config.shipDesigns.find((d: any) => d.name === 'Troop Transport');
    expect(regularDesign).toBeTruthy();
    const donorDesign = { ...regularDesign, id: 90001, components: ['troop_pod', 'troop_pod'] };
    const donor = {
      ...targets[0],
      id: 90002,
      design_id: donorDesign.id,
      design: donorDesign,
      location_type: 'planet',
      location_id: P1_HOMEPLANET_ID,
      fleet_id: null,
      troops: 2,
    };
    const troops = new Map<number, number>(targets.map((ship: any) => [ship.id, 0]));
    let donorTroops = scenario === 'limited' ? 1 : 2;
    const transfers: any[] = [];

    await page.route('**/api/get_player_game_data', async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.config.shipDesigns.push(donorDesign);
      data.ships.own = data.ships.own.map((ship: any) =>
        troops.has(ship.id) ? { ...ship, troops: troops.get(ship.id), fleet_id: fleetId } : ship
      );
      if (donorTroops > 0) data.ships.own.push({ ...donor, troops: donorTroops });
      await route.fulfill({ response, json: data });
    });
    await page.route('**/api/transfer_troops', async (route) => {
      const body = route.request().postDataJSON();
      transfers.push(body);
      if (scenario === 'failure' && transfers.length === 2) {
        await route.fulfill({ status: 400, json: { message: 'Transfer failed' } });
        return;
      }
      expect(body.donor_ship_ids).toEqual([donor.id]);
      expect(donorTroops).toBeGreaterThan(0);
      troops.set(body.target_ship_id, 1);
      donorTroops--;
      await route.fulfill({
        json: {
          target_ship_id: body.target_ship_id,
          troops_loaded: 1,
          consumed_donor_ids: donorTroops === 0 ? [donor.id] : [],
        },
      });
    });

    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function');
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    const loadAll = page.getByRole('button', { name: 'Load All Troops' });
    await expect(loadAll).toBeVisible();
    await loadAll.click();

    await expect.poll(() => transfers.length).toBe(scenario === 'limited' ? 1 : 2);
    if (scenario !== 'limited') {
      expect(new Set(transfers.map((transfer) => transfer.target_ship_id))).toEqual(
        new Set(targets.map((ship: any) => ship.id))
      );
    }
    if (scenario === 'failure') {
      await expect(page.locator('.ship-error')).toContainText('Transfer failed');
      await expect(loadAll).toBeEnabled();
      expect(donorTroops).toBe(1);
    } else {
      await expect(loadAll).toBeHidden();
      expect(donorTroops).toBe(0);
      await page.locator('.fleet-header').click();
      if (scenario === 'all') {
        await expect(page.locator('.ship-row.fleet-member .ship-troops')).toHaveText([
          'Troops: 1/1',
          'Troops: 1/1',
        ]);
      } else {
        await expect(page.locator('.ship-row.fleet-member .ship-troops.empty')).toHaveCount(1);
      }
    }
  });
}
