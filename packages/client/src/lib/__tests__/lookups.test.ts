import { describe, it, expect, vi } from 'vitest';
import {
  byId,
  buildPlayerNameMap,
  computePlayerColors,
  computeColonyShipAtStar,
  computeColonyPodShipsAtStar,
  computeTroopPodShipsAtStar,
  computeEnemyCombatPlanetIds,
  computeLoadTroopsDonorIds,
} from '../lookups.js';
import type {
  Ship,
  PlanetWithStats,
  Player,
  PlayerPublic,
  ShipComponent,
  DiplomaticState,
} from '@mooo/shared';

// ── Shared type fixtures ─────────────────────────────────────────────────────

function makeStats(): PlanetWithStats['stats'] {
  return {
    useable_industry: 50,
    max_industry: 100,
    current_gdp: 500,
    clean_eco_cost: 10,
    bonus: { gdp: 0, research: 0, pop_growth: 0 },
  };
}

function makePlanet(
  id: number,
  starId: number,
  ownerId: number | null = 1,
  extra: Partial<PlanetWithStats> = {}
): PlanetWithStats {
  return {
    id,
    star_id: starId,
    name: `Planet ${id}`,
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: ownerId,
    industry: 50,
    population: 5,
    defense: 0,
    troops: 0,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100,
    ecoResources: 0,
    researchResources: 0,
    terraform_progress: 0,
    terraform_count: 0,
    stats: makeStats(),
    ...extra,
  };
}

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 1,
    name: 'P1',
    color: '#fff',
    species: 'Human',
    homeworld_name: 'Earth',
    optimal_env: 'terran',
    gdp: 1,
    research: 1,
    research_per_capita: 1,
    research_chance: 0.1,
    industry_per_capita: 10,
    pop_growth: 0.07,
    waste: 1,
    additional_pop_cost: 200,
    industry_cost: 10,
    waste_cost: 0.5,
    defense_cost: 1000,
    troop_factor: 0.5,
    troop_attack: 1.0,
    troop_regeneration: 0.1,
    detection_range: 0.05,
    ship_detection_range: 0.01,
    ftl_speed: 0.01,
    max_ship_range: 0.1,
    empire_focus: 'balanced',
    can_redirect_ships: 0,
    can_intercept: 0,
    warp_field_disruptor: 0,
    deep_warp_bubble: 0,
    colony_multiplier: 1,
    terraform_level: 0,
    research_points: 0,
    turn: 0,
    status: 'active' as const,
    surrender_chance: 0.2,
    xeno_friendliness: 1.0,
    credits_per_gdp: 0.2,
    credits: 0,
    aggression_factor: 1.0,
    war_threshold_pp: 1000,
    ai_difficulty: 'medium',
    colonizable_env: ['terran'],
    ...overrides,
  };
}

function makeShip(
  id: number,
  locationType: Ship['location_type'],
  locationId: number,
  extra: Partial<Ship> = {}
): Ship {
  return {
    id,
    owner_id: 1,
    name: `Ship ${id}`,
    location_type: locationType,
    location_id: locationId,
    dest_star_id: null,
    origin_x: 0,
    origin_y: 0,
    transit_progress: 0,
    dispatched_this_turn: 0,
    hp: 100,
    max_hp: 100,
    fleet_id: null,
    is_retreating: false,
    is_blockading: false,
    design_id: extra.design_id ?? 0,
    ...extra,
  };
}

function makeComponent(name: string, effects: any = {}): ShipComponent {
  return {
    id: 1,
    name,
    effects,
    production_cost: 10,
    slot_cost: 1,
    min_hull_size: null,
    tech_id: null,
  };
}

// Mock shared functions used by lookups.ts
vi.mock('@mooo/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    designHasColonyBase: (d: any) => d && d.components?.includes('colony_base'),
    designColonyPodPop: (d: any, components: any[]) => {
      if (!d || !components) return 0;
      for (const compName of d.components) {
        const comp = components.find((c: any) => c.name === compName);
        if (comp?.effects?.transport_pop) return comp.effects.transport_pop;
      }
      return 0;
    },
    designHasTroopPods: (d: any) => d && d.components?.some((c: string) => c === 'troop_pod'),
    designHasFTL: (d: any) => d && d.components?.includes('ftl_drive'),
    computeShipAttack: (compNames: string[], components: ShipComponent[]) => {
      let total = 0;
      for (const compName of compNames) {
        const comp = components.find((c) => c.name === compName);
        total += comp?.effects?.attack ?? 0;
      }
      return total;
    },
  };
});

