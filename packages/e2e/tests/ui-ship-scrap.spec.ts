import {
  test,
  expect,
  apiBaseUrl,
  getGameState,
  seedTestGalaxy,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import { P1_HOMESTAR_ID, STAR_WITHIN_RANGE } from './fixtures/galaxy.fixture.js';

type Ship = { id: number; fleet_id: number | null };

test.beforeEach(async ({ request }) => {
  await seedTestGalaxy(request);
});

async function openShips(page: import('@playwright/test').Page) {
  await page.goto(viteBaseUrl());
  await waitForReady(page);
  await page.waitForFunction(() => typeof (window as any).__selectStar === 'function');
  await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
  await expect(page.locator('.ship-panel')).toBeVisible();
}

test('right-click scraps a solo ship only after confirmation', async ({ page, request }) => {
  const state = (await getGameState(request, 1)) as any;
  const ships = state.ships.own as Ship[];
  await openShips(page);

  const row = page.locator(`.ships-section .ship-row[data-drag-id="${ships[0].id}"]`);
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Ship' }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  expect(((await getGameState(request, 1)) as any).ships.own).toHaveLength(ships.length);

  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Ship' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(row).toHaveCount(0);
  const remaining = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[0].id);
  expect(remaining).toHaveLength(ships.length - 1);
});

test('right-click scraps a fleet member without scrapping the fleet', async ({ page, request }) => {
  const ships = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
    data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
  });
  expect(res.ok()).toBeTruthy();
  await openShips(page);
  await page.locator('.ships-section .fleet-header').click();
  const row = page.locator(`.ships-section .ship-row[data-drag-id="${ships[0].id}"]`);
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Ship' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(row).toHaveCount(0);
  const remaining = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[0].id);
  expect(remaining.map((ship) => ship.id)).toContain(ships[1].id);
});

test('right-click scraps a whole fleet without affecting other ships', async ({
  page,
  request,
}) => {
  const ships = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
    data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
  });
  expect(res.ok()).toBeTruthy();
  await openShips(page);
  await page.locator('.ships-section .fleet-header').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Fleet' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.locator('.ships-section .fleet-header')).toHaveCount(0);
  const remaining = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[0].id);
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[1].id);
  expect(remaining).toHaveLength(ships.length - 2);
});

test('right-click scraps a ship in transit', async ({ page, request }) => {
  const ships = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  const res = await request.post(`${apiBaseUrl()}/api/move_ship`, {
    data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
  });
  expect(res.ok()).toBeTruthy();
  await openShips(page);
  const row = page.locator('.ship-row.transit').first();
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Ship' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(row).toHaveCount(0);
  const remaining = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[0].id);
});

test('right-click scraps a fleet in transit', async ({ page, request }) => {
  const ships = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  const combined = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
    data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
  });
  expect(combined.ok()).toBeTruthy();
  const moved = await request.post(`${apiBaseUrl()}/api/move_ship`, {
    data: { currentPlayer: 1, ship_id: ships[0].id, dest_star_id: STAR_WITHIN_RANGE },
  });
  expect(moved.ok()).toBeTruthy();
  await openShips(page);
  await page.locator('.fleet-header-transit').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Fleet' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.locator('.fleet-header-transit')).toHaveCount(0);
  const remaining = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[0].id);
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[1].id);
});

test('a fleet scrap failure refreshes ships already scrapped and shows the error', async ({
  page,
  request,
}) => {
  const ships = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  const res = await request.post(`${apiBaseUrl()}/api/combine_ships`, {
    data: { currentPlayer: 1, ship_ids: [ships[0].id, ships[1].id] },
  });
  expect(res.ok()).toBeTruthy();
  await page.route('**/api/scrap_ship', async (route) => {
    const body = route.request().postDataJSON();
    if (body.ship_id === ships[1].id) {
      await route.fulfill({ status: 500, json: { error: 'Scrapping failed' } });
    } else {
      await route.continue();
    }
  });
  await openShips(page);
  await page.locator('.ships-section .fleet-header').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Scrap Fleet' }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.locator('.ship-error')).toBeVisible();
  await expect(page.locator('.ships-section .fleet-header')).toContainText('1 ship');
  const remaining = ((await getGameState(request, 1)) as any).ships.own as Ship[];
  expect(remaining.map((ship) => ship.id)).not.toContain(ships[0].id);
  expect(remaining.map((ship) => ship.id)).toContain(ships[1].id);
});
