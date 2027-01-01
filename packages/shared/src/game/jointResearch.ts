import {
  JOINT_RESEARCH_BASE_BONUS,
  JOINT_RESEARCH_DECAY,
  JOINT_RESEARCH_MINIMUM_BONUS,
} from '../config/generatedConstants.js';
import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Star } from '../types/star.js';
import { computeAgreementFactor } from './agreements.js';
import { calculateResearchOutput, type PlanetSpecialBonus } from './planetStats.js';
import { getPlayerJointResearchFactor } from './sociology.js';

export interface JointResearchPair {
  player1Id: number;
  player2Id: number;
}

export interface JointResearchBonus {
  /** Total bonus research per player. */
  byPlayer: Map<number, number>;
  /** Bonus research a player receives from each partner. */
  byPartner: Map<number, Map<number, number>>;
  /** Bonus research a player receives from each owned planet. */
  byPlanet: Map<number, Map<number, number>>;
  /** Agreement multiplier applied to each owned planet's research output. */
  factorByPlanet: Map<number, Map<number, number>>;
}

/**
 * Calculate each player's bonus research from active joint research agreements.
 * Bonus research is a share of each planet's fully effective research output,
 * based on the fastest FTL speed researched by either partner and the nearest
 * partner planet. The global `research` tech multiplier is already included via
 * `calculateResearchOutput` and must not be applied again by callers.
 */
export function computeJointResearchBonuses(
  planets: Planet[],
  players: Player[],
  stars: Star[],
  pairs: JointResearchPair[],
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonusesByPlayer: ReadonlyMap<number, Record<string, number>>
): JointResearchBonus {
  const playersById = new Map(players.map((player) => [player.id, player]));
  const starsById = new Map(stars.map((star) => [star.id, star]));
  const planetsByOwner = new Map<number, Planet[]>();
  for (const planet of planets) {
    if (planet.owner_id == null) continue;
    const owned = planetsByOwner.get(planet.owner_id) ?? [];
    owned.push(planet);
    planetsByOwner.set(planet.owner_id, owned);
  }

  const result: JointResearchBonus = {
    byPlayer: new Map(),
    byPartner: new Map(),
    byPlanet: new Map(),
    factorByPlanet: new Map(),
  };

  function record(
    playerId: number,
    partnerId: number,
    planetId: number,
    amount: number,
    factor: number
  ) {
    result.byPlayer.set(playerId, (result.byPlayer.get(playerId) ?? 0) + amount);
    const partners = result.byPartner.get(playerId) ?? new Map<number, number>();
    partners.set(partnerId, (partners.get(partnerId) ?? 0) + amount);
    result.byPartner.set(playerId, partners);
    const planetBonuses = result.byPlanet.get(playerId) ?? new Map<number, number>();
    planetBonuses.set(planetId, (planetBonuses.get(planetId) ?? 0) + amount);
    result.byPlanet.set(playerId, planetBonuses);
    const factors = result.factorByPlanet.get(playerId) ?? new Map<number, number>();
    factors.set(planetId, (factors.get(planetId) ?? 0) + factor);
    result.factorByPlanet.set(playerId, factors);
  }

  for (const pair of pairs) {
    const player1 = playersById.get(pair.player1Id);
    const player2 = playersById.get(pair.player2Id);
    if (!player1 || !player2) continue;
    const player1Planets = planetsByOwner.get(player1.id) ?? [];
    const player2Planets = planetsByOwner.get(player2.id) ?? [];
    const fastestFtlSpeed = Math.max(player1.ftl_speed, player2.ftl_speed);
    const jointFactor = Math.max(
      getPlayerJointResearchFactor(player1),
      getPlayerJointResearchFactor(player2)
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
        const factor = computeAgreementFactor(
          planet.star_id,
          planetStar,
          partnerPlanets,
          starsById,
          fastestFtlSpeed,
          JOINT_RESEARCH_BASE_BONUS,
          JOINT_RESEARCH_DECAY,
          JOINT_RESEARCH_MINIMUM_BONUS,
          jointFactor
        );
        if (factor === null) continue;
        const output = calculateResearchOutput(planet, owner, planetSpecials, ownerTechBonuses);
        record(owner.id, partner.id, planet.id, output * factor, factor);
      }
    }
  }

  return result;
}
