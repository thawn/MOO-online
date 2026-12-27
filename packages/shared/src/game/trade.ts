import { TRADE_REVENUE_DECAY, TRADE_REVENUE_MINIMUM } from '../config/generatedConstants.js';
import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Star } from '../types/star.js';
import { computeCreditGeneration } from './credits.js';
import { starDistance } from './shipMovement.js';
import type { PlanetSpecialBonus } from './planetStats.js';
import { getPlayerTradeRevenueFactor } from './sociology.js';

export interface TradePair {
  player1Id: number;
  player2Id: number;
}

export interface TradeIncome {
  /** Total trade revenue for each player. */
  byPlayer: Map<number, number>;
  /** Revenue a player earns from each trade partner. */
  byPartner: Map<number, Map<number, number>>;
  /** Revenue a player earns from each of their planets. */
  byPlanet: Map<number, Map<number, number>>;
}

/**
 * Calculate each player's trade income from their active trade agreements.
 * A planet earns a share of its normal credit generation, based on the fastest
 * FTL speed researched by either partner and the nearest partner planet.
 */
export function computeTradeIncome(
  planets: Planet[],
  players: Player[],
  stars: Star[],
  tradePairs: TradePair[],
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonusesByPlayer: ReadonlyMap<number, Record<string, number>>
): TradeIncome {
  const playersById = new Map(players.map((player) => [player.id, player]));
  const starsById = new Map(stars.map((star) => [star.id, star]));
  const planetsByOwner = new Map<number, Planet[]>();
  for (const planet of planets) {
    if (planet.owner_id == null) continue;
    const owned = planetsByOwner.get(planet.owner_id) ?? [];
    owned.push(planet);
    planetsByOwner.set(planet.owner_id, owned);
  }

  const income: TradeIncome = {
    byPlayer: new Map(),
    byPartner: new Map(),
    byPlanet: new Map(),
  };

  function recordRevenue(playerId: number, partnerId: number, planetId: number, amount: number) {
    income.byPlayer.set(playerId, (income.byPlayer.get(playerId) ?? 0) + amount);
    const partnerIncomes = income.byPartner.get(playerId) ?? new Map<number, number>();
    partnerIncomes.set(partnerId, (partnerIncomes.get(partnerId) ?? 0) + amount);
    income.byPartner.set(playerId, partnerIncomes);
    const planetIncomes = income.byPlanet.get(playerId) ?? new Map<number, number>();
    planetIncomes.set(planetId, (planetIncomes.get(planetId) ?? 0) + amount);
    income.byPlanet.set(playerId, planetIncomes);
  }

  for (const pair of tradePairs) {
    const player1 = playersById.get(pair.player1Id);
    const player2 = playersById.get(pair.player2Id);
    if (!player1 || !player2) continue;

    const player1Planets = planetsByOwner.get(player1.id) ?? [];
    const player2Planets = planetsByOwner.get(player2.id) ?? [];
    const fastestFtlSpeed = Math.max(player1.ftl_speed, player2.ftl_speed);
    const tradeFactor = Math.max(
      getPlayerTradeRevenueFactor(player1),
      getPlayerTradeRevenueFactor(player2)
    );

    for (const [owner, partner, ownerPlanets, partnerPlanets] of [
      [player1, player2, player1Planets, player2Planets],
      [player2, player1, player2Planets, player1Planets],
    ] as const) {
      if (partnerPlanets.length === 0) continue;
      const ownerTechBonuses = techBonusesByPlayer.get(owner.id);

      for (const planet of ownerPlanets) {
        const planetStar = starsById.get(planet.star_id);
        if (!planetStar) continue;

        let nearestDistance = Infinity;
        for (const partnerPlanet of partnerPlanets) {
          const partnerStar = starsById.get(partnerPlanet.star_id);
          if (partnerStar) {
            const distance =
              planet.star_id === partnerPlanet.star_id ? 0 : starDistance(planetStar, partnerStar);
            nearestDistance = Math.min(nearestDistance, distance);
          }
        }
        if (!Number.isFinite(nearestDistance)) continue;

        const travelTurns =
          nearestDistance === 0
            ? 0
            : fastestFtlSpeed > 0
              ? Math.ceil(nearestDistance / fastestFtlSpeed)
              : Infinity;
        const revenueFactor = Math.max(
          TRADE_REVENUE_MINIMUM,
          owner.trade_revenue_base * Math.pow(TRADE_REVENUE_DECAY, travelTurns) * tradeFactor
        );
        const planetIncome = computeCreditGeneration(
          planet,
          owner,
          planetSpecials,
          ownerTechBonuses
        );
        recordRevenue(owner.id, partner.id, planet.id, planetIncome * revenueFactor);
      }
    }
  }

  return income;
}