// ── byId ─────────────────────────────────────────────────────────────────────

describe('byId', () => {
  it('builds a lookup map from an array', () => {
    const items = [
      { id: 1, name: 'A' } as { id: number; name: string },
      { id: 2, name: 'B' } as { id: number; name: string },
      { id: 3, name: 'C' } as { id: number; name: string },
    ];
    const map = byId(items);
    expect(map.size).toBe(3);
    expect(map.get(1)!).toBe(items[0]);
    expect(map.get(2)!).toBe(items[1]);
    expect(map.get(3)!).toBe(items[2]);
    expect(map.get(99)).toBeUndefined();
  });

  it('is empty for an empty array', () => {
    expect(byId([]).size).toBe(0);
  });
});

// ── buildPlayerNameMap ───────────────────────────────────────────────────────

describe('buildPlayerNameMap', () => {
  it('includes current player and opponents', () => {
    const currentPlayer = makePlayer({ id: 1, name: 'P1' });
    const opponents: PlayerPublic[] = [
      { id: 2, name: 'P2', color: '#f00', species: 'Alien' },
      { id: 3, name: 'P3', color: '#0f0', species: 'Bot' },
    ];
    const map = buildPlayerNameMap(currentPlayer, opponents);
    expect(map).toEqual({ 1: 'P1', 2: 'P2', 3: 'P3' });
  });

  it('returns only current player when no opponents', () => {
    const currentPlayer = makePlayer({ id: 1, name: 'Solo' });
    expect(buildPlayerNameMap(currentPlayer, [])).toEqual({ 1: 'Solo' });
  });
});

// ── computePlayerColors ──────────────────────────────────────────────────────

describe('computePlayerColors', () => {
  it('includes current player and opponents', () => {
    const currentPlayer = makePlayer({ id: 1, color: '#aa0000' });
    const opponents: PlayerPublic[] = [{ id: 2, name: 'P2', color: '#00aa00', species: 'Alien' }];
    const colors = computePlayerColors(currentPlayer, opponents);
    expect(colors).toEqual({ 1: '#aa0000', 2: '#00aa00' });
  });

  it('returns empty map when no current player and no opponents', () => {
    expect(computePlayerColors(null, [])).toEqual({});
  });

  it('returns only opponents when no current player', () => {
    const opponents: PlayerPublic[] = [{ id: 5, name: 'P5', color: '#ff00ff', species: 'Zorg' }];
    expect(computePlayerColors(null, opponents)).toEqual({ 5: '#ff00ff' });
  });
});

// ── computeColonyShipAtStar ──────────────────────────────────────────────────

describe('computeColonyShipAtStar', () => {
  it('returns null when no star selected', () => {
    expect(computeColonyShipAtStar(null, [], [], [])).toBe(null);
  });

  it('returns null when no ships match', () => {
    const planets = [makePlanet(1, 10)];
    const ship = makeShip(1, 'star', 20);
    expect(computeColonyShipAtStar(10, planets, planets, [ship])).toBe(null);
  });

  it('returns a ship with colony base at the selected star', () => {
    const planets = [makePlanet(1, 10)];
    const design = { components: ['ftl_drive', 'colony_base'] };
    const ship = makeShip(1, 'star', 10, { design: design as any });
    expect(computeColonyShipAtStar(10, planets, planets, [ship])).toBe(ship);
  });

  it('prefers non-FTL colony ships', () => {
    const planets = [makePlanet(1, 10)];
    const nonFtlDesign = { components: ['colony_base'] };
    const ftlDesign = { components: ['ftl_drive', 'colony_base'] };
    const nonFtlShip = makeShip(1, 'star', 10, { design: nonFtlDesign as any });
    const ftlShip = makeShip(2, 'star', 10, { design: ftlDesign as any });
    const result = computeColonyShipAtStar(10, planets, planets, [ftlShip, nonFtlShip]);
    expect(result).toBe(nonFtlShip);
  });
});

