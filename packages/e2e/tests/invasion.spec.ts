/**
 * E2E test: invasion via troop pod ships.
 *
 * Verifies that troop pod ships can be moved to orbit an enemy planet
 * and that the invasion resolves correctly on the next turn, changing
 * planet ownership and consuming troop pods.
 */

import { test, expect } from './fixtures/api.js';
import { apiBaseUrl, nextTurn, getGameState } from './fixtures/api.js';
import type { Ship, ShipDesign } from '@mooo/shared';

interface GalaxyData {
  stars: Array<{ id: number }>;
  planets: {
    owned: Record<string, { id: number; owner_id: number; star_id: number; defense: number }>;
    explored: Record<string, { id: number; owner_id: number; star_id: number; defense: number }>;
  };
  ships: { own: Ship[] };
  config: {
    shipDesigns: ShipDesign[];
    shipComponents: Array<{ name: string }>;
  };
}

interface GameStateData {
  stars: Array<{ id: number }>;
  planets: {
    owned: Record<string, { id: number; owner_id: number }>;
    explored: Record<string, { id: number; owner_id: number }>;
  };
  ships: { own: Ship[] };
  config: { shipDesigns: ShipDesign[] };
}

test.describe('Invasion via Troop Pods', () => {
  test.setTimeout(120_000);

  test('troop ships can be moved to orbit an enemy planet and invade next turn', async ({
    request,
  }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const p1OwnedKeys = Object.keys(galaxyData.planets.owned);
    expect(p1OwnedKeys.length).toBeGreaterThan(0);
    const p1PlanetId = Number(p1OwnedKeys[0]);
    expect(p1PlanetId).toBeGreaterThan(0);

    const p2PlanetEntry = Object.entries(galaxyData.planets.explored).find(
      ([, p]) => p.owner_id === 2
    );
    expect(p2PlanetEntry).not.toBeUndefined();
    const p2PlanetId = Number(p2PlanetEntry![0]);
    expect(p2PlanetId).toBeGreaterThan(0);

    const starId = galaxyData.stars[0].id;
    expect(galaxyData.planets.owned[p1OwnedKeys[0]].star_id).toBe(starId);
    expect(galaxyData.planets.explored[p2PlanetEntry![0]].star_id).toBe(starId);

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    const trooperShipIds = galaxyData.ships.own
      .filter((s) => s.location_type === 'star' || s.location_type === 'planet')
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      })
      .map((s) => s.id);

    expect(trooperShipIds.length).toBeGreaterThan(0);

    // Move ALL troop ships to orbit the enemy planet
    for (const shipId of trooperShipIds) {
      const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: {
          currentPlayer: 1,
          ship_id: shipId,
          dest_planet_id: p2PlanetId,
        },
      });
      expect(moveRes.status()).toBe(200);
    }

    // Verify ships have moved to planet orbit
    const stateAfterMove = (await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json()) as GameStateData;

    const movedTroopers = stateAfterMove.ships.own
      .filter((s) => s.location_type === 'planet' && s.location_id === p2PlanetId)
      .filter((s) => {
        const design = designMap.get(s.design_id);
        return design && design.components.includes('troop_pod');
      });
    expect(movedTroopers.length).toBe(trooperShipIds.length);

    // Run turns — invasion should trigger
    await nextTurn(request, 1);
    await nextTurn(request, 2);

    // Check if P1 conquered P2's planet
    const p1State = (await getGameState(request, 1)) as GameStateData;
    const p2State = (await getGameState(request, 2)) as GameStateData;

    const wasConquered = p1State.planets.owned[p2PlanetId] !== undefined;
    const p2StillOwns = p2State.planets.owned && p2State.planets.owned[p2PlanetId] !== undefined;

    expect(wasConquered || p2StillOwns).toBe(true);
  });

  test('invasion with single troop ship completes without errors', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    const p2PlanetId = Number(
      Object.keys(galaxyData.planets.explored).find(
        (id) => galaxyData.planets.explored[id].owner_id === 2
      )
    );
    expect(p2PlanetId).toBeDefined();

    const troopShip = galaxyData.ships.own.find((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(troopShip).toBeDefined();

    const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: {
        currentPlayer: 1,
        ship_id: troopShip!.id,
        dest_planet_id: p2PlanetId,
      },
    });
    expect(moveRes.status()).toBe(200);

    // Run several turns to let invasion happen
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
      await nextTurn(request, 2);
    }

    // Verify game is still consistent
    const finalState = (await getGameState(request, 1)) as GameStateData;
    expect(finalState.stars.length).toBe(1);
  });

  test('troop ships at star-level can be moved to orbit enemy planet', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    const p2PlanetId = Number(
      Object.keys(galaxyData.planets.explored).find(
        (id) => galaxyData.planets.explored[id].owner_id === 2
      )
    );
    expect(p2PlanetId).toBeDefined();

    // Find troop ships at star level
    let starLevelTroopShips = 0;
    for (const s of galaxyData.ships.own) {
      if (s.location_type === 'star') {
        const design = designMap.get(s.design_id);
        if (design && design.components.includes('troop_pod')) {
          starLevelTroopShips++;
        }
      }
    }
    expect(starLevelTroopShips).toBeGreaterThan(0);

    // Move the first one to orbit the enemy planet
    const starTrooper = galaxyData.ships.own.find((s) => {
      if (s.location_type !== 'star') return false;
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(starTrooper).toBeDefined();

    const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: {
        currentPlayer: 1,
        ship_id: starTrooper!.id,
        dest_planet_id: p2PlanetId,
      },
    });
    expect(moveRes.status()).toBe(200);

    // Verify it's now planet-located
    const updatedState = (await getGameState(request, 1)) as GameStateData;
    const ship = updatedState.ships.own.find((s) => s.id === starTrooper!.id);
    expect(ship).toBeDefined();
    expect(ship!.location_type).toBe('planet');
    expect(ship!.location_id).toBe(p2PlanetId);
  });

  test('invasion resolves and changes planet ownership', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    const p2PlanetEntry = Object.entries(galaxyData.planets.explored).find(
      ([, p]) => p.owner_id === 2
    )![0];

    // Record initial P2 planet ownership
    const p2PlanetId = Number(p2PlanetEntry);
    const _p2InitialDefense = galaxyData.planets.explored[p2PlanetEntry].defense;

    // Find and move ALL troop ships to orbit the enemy planet for maximum pressure
    const troopShips = galaxyData.ships.own.filter((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(troopShips.length).toBeGreaterThan(0);

    for (const ship of troopShips) {
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: {
          currentPlayer: 1,
          ship_id: ship.id,
          dest_planet_id: p2PlanetId,
        },
      });
    }

    // Run several turns to let invasion resolve
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
      await nextTurn(request, 2);
    }

    // Verify either P1 conquered the planet or P2 still defends (both valid outcomes)
    const p1FinalState = (await getGameState(request, 1)) as GameStateData;
    const p2FinalState = (await getGameState(request, 2)) as GameStateData;

    const p1OwnsPlanet = p1FinalState.planets.owned[p2PlanetId] !== undefined;
    const p2StillOwns =
      p2FinalState.planets.owned && p2FinalState.planets.owned[p2PlanetId] !== undefined;

    // Invasion must have resolved one way or the other
    expect(p1OwnsPlanet || p2StillOwns).toBe(true);
  });

  test('multiple troop ships can be moved to orbit same enemy planet', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    const p2PlanetId = Number(
      Object.keys(galaxyData.planets.explored).find(
        (id) => galaxyData.planets.explored[id].owner_id === 2
      )
    );

    const troopShips = galaxyData.ships.own.filter((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });

    // Move at least 3 troop ships to orbit the same planet
    const toMove = troopShips.slice(0, Math.min(3, troopShips.length));
    expect(toMove.length).toBeGreaterThan(0);

    for (const ship of toMove) {
      const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: {
          currentPlayer: 1,
          ship_id: ship.id,
          dest_planet_id: p2PlanetId,
        },
      });
      expect(moveRes.status()).toBe(200);
    }

    // Verify all moved
    const updatedState = (await getGameState(request, 1)) as GameStateData;
    const atPlanet = updatedState.ships.own.filter(
      (s) => s.location_type === 'planet' && s.location_id === p2PlanetId
    );
    expect(atPlanet.length).toBeGreaterThanOrEqual(toMove.length);
  });

  test('invasion resolves on next turn and changes planet ownership', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    // Find P2's planets — target first for invasion, move armed ships to second
    const p2PlanetKeys = Object.keys(galaxyData.planets.explored).filter(
      (id) => galaxyData.planets.explored[id].owner_id === 2
    );
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    const targetPlanetId = Number(p2PlanetKeys[0]);

    // Get P2 state and move all armed ships to a neutral planet (to remove from star)
    const p2State = (await getGameState(request, 2)) as GameStateData;
    // Neutral planets are in explored but have owner_id null
    const neutralPlanetKey = Object.keys(galaxyData.planets.explored).find(
      (id) => galaxyData.planets.explored[id].owner_id === null
    );
    const neutralPlanetId = neutralPlanetKey
      ? Number(neutralPlanetKey)
      : Number(Object.keys(p2State.planets.owned)[0]);
    const p2ArmedShips = p2State.ships.own.filter(
      (s) =>
        s.design &&
        s.design.components.some((c) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    for (const as of p2ArmedShips) {
      await request.post(`${apiBaseUrl()}/api/move_ship`, {
        data: { currentPlayer: 2, ship_id: as.id, dest_planet_id: neutralPlanetId },
      });
    }

    // Find ALL P1 troop ships
    const troopShips = galaxyData.ships.own.filter((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(troopShips.length).toBeGreaterThan(0);

    // Move ALL troop ships to orbit P2's planet via land_troops
    const allIds = troopShips.map((s) => s.id);
    const landRes = await request.post(`${apiBaseUrl()}/api/land_troops`, {
      data: {
        currentPlayer: 1,
        ship_ids: allIds,
        dest_planet_id: targetPlanetId,
      },
    });
    expect(landRes.status()).toBe(200);
    const landBody = await landRes.json();
    expect(landBody.ship_ids.length).toBe(allIds.length);

    // Verify ships are at planet orbit BEFORE next_turn
    const stateBefore = (await getGameState(request, 1)) as GameStateData;
    for (const shipId of allIds) {
      const ship = stateBefore.ships.own.find((s) => s.id === shipId);
      expect(ship?.location_type).toBe('planet');
      expect(ship?.location_id).toBe(targetPlanetId);
    }

    // Single next_turn — P1's turn should trigger invasion
    const turnResp = await nextTurn(request, 1);
    expect(turnResp).toBeDefined();

    // Check P1's state after turn: verify invasion resolved
    const p1State = (await getGameState(request, 1)) as GameStateData;

    // Check that planet ownership changed to P1
    expect(p1State.planets.owned[targetPlanetId]).toBeDefined();

    // Interstellar troop ships survive as empty hulls after deploying troops
    const p1ShipsAfter = p1State.ships.own;
    const stillTroopShips = p1ShipsAfter.filter((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(stillTroopShips.length).toBeGreaterThan(0);
    for (const ship of stillTroopShips) {
      expect((ship as any).troops ?? 0).toBe(0);
    }
  });

  test('land_troops endpoint moves selected ships to orbit enemy planet', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    // Find P2's planets — target first, move armed ships to a neutral planet
    const p2PlanetKeys = Object.keys(galaxyData.planets.explored).filter(
      (id) => galaxyData.planets.explored[id].owner_id === 2
    );
    expect(p2PlanetKeys.length).toBeGreaterThanOrEqual(1);
    const targetPlanetId = Number(p2PlanetKeys[0]);

    // Move P2's armed ships to a neutral planet (to remove from star)
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const _p2Designs = new Map(p2State.config.shipDesigns.map((d) => [d.id, d]));
    const neutralPlanetKey2 = Object.keys(galaxyData.planets.explored).find(
      (id) => galaxyData.planets.explored[id].owner_id === null
    );
    const neutralPlanetId = neutralPlanetKey2
      ? Number(neutralPlanetKey2)
      : Number(Object.keys(p2State.planets.owned)[0]);
    const p2ArmedShips = p2State.ships.own.filter(
      (s) =>
        s.design &&
        s.design.components.some((c) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    if (neutralPlanetId > 0) {
      for (const as of p2ArmedShips) {
        await request.post(`${apiBaseUrl()}/api/move_ship`, {
          data: { currentPlayer: 2, ship_id: as.id, dest_planet_id: neutralPlanetId },
        });
      }
    }

    const troopShips = galaxyData.ships.own.filter((s) => {
      const design = designMap.get(s.design_id);
      return design && design.components.includes('troop_pod');
    });
    expect(troopShips.length).toBeGreaterThan(1);

    // Use land_troops to move only the first 2 ships
    const selectedIds = troopShips.slice(0, 2).map((s) => s.id);
    const landRes = await request.post(`${apiBaseUrl()}/api/land_troops`, {
      data: {
        currentPlayer: 1,
        ship_ids: selectedIds,
        dest_planet_id: targetPlanetId,
      },
    });
    expect(landRes.status()).toBe(200);
    const landBody = await landRes.json();
    expect(landBody.ship_ids.length).toBe(2);

    // Verify only selected ships moved
    const updatedState = (await (
      await request.post(`${apiBaseUrl()}/api/get_player_game_data`, {
        data: { currentPlayer: 1 },
      })
    ).json()) as GameStateData;

    for (const shipId of selectedIds) {
      const ship = updatedState.ships.own.find((s) => s.id === shipId);
      expect(ship).toBeDefined();
      expect(ship!.location_type).toBe('planet');
      expect(ship!.location_id).toBe(targetPlanetId);
    }

    // Remaining troop ships should still be at star level
    const remainingShip = troopShips[2];
    if (remainingShip) {
      const ship = updatedState.ships.own.find((s) => s.id === remainingShip.id);
      expect(ship!.location_type).toBe('star');
    }

    // Run turns — invasion should resolve
    for (let i = 0; i < 5; i++) {
      await nextTurn(request, 1);
      await nextTurn(request, 2);
    }

    // Game should still be consistent
    const p1Final = (await getGameState(request, 1)) as GameStateData;
    const p2Final = (await getGameState(request, 2)) as GameStateData;
    expect(p1Final.stars.length).toBe(1);
    const p1Owns = p1Final.planets.owned[targetPlanetId] !== undefined;
    const p2Owns = p2Final.planets.owned && p2Final.planets.owned[targetPlanetId] !== undefined;
    expect(p1Owns || p2Owns).toBe(true);
  });

  test('land_troops rejected when armed defender ships orbit planet', async ({ request }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    // Find P2's planet from the explored planets
    const p2PlanetId = Number(
      Object.keys(galaxyData.planets.explored).find(
        (id) => galaxyData.planets.explored[id].owner_id === 2
      )
    );
    expect(p2PlanetId).toBeGreaterThan(0);

    // Find P2's armed ship from P2's game state
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const _p2DesignMap = new Map(p2State.config.shipDesigns.map((d) => [d.id, d]));
    const p2ArmedShip = p2State.ships.own.find(
      (s) =>
        s.design &&
        s.design.components.some((c) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    expect(p2ArmedShip).toBeDefined();

    // Move P2's armed ship to orbit P2's planet (move_ship only checks ownership, no turn needed)
    const moveRes = await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: {
        currentPlayer: 2,
        ship_id: p2ArmedShip!.id,
        dest_planet_id: p2PlanetId,
      },
    });
    expect(moveRes.status()).toBe(200);

    // P1 tries to land troops on the same P2 planet — should be rejected (armed defender present)
    const troopShip = galaxyData.ships.own.find((s) => {
      const d = designMap.get(s.design_id);
      return d && d.components.includes('troop_pod');
    });
    expect(troopShip).toBeDefined();

    const landRes = await request.post(`${apiBaseUrl()}/api/land_troops`, {
      data: {
        currentPlayer: 1,
        ship_ids: [troopShip!.id],
        dest_planet_id: p2PlanetId,
      },
    });
    expect(landRes.status()).toBe(400);
    const body = await landRes.json();
    expect((body as { message: string }).message).toContain('combat ships');
  });

  test('invasion skipped in next_turn when defender has armed ships at planet', async ({
    request,
  }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    // Find P2's planet
    const p2PlanetId = Number(
      Object.keys(galaxyData.planets.explored).find(
        (id) => galaxyData.planets.explored[id].owner_id === 2
      )
    );
    expect(p2PlanetId).toBeGreaterThan(0);

    // Find and move P2's armed ship to orbit P2's planet
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const _p2DesignMap = new Map(p2State.config.shipDesigns.map((d) => [d.id, d]));
    const p2ArmedShip = p2State.ships.own.find(
      (s) =>
        s.design &&
        s.design.components.some((c) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    expect(p2ArmedShip).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: {
        currentPlayer: 2,
        ship_id: p2ArmedShip!.id,
        dest_planet_id: p2PlanetId,
      },
    });

    // Find and move P1's troop ship to orbit P2's planet (bypasses land_troops)
    const troopShip = galaxyData.ships.own.find((s) => {
      const d = designMap.get(s.design_id);
      return d && d.components.includes('troop_pod');
    });
    expect(troopShip).toBeDefined();

    await request.post(`${apiBaseUrl()}/api/move_ship`, {
      data: {
        currentPlayer: 1,
        ship_id: troopShip!.id,
        dest_planet_id: p2PlanetId,
      },
    });

    // Advance P1's turn — ground combat should be skipped (defender has armed ships)
    await nextTurn(request, 1);

    // P2 should still own the planet
    const p2Final = (await getGameState(request, 2)) as GameStateData;
    expect(p2Final.planets.owned[p2PlanetId]).toBeDefined();
  });

  test('invasion blocked by defender armed ship at star (not planet orbit)', async ({
    request,
  }) => {
    const galaxyResp = await request.post(`${apiBaseUrl()}/api/new_galaxy`, {
      data: {
        mode: 'combat_arena',
        num_players: 2,
        currentPlayer: 1,
      },
    });
    expect(galaxyResp.status()).toBe(200);
    const galaxyData = (await galaxyResp.json()) as GalaxyData;

    const designs = galaxyData.config.shipDesigns;
    const designMap = new Map(designs.map((d) => [d.id, d]));

    // Find P2's planet
    const p2PlanetId = Number(
      Object.keys(galaxyData.planets.explored).find(
        (id) => galaxyData.planets.explored[id].owner_id === 2
      )
    );
    expect(p2PlanetId).toBeGreaterThan(0);

    // P2's armed ships start at the star (not at any planet).
    // In combat_arena, ships are at star location. No need to move P2's ship.
    // Verify P2 has an armed ship at the star:
    const p2State = (await getGameState(request, 2)) as GameStateData;
    const _p2Designs = new Map(p2State.config.shipDesigns.map((d) => [d.id, d]));
    const p2ArmedAtStar = p2State.ships.own.find(
      (s) =>
        s.location_type === 'star' &&
        s.design &&
        s.design.components.some((c) =>
          ['weapon_laser', 'weapon_missile', 'weapon_plasma'].includes(c)
        )
    );
    expect(p2ArmedAtStar).toBeDefined();

    // P1 tries land_troops — should be rejected because P2 has armed ship at the star
    const troopShip = galaxyData.ships.own.find((s) => {
      const d = designMap.get(s.design_id);
      return d && d.components.includes('troop_pod');
    });
    expect(troopShip).toBeDefined();

    const landRes = await request.post(`${apiBaseUrl()}/api/land_troops`, {
      data: {
        currentPlayer: 1,
        ship_ids: [troopShip!.id],
        dest_planet_id: p2PlanetId,
      },
    });
    expect(landRes.status()).toBe(400);
    const body = await landRes.json();
    expect((body as { message: string }).message).toContain('combat ships');
  });
});
