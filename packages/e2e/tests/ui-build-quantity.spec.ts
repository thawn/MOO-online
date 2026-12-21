import {
  test,
  expect,
  apiBaseUrl,
  seedTestGalaxy,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import { P1_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

test.describe('Ship build quantity', () => {
  test.beforeEach(async ({ request, page }) => {
    await seedTestGalaxy(request);
    await page.goto(viteBaseUrl());
    await waitForReady(page);
    await page.waitForFunction(() => typeof (window as any).__selectStar === 'function');
    await page.evaluate((id) => (window as any).__selectStar(id), P1_HOMESTAR_ID);
    await expect(page.locator('.build-btn')).toBeEnabled();
  });

  test('queues one ship by default and the requested number of ships', async ({
    page,
    request,
  }) => {
    const quantity = page.getByRole('spinbutton', { name: 'Ship quantity' });
    const queue = page.locator('.queue-item');
    await expect(quantity).toHaveValue('1');
    await page.locator('.build-btn').click();
    await expect(queue).toHaveCount(1);

    await quantity.fill('3');
    await page.locator('.build-btn').click();
    await expect(queue).toHaveCount(4);
    await expect(quantity).toHaveValue('1');

    const state = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json();
    expect(state.config.shipBuildQueues[String(P1_HOMESTAR_ID)]).toHaveLength(4);
  });

  test('does not allow empty, zero, negative, or fractional quantities', async ({ page }) => {
    const quantity = page.getByRole('spinbutton', { name: 'Ship quantity' });
    for (const value of ['', '0', '-1', '1.5']) {
      await quantity.fill(value);
      await expect(page.locator('.build-btn')).toBeDisabled();
    }
    await quantity.fill('1');
    await expect(page.locator('.build-btn')).toBeEnabled();
  });

  test('refreshes the queue if a later request fails', async ({ page }) => {
    let requests = 0;
    await page.route('**/api/build_ship', async (route) => {
      requests++;
      if (requests === 2) {
        await route.fulfill({ status: 500, json: { message: 'Queue failed' } });
      } else {
        await route.continue();
      }
    });

    await page.getByRole('spinbutton', { name: 'Ship quantity' }).fill('3');
    await page.locator('.build-btn').click();
    await expect(page.locator('.queue-item')).toHaveCount(1);
    await expect(page.getByText('Queue failed')).toBeVisible();
    expect(requests).toBe(2);
  });
});
