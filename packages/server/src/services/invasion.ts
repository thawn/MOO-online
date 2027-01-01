import type {
  Ship,
  Planet,
  Star as StarType,
  ShipComponent,
  ShipHullSize,
  ShipDesign,
  Player,
} from '@mooo/shared';
import {
  isPlayerBlockadedAtStar,
  computeShipAttack,
  computeFleetTroops,
  resolveGroundCombat,
  designHasTroopPods,
  designHasFTL,
  shipLoadedTroops,
  resolveOrphanSurvivors,
  aggregateAttackTargets,
  parsePdAttackOrders,
  shouldOwnersEngage,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { treatyAllowsCombat } from '@mooo/shared';
import { hasArmedOpponentAtStar } from './combatGuards.js';
import { treatyKey } from './treaties.js';
import { clearStaleStarAttackOrders } from './treatyAttackCancellation.js';
import type { BattleResult, GroundBattleResult, TreatyType } from '@mooo/shared';

/**
 * Resolve ground combat (invasion) for all planet-orbiting ships with troop pods.
 * Returns array of ground battles that occurred.
 */
export async function resolveInvasion(
  allPlanets: Planet[],
  players: Player[],
  playersById: Map<number, Player>,
  stars: StarType[],
  starsById: Map<number, StarType>,
  allDesignsById: Map<number, ShipDesign>,
  componentConfigs: ShipComponent[],
  techBonuses: Map<number, Record<string, number>>,
  treatyMap: Map<string, TreatyType> = new Map(),
  preloadedShips?: Ship[]
): Promise<GroundBattleResult[]> {
  const invasionShips = preloadedShips ?? (await ShipsRepo.getAll());
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const enrichedAllShips = invasionShips.map((s) => ({
    ...s,
    design: allDesignsById.get(s.design_id),
  }));
  const defeatedPlanetIds = new Map<number, number>();

  const shipsByPlanet = new Map<number, Array<{ ship: Ship; designId: number }>>();
  for (const ship of invasionShips) {
    if (ship.location_type !== 'planet') continue;
    const design = allDesignsById.get(ship.design_id);
    if (!design || !designHasTroopPods(design)) continue;
    const list = shipsByPlanet.get(ship.location_id) ?? [];
    list.push({ ship, designId: ship.design_id });
    shipsByPlanet.set(ship.location_id, list);
  }

  const groundBattles: GroundBattleResult[] = [];

  for (const [planetId, shipEntries] of shipsByPlanet) {
    const planet = planetsById.get(planetId);
    if (!planet || planet.owner_id === null) continue;

    const byOwner = new Map<number, Array<{ ship: Ship; designId: number }>>();
    for (const entry of shipEntries) {
      if (entry.ship.owner_id === planet.owner_id) continue;
      const list = byOwner.get(entry.ship.owner_id) ?? [];
      list.push(entry);
      byOwner.set(entry.ship.owner_id, list);
    }

    for (const [attackerOwnerId, attackerEntries] of byOwner) {
      if (defeatedPlanetIds.has(planet.id)) break;

      const attackerPlayer = playersById.get(attackerOwnerId);
      const defenderPlayer = playersById.get(planet.owner_id);
      if (!attackerPlayer || !defenderPlayer) continue;

      // Check treaty: skip invasion if treaty prevents combat
      const currentTreaty = treatyMap.get(treatyKey(attackerOwnerId, planet.owner_id));
      if (!treatyAllowsCombat(currentTreaty)) {
        continue; // NAG+ treaty prevents invasion
      }

      if (
        isPlayerBlockadedAtStar(
          enrichedAllShips,
          planet.star_id,
          attackerOwnerId,
          componentConfigs,
          (blockaderId) =>
            treatyAllowsCombat(treatyMap.get(treatyKey(attackerOwnerId, blockaderId)))
        )
      ) {
        continue;
      }

      if (
        hasArmedOpponentAtStar(
          invasionShips,
          allDesignsById,
          componentConfigs,
          planet,
          attackerOwnerId,
          treatyMap
        )
      ) {
        continue;
      }

      const attackingShips = attackerEntries.map((e) => ({
        ...e.ship,
        design: allDesignsById.get(e.designId),
      }));
      const atkPods = computeFleetTroops(attackingShips, componentConfigs);
      if (atkPods <= 0) continue;

      const defTroops = planet.troops ?? 0;
      const atkBonuses = techBonuses.get(attackerOwnerId)!;
      const defBonuses = techBonuses.get(defenderPlayer.id)!;

      const atkAttack = attackerPlayer.troop_attack * (atkBonuses['troop_attack'] ?? 1);
      const defAttack = defenderPlayer.troop_attack * (defBonuses['troop_attack'] ?? 1);

      const combatResult = resolveGroundCombat(
        atkPods,
        atkAttack,
        defTroops,
        defAttack,
        planet.defense ?? 0
      );

      const planetStar = starsById.get(planet.star_id);
      const groundBattle: GroundBattleResult = {
        battleType: 'ground',
        planetId: planet.id,
        planetName: planet.name ?? `Planet ${planet.id}`,
        starName: planetStar?.name ?? `Star ${planet.star_id}`,
        attackerOwnerId,
        defenderOwnerId: planet.owner_id,
        attackerTroopsSent: atkPods,
        defenderTroopsInitial: defTroops,
        planetDefense: planet.defense ?? 0,
        attackerSurvivors: combatResult.attackerSurvivors,
        defenderSurvivors: combatResult.defenderSurvivors,
        attackerWon: combatResult.attackerWon,
        rounds: combatResult.rounds.map((r) => ({
          round: r.round,
          attackerDamageDealt: r.attackerDamageDealt,
          defenderDamageDealt: r.defenderDamageDealt,
        })),
        planetPopulation: planet.population,
        planetMaxPopulation: planet.max_pop,
        planetSpecial: planet.special,
      };
      groundBattles.push(groundBattle);

      if (combatResult.attackerWon) {
        defeatedPlanetIds.set(planet.id, attackerOwnerId);
        const previousOwnerId = planet.owner_id;

        await PlanetsRepo.update({
          ...planet,
          owner_id: attackerOwnerId,
          defense: 0,
          troops: combatResult.attackerSurvivors,
        });
        if (previousOwnerId != null) {
          await clearStaleStarAttackOrders(planet.star_id, previousOwnerId);
        }
        planet.owner_id = attackerOwnerId;
        planet.defense = 0;
        planet.troops = combatResult.attackerSurvivors;
      } else {
        await PlanetsRepo.updateColumn(planet.id, 'troops', combatResult.defenderSurvivors);
        planet.troops = combatResult.defenderSurvivors;
      }

      // Deploy troops: regular in-system transports are consumed; interstellar
      // troop ships survive as empty hulls at star level that can load troops
      // later. Returning them here also keeps orphan cleanup from treating
      // them as abandoned at planet orbit.
      for (const entry of attackerEntries) {
        const entryDesign = allDesignsById.get(entry.designId);
        if (entryDesign && designHasFTL(entryDesign)) {
          await ShipsRepo.update({
            ...entry.ship,
            location_type: 'star',
            location_id: planet.star_id,
            fleet_id: null,
            troops: 0,
          });
        } else {
          if (entry.ship.fleet_id != null) {
            await ShipsRepo.unassignFleet(entry.ship.id);
          }
          await ShipsRepo.deleteById(entry.ship.id);
        }
      }
    }
  }

  return groundBattles;
}

/**
 * Only loaded troop ships orbiting an enemy planet are about to invade.
 * Every other planet-orbiting ship returns to star level.
 *
 * With `emptyTroopShipsOnly`, only empty troop ships are returned. This is
 * used before orphan cleanup so legacy empty transports left at planet orbit
 * by older saves are not surrendered or destroyed as orphans.
 */
export async function returnNonInvadingOrbitShips(
  allPlanets: Planet[],
  allDesignsById: Map<number, ShipDesign>,
  componentConfigs: ShipComponent[],
  options: { emptyTroopShipsOnly?: boolean } = {}
): Promise<void> {
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const ships = await ShipsRepo.getAll();
  for (const ship of ships) {
    if (ship.location_type !== 'planet') continue;
    const planet = planetsById.get(ship.location_id);
    if (!planet) continue;
    const design = allDesignsById.get(ship.design_id);
    const isTroopShip = !!design && designHasTroopPods(design);
    const loadedTroops = design ? shipLoadedTroops({ ...ship, design }, componentConfigs) : 0;
    if (options.emptyTroopShipsOnly) {
      if (!isTroopShip || loadedTroops > 0) continue;
    } else {
      const aboutToInvade =
        isTroopShip &&
        planet.owner_id != null &&
        planet.owner_id !== ship.owner_id &&
        loadedTroops > 0;
      if (aboutToInvade) continue;
    }
    await ShipsRepo.update({
      ...ship,
      location_type: 'star',
      location_id: planet.star_id,
    });
  }
}

/**
 * Handle orphaned ships at planet orbits after combat and invasion.
 * Ships whose owner has no armed presence at the star system either
 * surrender to an armed opponent or are destroyed.
 * Returns any surrender battles.
 */
export async function resolveOrphanCleanup(
  allPlanets: Planet[],
  stars: StarType[],
  allDesignsById: Map<number, ShipDesign>,
  componentConfigs: ShipComponent[],
  hullConfigs: ShipHullSize[],
  players: Player[],
  treatyMap: Map<string, TreatyType> = new Map()
): Promise<BattleResult[]> {
  const allPlanetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const postCombatShips = await ShipsRepo.getAll();

  const planetOrbitShips = postCombatShips.filter((s) => s.location_type === 'planet');
  const orbitShipsByStar = new Map<number, Ship[]>();
  for (const ship of planetOrbitShips) {
    const planetEntry = allPlanetsById.get(ship.location_id);
    if (!planetEntry) continue;
    const existing = orbitShipsByStar.get(planetEntry.star_id) ?? [];
    existing.push(ship);
    orbitShipsByStar.set(planetEntry.star_id, existing);
  }

  const surrenderChances: Record<number, number> = {};
  const xenoFriendliness: Record<number, number> = {};
  for (const p of players) {
    surrenderChances[p.id] = p.surrender_chance ?? 0.2;
    xenoFriendliness[p.id] = p.xeno_friendliness ?? 1.0;
  }

  const orphanBattles: BattleResult[] = [];

  const shipsByOwner = new Map<number, Ship[]>();
  for (const ship of postCombatShips) {
    const fleet = shipsByOwner.get(ship.owner_id) ?? [];
    fleet.push(ship);
    shipsByOwner.set(ship.owner_id, fleet);
  }
  const targetOrders = new Map<number, Set<number> | null>();
  for (const [ownerId, fleet] of shipsByOwner) {
    targetOrders.set(ownerId, aggregateAttackTargets(fleet));
  }
  const canFight = (a: number, b: number): boolean => {
    const treaty = treatyMap.get(treatyKey(a, b));
    if (!treatyAllowsCombat(treaty)) return false;
    return shouldOwnersEngage(a, b, targetOrders.get(a) ?? null, targetOrders.get(b) ?? null);
  };

  for (const [starId, orbitShips] of orbitShipsByStar) {
    const star = stars.find((st) => st.id === starId);
    const defendOnlyOwners = new Set(
      (star?.defend_only_owners ?? '').split(',').filter(Boolean).map(Number)
    );
    const pdAttackOrders = parsePdAttackOrders(star?.pd_attack_targets);

    const ownerHasArmedAtStar = new Set<number>();
    const armedAtStarOpponents: (Ship & { design?: ShipDesign })[] = [];
    for (const s of postCombatShips) {
      if (s.location_type !== 'star' || s.location_id !== starId) continue;
      const d = allDesignsById.get(s.design_id);
      if (d && computeShipAttack(d.components, componentConfigs) > 0) {
        // Defend-only ships do not count as armed presence for orphan cleanup
        if (defendOnlyOwners.has(s.owner_id)) continue;
        ownerHasArmedAtStar.add(s.owner_id);
        armedAtStarOpponents.push({ ...s, design: d });
      }
    }

    for (const planet of allPlanetsById.values()) {
      if (planet.star_id === starId && planet.owner_id !== null && (planet.defense ?? 0) > 0) {
        // Planetary defense is defend-only by default and only counts as armed
        // presence when an explicit PD attack order is active for this owner.
        if (
          !defendOnlyOwners.has(planet.owner_id) &&
          (pdAttackOrders.get(planet.owner_id)?.length ?? 0) > 0
        ) {
          ownerHasArmedAtStar.add(planet.owner_id);
        }
      }
    }

    const orphanOwners = [
      ...new Set(orbitShips.map((s) => s.owner_id).filter((oid) => !ownerHasArmedAtStar.has(oid))),
    ];
    const eligibleOwners = new Set(
      orphanOwners.filter((oid) => armedAtStarOpponents.some((opp) => canFight(oid, opp.owner_id)))
    );
    const orphans: Ship[] = orbitShips.filter((s) => eligibleOwners.has(s.owner_id));
    if (orphans.length === 0 || armedAtStarOpponents.length === 0) continue;

    const enrichedOrphans = orphans.map((s) => ({
      ...s,
      design: allDesignsById.get(s.design_id),
    }));

    const starName = star?.name ?? `Star ${starId}`;

    const { battles, survivors } = resolveOrphanSurvivors(
      enrichedOrphans,
      armedAtStarOpponents,
      componentConfigs,
      surrenderChances,
      xenoFriendliness,
      starName,
      starId,
      Math.random,
      hullConfigs,
      canFight
    );
    orphanBattles.push(...battles);

    const survivorIds = new Set(survivors.map((s) => s.id));
    for (const orphan of orphans) {
      if (!survivorIds.has(orphan.id)) {
        await ShipsRepo.deleteById(orphan.id);
      } else {
        const survivorEntry = survivors.find((s) => s.id === orphan.id);
        if (
          survivorEntry &&
          (survivorEntry.owner_id !== orphan.owner_id || survivorEntry.hp !== orphan.hp)
        ) {
          await ShipsRepo.update(survivorEntry);
        }
      }
    }
  }

  return orphanBattles;
}
