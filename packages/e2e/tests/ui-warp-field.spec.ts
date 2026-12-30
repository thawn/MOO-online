import {
  test,
  expect,
  apiBaseUrl,
  seedWithOpts,
  nextTurn,
  viteBaseUrl,
  waitForReady,
} from './fixtures/api.js';
import { P1_HOMESTAR_ID, P2_HOMESTAR_ID } from './fixtures/galaxy.fixture.js';

test.describe('Warp field disruptor UI feedback', () => {
  test('shows disrupted ship badge, map ring, modal status, and blocks redirect', async ({
    page,
    request,
  }) => {
    await seedWithOpts(request, {
      grant_techs: {
        '1': ['Deep Warp Bubble', 'Remote Redirect', 'Hyper Drive'],
        '2': ['Warp Field Disruptor'],
      },
    });

    const state = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json();
    const ship = state.ships.own.find((s: { location_type: string }) => s.location_type === 'star');
    expect(ship).toBeTruthy();
    expect(ship.location_id).toBe(P1_HOMESTAR_ID);

    const move = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: { currentPlayer: 1, ship_id: ship.id, dest_star_id: P2_HOMESTAR_ID },
    });
    expect(move.ok()).toBeTruthy();

    await nextTurn(request, 1);

    const after = await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json();
    const inTransit = after.ships.own.find((s: { id: number }) => s.id === ship.id);
    expect(inTransit?.location_type).toBe('transit');
    expect(inTransit?.warp_disrupted).toBe(true);
    expect(inTransit?.warp_redirect_blocked).toBe(true);

    await page.goto(viteBaseUrl());
    await waitForReady(page);

    await expect(page.getByTestId('warp-badge-disrupted').first()).toBeVisible();
    await expect(page.getByTestId('map-warp-disrupted').first()).toBeVisible();

    const transitShip = page.getByRole('button', {
      name: new RegExp(`Select transit ship ${ship.name}`),
    });
    await transitShip.click();

    const dialog = page.getByRole('dialog', { name: 'Ship details' });
    await expect(dialog).toContainText('Warp disrupted');
    await expect(dialog).toContainText('Slowed by a hostile warp field disruptor');
    const redirect = dialog.getByRole('button', { name: 'Redirect' });
    await expect(redirect).toBeDisabled();
    await expect(redirect).toHaveAttribute('title', /warp field disruptor/i);
  });
});
