import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Ship, ShipComponent } from '../types/ship.js';
import type { ComponentEffects } from '../types/ship.js';

/**
 * Compute defending troops for a planet based on population and player's troop factor.
 * Returns 0 if the planet is unowned.
 */
export function computePlanetTroops(planet: Planet, player: Player): number {
  if (planet.owner_id === null) return 0;
  return planet.population * player.troop_factor;
}

/**
 * Compute total troops carried by a fleet of ships.
 * Sum of troop_pod component counts across all ships in the fleet.
 */
export function computeFleetTroops(ships: Ship[], componentConfigs: ShipComponent[]): number {
  const compMap = new Map(componentConfigs.map((c) => [c.name, c]));
  const troopComp = compMap.get('troop_pod');
  const troopValue = (troopComp?.effects as ComponentEffects | undefined)?.troops ?? 1;

  return ships.reduce((sum, ship) => {
    const comps = ship.design?.components ?? [];
    const podCount = comps.filter((c) => c === 'troop_pod').length;
    return sum + podCount * troopValue;
  }, 0);
}

export interface GroundCombatRound {
  round: number;
  attackerDamageDealt: number;
  defenderDamageDealt: number;
}

export interface GroundCombatResult {
  attackerWon: boolean;
  attackerSurvivors: number;
  defenderSurvivors: number;
  rounds: GroundCombatRound[];
}

/**
 * Resolve ground combat between attacking troops and defending troops.
 *
 * Combat model:
 * - Defender gets a 1.25x home-field advantage on combat power
 * - Planet defense installations boost defending troops: each unit of defense
 *   triples the attack and HP of one unit of defending troops (up to min(troops, defense))
 *   Boosted troops deal 3x damage and take 1/3 the damage
 *   Defense installations are NOT consumed/degraded in ground combat
 * - Each round, each side rolls: troops * attack_power * random(0.5, 1.5)
 * - Damage reduces opposing troops until one side is eliminated
 * - Max 15 rounds to prevent infinite loops
 */
export function resolveGroundCombat(
  attackerTroops: number,
  attackerTroopAttack: number,
  defenderTroops: number,
  defenderTroopAttack: number,
  planetDefense: number,
  rng: () => number = Math.random
): GroundCombatResult {
  const rounds: GroundCombatRound[] = [];
  const defenderAdvantage = 1.25;

  let atk = attackerTroops;
  let def = defenderTroops;

  if (atk <= 0) {
    return { attackerWon: false, attackerSurvivors: 0, defenderSurvivors: def, rounds };
  }
  if (def <= 0) {
    return { attackerWon: true, attackerSurvivors: atk, defenderSurvivors: 0, rounds };
  }

  for (let round = 1; round <= 15; round++) {
    if (atk <= 0 || def <= 0) break;

    // Attacker combat power
    const atkPower = atk * attackerTroopAttack * (0.5 + rng());

    // Defense boost: each unit of defense triples 1 unit of defender troops'
    // attack and HP (survivability). Split troops into boosted and unboosted pools.
    const boostedTroops = Math.min(def, planetDefense);
    const unboostedTroops = def - boostedTroops;
    const defenseMultiplier = 3;
    const boostedPower =
      boostedTroops * defenderTroopAttack * defenseMultiplier * (0.5 + rng()) * defenderAdvantage;
    const unboostedPower =
      unboostedTroops * defenderTroopAttack * (0.5 + rng()) * defenderAdvantage;
    const totalDefPower = boostedPower + unboostedPower;

    // Compute raw defender loss based on attacker power
    const defLossRaw = Math.min(def, atkPower / Math.max(totalDefPower, 1));

    // Split loss between boosted and unboosted: boosted troops are 3x more
    // resilient (take 1/3 damage), unboosted take full damage
    let defLossBoosted = 0;
    let defLossUnboosted = 0;
    if (boostedTroops > 0) {
      // Effective HP: boosted troops count 3x, unboosted count 1x
      const boostedEffectiveHP = boostedTroops * defenseMultiplier;
      const unboostedEffectiveHP = unboostedTroops;
      const _totalEffectiveHP = boostedEffectiveHP + unboostedEffectiveHP;
      const lossFraction = Math.min(1, defLossRaw / def);

      // Apply loss proportionally to effective HP, then scale back
      defLossBoosted = Math.min(
        boostedTroops,
        (lossFraction * boostedEffectiveHP) / defenseMultiplier
      );
      defLossUnboosted = Math.min(unboostedTroops, lossFraction * unboostedEffectiveHP);
    } else {
      defLossUnboosted = defLossRaw;
    }

    const defLoss = defLossBoosted + defLossUnboosted;
    const atkLoss = Math.min(atk, totalDefPower / Math.max(atkPower, 1));

    atk = Math.max(0, atk - atkLoss);
    def = Math.max(0, def - defLoss);

    rounds.push({
      round,
      attackerDamageDealt: Math.floor(defLoss * 100),
      defenderDamageDealt: Math.floor(atkLoss * 100),
    });
  }

  return {
    attackerWon: def <= 0,
    attackerSurvivors: Math.round(atk * 100) / 100,
    defenderSurvivors: Math.round(def * 100) / 100,
    rounds,
  };
}