// ── computeColonyPodShipsAtStar ──────────────────────────────────────────────

describe('computeColonyPodShipsAtStar', () => {
  it('returns empty array when no star selected', () => {
    expect(computeColonyPodShipsAtStar(null, [], [], [], [], [])).toEqual([]);
  });

  it('returns colony pod ships at the selected star', () => {
    const planets = [makePlanet(1, 10)];
    const components = [makeComponent('colony_pod', { transport_pop: 5 })];
    const design = { components: ['colony_pod'] };
    const ship = makeShip(1, 'star', 10, { design: design as any });
    const result = computeColonyPodShipsAtStar(10, planets, planets, [ship], [], components);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(1);
  });

  it('filters out ships without colony pods', () => {
    const planets = [makePlanet(1, 10)];
    const components = [makeComponent('weapon_laser', { attack: 10 })];
    const design = { components: ['weapon_laser'] };
    const ship = makeShip(1, 'star', 10, { design: design as any });
    expect(computeColonyPodShipsAtStar(10, planets, planets, [ship], [], components)).toEqual([]);
  });

  it('excludes ships at different star', () => {
    const planets = [makePlanet(1, 10)];
    const components = [makeComponent('colony_pod', { transport_pop: 5 })];
    const design = { components: ['colony_pod'] };
    const ship = makeShip(1, 'star', 20, { design: design as any });
    expect(computeColonyPodShipsAtStar(10, planets, planets, [ship], [], components)).toEqual([]);
  });

  it('resolves design from shipDesigns array when design is not on ship', () => {
    const planets: PlanetWithStats[] = [];
    const components = [makeComponent('colony_pod', { transport_pop: 5 })];
    const design = { id: 100, components: ['colony_pod'] };
    const ship = makeShip(1, 'star', 10, { design_id: 100, design: undefined });
    const result = computeColonyPodShipsAtStar(
      10,
      planets,
      planets,
      [ship],
      [design as any],
      components
    );
    expect(result).toHaveLength(1);
  });

  it('sorts non-FTL before FTL', () => {
    const planets = [makePlanet(1, 10)];
    const components = [makeComponent('colony_pod', { transport_pop: 5 })];
    const nonFtlDesign = { components: ['colony_pod'] };
    const ftlDesign = { components: ['ftl_drive', 'colony_pod'] };
    const nonFtlShip = makeShip(1, 'star', 10, { design: nonFtlDesign as any });
    const ftlShip = makeShip(2, 'star', 10, { design: ftlDesign as any });
    const result = computeColonyPodShipsAtStar(
      10,
      planets,
      planets,
      [ftlShip, nonFtlShip],
      [],
      components
    );
    expect(result[0]).toBe(nonFtlShip);
  });
});

// ── computeTroopPodShipsAtStar ───────────────────────────────────────────────

describe('computeTroopPodShipsAtStar', () => {
  it('returns empty array when no star selected', () => {
    expect(computeTroopPodShipsAtStar(null, [], [], [], [])).toEqual([]);
  });

  it('returns troop pod ships at the selected star', () => {
    const planets = [makePlanet(1, 10)];
    const design = { components: ['troop_pod'] };
    const ship = makeShip(1, 'star', 10, { design: design as any });
    const result = computeTroopPodShipsAtStar(10, planets, planets, [ship], []);
    expect(result).toHaveLength(1);
  });

  it('filters out ships without troop pods', () => {
    const planets = [makePlanet(1, 10)];
    const design = { components: ['weapon_laser'] };
    const ship = makeShip(1, 'star', 10, { design: design as any });
    expect(computeTroopPodShipsAtStar(10, planets, planets, [ship], [])).toEqual([]);
  });

  it('uses ship.star_id cache when available', () => {
    const planets = [makePlanet(1, 10)];
    const design = { components: ['troop_pod'] };
    const ship = makeShip(1, 'planet', 1, { star_id: 10, design: design as any });
    const result = computeTroopPodShipsAtStar(10, planets, planets, [ship], []);
    expect(result).toHaveLength(1);
  });

  it('resolves design from shipDesigns array when design is not on ship', () => {
    const planets: PlanetWithStats[] = [];
    const design = { id: 100, components: ['troop_pod'] };
    const ship = makeShip(1, 'star', 10, { design_id: 100, design: undefined });
    const result = computeTroopPodShipsAtStar(10, planets, planets, [ship], [design as any]);
    expect(result).toHaveLength(1);
  });
});

