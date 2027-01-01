import type { PlanetWithStats, Ship } from '@mooo/shared';
import { computeCreditGeneration } from '@mooo/shared';
import {
  computeEmergencyFundingDetails,
  computeShipUpkeepDetails,
  computeTradeGoodsBreakdown,
} from '../economy.js';
import type { GameViewContext } from './gameContext.js';

export interface PlanetIncomeRow {
  planet: PlanetWithStats;
  gdp: number;
  credits: number;
  tradeIncome: number;
}

export interface GdpBreakdown {
  high: number;
  med: number;
  low: number;
  total: number;
}

export interface FinanceView {
  planetIncomes: PlanetIncomeRow[];
  totalPlanetIncome: number;
  totalTradeIncome: number;
  totalTradeGoodsCredits: number;
  totalIncome: number;
  shipUpkeeps: ReturnType<typeof computeShipUpkeepDetails>[];
  totalUpkeep: number;
  netCredits: number;
  balance: number;
  emergencyFunding: number;
  emergencyFundingPpByStar: Map<number, number>;
  tradeGoodsIncome: ReturnType<typeof computeTradeGoodsBreakdown>;
  adjustedNet: number;
  gdpBreakdown: GdpBreakdown;
  creditsIncomePerTurn: number;
  effectiveCreditsIncome: number;
}

function emptyFinanceView(): FinanceView {
  return {
    planetIncomes: [],
    totalPlanetIncome: 0,
    totalTradeIncome: 0,
    totalTradeGoodsCredits: 0,
    totalIncome: 0,
    shipUpkeeps: [],
    totalUpkeep: 0,
    netCredits: 0,
    balance: 0,
    emergencyFunding: 0,
    emergencyFundingPpByStar: new Map(),
    tradeGoodsIncome: [],
    adjustedNet: 0,
    gdpBreakdown: { high: 0, med: 0, low: 0, total: 0 },
    creditsIncomePerTurn: 0,
    effectiveCreditsIncome: 0,
  };
}

function tradeIncomeFor(tradeIncomeByPlanet: Record<string, number>, planetId: number): number {
  return tradeIncomeByPlanet[String(planetId)] ?? 0;
}

export function selectFinanceView(ctx: GameViewContext): FinanceView {
  const player = ctx.player;
  if (!player) return emptyFinanceView();

  const planetSpecials = ctx.config.planetSpecials;
  const ownedPlanets = ctx.effectiveOwnedPlanets;

  const planetIncomes: PlanetIncomeRow[] = ownedPlanets
    .map((planet): PlanetIncomeRow => {
      const credits = computeCreditGeneration(planet, player, planetSpecials, ctx.techBonuses);
      return {
        planet,
        gdp: planet.stats?.current_gdp ?? 0,
        credits,
        tradeIncome: tradeIncomeFor(ctx.tradeIncomeByPlanet, planet.id),
      };
    })
    .sort((a, b) => b.credits - a.credits);

  const totalPlanetIncome = planetIncomes.reduce((sum, row) => sum + row.credits, 0);
  const totalTradeIncome = planetIncomes.reduce((sum, row) => sum + row.tradeIncome, 0);
  const creditsIncomePerTurn = totalPlanetIncome - 0 + totalTradeIncome;

  const ownedPlanetIds = new Set(ownedPlanets.map((planet) => planet.id));
  const ownedStarIds = new Set(ownedPlanets.map((planet) => planet.star_id));
  const opponentStarIds = new Set(
    ctx.allPlanetsForEconomy
      .filter((planet) => planet.owner_id !== null && planet.owner_id !== player.id)
      .map((planet) => planet.star_id)
  );
  const starsById = new Map(ctx.stars.map((star) => [star.id, star]));
  const planetsById = new Map(
    [...ownedPlanets, ...ctx.exploredPlanets].map((planet) => [planet.id, planet])
  );

  const shipUpkeeps = ctx.ownShips
    .map((ship: Ship) =>
      computeShipUpkeepDetails(ship, {
        ownedPlanetIds,
        ownedStarIds,
        opponentStarIds,
        starsById,
        planetsById,
        hullSizes: ctx.config.hullSizes,
        shipComponents: ctx.config.shipComponents,
      })
    )
    .sort((a, b) => b.upkeep - a.upkeep);
  const totalUpkeep = shipUpkeeps.reduce((sum, row) => sum + row.upkeep, 0);

  const balance = player.credits ?? 0;
  const netBeforeTradeGoods = creditsIncomePerTurn - totalUpkeep;
  const emergencyFundingData = computeEmergencyFundingDetails(
    player,
    netBeforeTradeGoods,
    ownedPlanets,
    planetSpecials,
    ctx.techBonuses
  );
  const tradeGoodsIncome = computeTradeGoodsBreakdown(
    player,
    ownedPlanets,
    ctx.ownShips,
    ctx.config.shipBuildQueues,
    planetSpecials,
    ctx.config.hullSizes,
    ctx.config.shipComponents,
    ctx.techBonuses,
    emergencyFundingData.starPpConsumed
  );
  const totalTradeGoodsCredits = tradeGoodsIncome.reduce((sum, row) => sum + row.credits, 0);

  const totalIncome = totalPlanetIncome + totalTradeIncome + totalTradeGoodsCredits;
  const netCredits = totalIncome - totalUpkeep;
  const emergencyFunding = emergencyFundingData.creditsGenerated;
  const adjustedNet = netCredits + emergencyFunding;

  const gdpBreakdown: GdpBreakdown = { high: 0, med: 0, low: 0, total: ownedPlanets.length };
  for (const planet of ownedPlanets) {
    const gdp = planet.stats?.current_gdp ?? 0;
    if (gdp >= 10) gdpBreakdown.high++;
    else if (gdp >= 3) gdpBreakdown.med++;
    else gdpBreakdown.low++;
  }

  const tributeOutgoing = ctx.diplomaticStates
    .filter((state) => state.activeTribute?.payerId === player.id)
    .reduce((sum, state) => sum + (state.activeTribute?.amountPerTurn ?? 0), 0);

  const effectiveCreditsIncome =
    totalPlanetIncome - totalUpkeep + totalTradeIncome + totalTradeGoodsCredits - tributeOutgoing;

  return {
    planetIncomes,
    totalPlanetIncome,
    totalTradeIncome,
    totalTradeGoodsCredits,
    totalIncome,
    shipUpkeeps,
    totalUpkeep,
    netCredits,
    balance,
    emergencyFunding,
    emergencyFundingPpByStar: emergencyFundingData.starPpConsumed,
    tradeGoodsIncome,
    adjustedNet,
    gdpBreakdown,
    creditsIncomePerTurn: totalPlanetIncome - totalUpkeep + totalTradeIncome,
    effectiveCreditsIncome,
  };
}
