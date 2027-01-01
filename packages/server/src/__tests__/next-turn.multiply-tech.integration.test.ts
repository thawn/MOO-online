import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTestPool } from './testDb.js';
import { buildApp, PlanetsRepo, PlayersRepo, seedMinimalGame } from './integrationFixtures.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { grantTechToPlayer } from '../services/techEffects.js';

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

describe('next_turn multiply tech effects', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let planetId: number;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
    const [planet1] = await PlanetsRepo.getByOwner(1);
    planetId = planet1.id;
  });

  afterEach(async () => {
    await app.close();
  });

  async function grantTech(name: string) {
    const techs = await TechRepo.getAll();
    const tech = techs.find((t) => t.name === name);
    if (!tech) throw new Error(`Missing seeded tech ${name}`);
    await grantTechToPlayer(1, tech);
  }

  async function setPlanetSliders(columns: {
    shipResources?: number;
    defenseResources?: number;
    industryResources?: number;
    ecoResources?: number;
    researchResources?: number;
    focus?: string;
    pollution?: number;
    defense?: number;
  }) {
    const defaults = {
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 0,
      pollution: 0,
      defense: 0,
    };
    const values = { ...defaults, ...columns };
    await getTestPool().execute(
      `UPDATE planets SET shipResources = ?, defenseResources = ?, industryResources = ?,
        ecoResources = ?, researchResources = ?, focus = ?, pollution = ?, defense = ?
       WHERE id = ?`,
      [
        values.shipResources,
        values.defenseResources,
        values.industryResources,
        values.ecoResources,
        values.researchResources,
        columns.focus ?? 'industryResources',
        values.pollution,
        values.defense,
        planetId,
      ]
    );
  }

  async function runTurn() {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
  }

  it('applies research multiplier (Computing) exactly once', async () => {
    await grantTech('Computing'); // research × 1.2
    await setPlanetSliders({ researchResources: 100, focus: 'researchResources' });
    await getTestPool().execute('UPDATE players SET research_points = 0 WHERE id = 1');

    await runTurn();

    // pop 2 → 2.14; research = 1 * 2.14 * 1 * 1 * 1.2 = 2.568 (not ×1.44)
    const player = (await PlayersRepo.getById(1))!;
    expect(player.research_points).toBeCloseTo(2.568);
    expect(player.research_points).not.toBeCloseTo(2.14 * 1.44);
  });

  it('applies defense cost tech (Orbital Defense) once in defense accumulation', async () => {
    await grantTech('Orbital Defense'); // defense_cost × 0.8
    await setPlanetSliders({ defenseResources: 100 });

    await runTurn();

    const planet = (await PlanetsRepo.getById(planetId))!;
    // gdp = 40, species defense_cost = 500, defense = 40 / (500 * 0.8) = 0.1
    expect(planet.defense).toBeCloseTo(0.1);
    expect(planet.defense).not.toBeCloseTo(40 / (500 * 0.64));
  });

  it('applies Waste Reduction once in pollution generation', async () => {
    await grantTech('Waste Reduction'); // waste × 0.75
    await setPlanetSliders({ industryResources: 100, focus: 'industryResources' });

    await runTurn();

    const planet = (await PlanetsRepo.getById(planetId))!;
    // clean_eco_cost = 20 * 0.75 * 0.5 = 7.5; pollution = 7.5 * 0.75 = 5.625
    expect(planet.pollution).toBeCloseTo(5.625);
    expect(planet.pollution).not.toBeCloseTo(7.5 * 0.75 * 0.75);
  });

  it('applies Pop Cost Reduction once in additional population growth', async () => {
    await grantTech('Pop Cost Reduction'); // additional_pop_cost × 0.75
    await setPlanetSliders({ ecoResources: 100, focus: 'ecoResources' });

    await runTurn();

    const planet = (await PlanetsRepo.getById(planetId))!;
    // gdp 40, clean 10, surplus 30; pop 2 + 30/150 = 2.2; growth ×1.07 = 2.354
    expect(planet.population).toBeCloseTo(2.354);
    expect(planet.population).not.toBeCloseTo((2 + 30 / (200 * 0.75 * 0.75)) * 1.07);
  });

  it('applies Waste Cleanup once in pollution cleanup', async () => {
    await grantTech('Waste Cleanup'); // waste_cost × 0.7
    await setPlanetSliders({ ecoResources: 100, pollution: 300, focus: 'ecoResources' });

    await runTurn();

    const planet = (await PlanetsRepo.getById(planetId))!;
    // gdp 40, clean_eco_cost = 20*1*0.35 = 7, surplus = 33;
    // cleanup cost per unit = 0.35 → removed 33/0.35 = 94.2857
    expect(planet.pollution).toBeCloseTo(300 - 33 / 0.35);
    expect(planet.pollution).not.toBeCloseTo(300 - 33 / 0.5);
    expect(planet.pollution).not.toBeCloseTo(300 - 33 / (0.5 * 0.7 * 0.7));
  });
});