// ── computeLoadTroopsDonorIds ────────────────────────────────────────────────────

describe('computeLoadTroopsDonorIds', () => {
  const components = [makeComponent('troop_pod', { troops: 1 })];

  function makeDesign(id: number, componentsList: string[]) {
    return { id, components: componentsList } as any;
  }

  it('returns loaded non-FTL troop transports at the same star', () => {
    const designs = new Map<number, any>([
      [1, makeDesign(1, ['ftl_drive', 'troop_pod'])],
      [2, makeDesign(2, ['troop_pod'])],
      [3, makeDesign(3, ['ftl_drive', 'troop_pod'])],
      [4, makeDesign(4, ['troop_pod'])],
    ]);
    const target = makeShip(1, 'star', 10, { design_id: 1, troops: 0 });
    const donor = makeShip(2, 'star', 10, { design_id: 2, troops: 1 });
    const ftlDonor = makeShip(3, 'star', 10, { design_id: 3, troops: 1 });
    const emptyDonor = makeShip(4, 'star', 10, { design_id: 4, troops: 0 });
    const result = computeLoadTroopsDonorIds(
      target,
      [target, donor, ftlDonor, emptyDonor],
      designs,
      components
    );
    expect(result).toEqual([donor.id]);
  });

  it('returns empty for a full interstellar troop ship', () => {
    const designs = new Map<number, any>([
      [1, makeDesign(1, ['ftl_drive', 'troop_pod'])],
      [2, makeDesign(2, ['troop_pod'])],
    ]);
    const target = makeShip(1, 'star', 10, { design_id: 1, troops: 1 });
    const donor = makeShip(2, 'star', 10, { design_id: 2, troops: 1 });
    expect(computeLoadTroopsDonorIds(target, [target, donor], designs, components)).toEqual([]);
  });

  it('returns empty when target is not an interstellar troop ship', () => {
    const designs = new Map<number, any>([
      [1, makeDesign(1, ['troop_pod'])],
      [2, makeDesign(2, ['troop_pod'])],
    ]);
    const target = makeShip(1, 'star', 10, { design_id: 1, troops: 0 });
    const donor = makeShip(2, 'star', 10, { design_id: 2, troops: 1 });
    expect(computeLoadTroopsDonorIds(target, [target, donor], designs, components)).toEqual([]);
  });

  it('ignores donor ships owned by another player', () => {
    const designs = new Map<number, any>([
      [1, makeDesign(1, ['ftl_drive', 'troop_pod'])],
      [2, makeDesign(2, ['troop_pod'])],
    ]);
    const target = makeShip(1, 'star', 10, { design_id: 1, troops: 0 });
    const donor = makeShip(2, 'star', 10, { design_id: 2, owner_id: 2, troops: 1 });
    expect(computeLoadTroopsDonorIds(target, [target, donor], designs, components)).toEqual([]);
  });
});

// ── computeEnemyCombatPlanetIds ──────────────────────────────────────────────

function makeDiplomaticState(overrides: Partial<DiplomaticState> = {}): DiplomaticState {
  return {
    opponentId: 2,
    state: 'peace',
    standing: 0,
    treaty: undefined,
    tradeActive: false,
    ...overrides,
  } as DiplomaticState;
}

describe('computeEnemyCombatPlanetIds', () => {
  it('returns empty set when no detected ships', () => {
    const planets = [makePlanet(1, 10)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    expect(computeEnemyCombatPlanetIds(planets, [], [], [component])).toEqual(new Set());
  });

  it('returns owned planets with enemy ships at their star', () => {
    const planets = [makePlanet(1, 10), makePlanet(2, 10)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const enemyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const result = computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component]);
    expect(result).toEqual(new Set([1, 2]));
  });

  it('excludes transit ships from threat calculation', () => {
    const planets = [makePlanet(1, 10)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const enemyShip: Ship = makeShip(1, 'transit', 0, { owner_id: 2, design: design as any });
    const result = computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component]);
    expect(result).toEqual(new Set());
  });

  it('excludes ships with zero attack', () => {
    const planets = [makePlanet(1, 10)];
    const component = makeComponent('shields', { hp_bonus: 10 });
    const design = { components: ['shields'] };
    const enemyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const result = computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component]);
    expect(result).toEqual(new Set());
  });

  it('includes only enemy ships (different owner)', () => {
    const planets = [makePlanet(1, 10)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const friendlyShip: Ship = makeShip(1, 'star', 10, { owner_id: 1, design: design as any });
    const enemyShip: Ship = makeShip(2, 'star', 10, { owner_id: 2, design: design as any });
    const result = computeEnemyCombatPlanetIds(planets, [], [friendlyShip, enemyShip], [component]);
    expect(result).toEqual(new Set([1]));
  });

  it('includes planet under enemy starship', () => {
    const planets = [makePlanet(1, 10, 1)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const enemyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const result = computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component]);
    expect(result).toEqual(new Set([1]));
  });

  it('unblocks planets whose blocker owner is explicitly targeted by own ships', () => {
    const planets = [makePlanet(1, 10, 2)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const enemyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const ownShip: Ship = makeShip(2, 'star', 10, {
      owner_id: 1,
      design: design as any,
      attack_targets: '2',
    });
    expect(
      computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component], [ownShip], 1)
    ).toEqual(new Set());
  });

  it('keeps blocking when own explicit order excludes the blocker owner', () => {
    const planets = [makePlanet(1, 10, 2)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const enemyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const ownShip: Ship = makeShip(2, 'star', 10, {
      owner_id: 1,
      design: design as any,
      attack_targets: '',
    });
    expect(
      computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component], [ownShip], 1)
    ).toEqual(new Set([1]));
  });

  it('ignores attack orders from a different star system', () => {
    const planets = [makePlanet(1, 10, 2)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const enemyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const ownShip: Ship = makeShip(2, 'star', 99, {
      owner_id: 1,
      design: design as any,
      attack_targets: '2',
    });
    expect(
      computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component], [ownShip], 1)
    ).toEqual(new Set([1]));
  });

  it('ignores armed ships owned by an ally or other combat-suppressed treaty partner', () => {
    const planets = [makePlanet(1, 10, 3)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const allyShip: Ship = makeShip(1, 'star', 10, { owner_id: 2, design: design as any });
    const allied = [makeDiplomaticState({ opponentId: 2, treaty: 'alliance' })];

    expect(
      computeEnemyCombatPlanetIds(planets, [], [allyShip], [component], [], 1, allied)
    ).toEqual(new Set());

    expect(
      computeEnemyCombatPlanetIds(planets, [], [allyShip], [component], [], 1, [
        makeDiplomaticState({ opponentId: 2, treaty: 'non_aggression' }),
      ])
    ).toEqual(new Set());
  });

  it('still blocks for opponent armed ships and ignores own ships', () => {
    const planets = [makePlanet(1, 10, 3)];
    const component = makeComponent('weapon_laser', { attack: 10 });
    const design = { components: ['weapon_laser'] };
    const ownShip: Ship = makeShip(1, 'star', 10, { owner_id: 1, design: design as any });
    const enemyShip: Ship = makeShip(2, 'star', 10, { owner_id: 2, design: design as any });

    expect(
      computeEnemyCombatPlanetIds(planets, [], [ownShip], [component], [], 1, [
        makeDiplomaticState({ opponentId: 1, treaty: undefined }),
      ])
    ).toEqual(new Set());

    expect(
      computeEnemyCombatPlanetIds(planets, [], [enemyShip], [component], [], 1, [
        makeDiplomaticState({ opponentId: 2, treaty: 'war' }),
      ])
    ).toEqual(new Set([1]));
  });
});
