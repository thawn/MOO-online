import type { FastifyInstance } from 'fastify';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import type { ShipBuildQueueItem } from '@mooo/shared';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { applyAiActions } from '../ai/applier.js';
import { resolveStrategy } from '../ai/strategies.js';
import type { AiGameState } from '@mooo/ai';
import {
  applyTurnForPlayer,
  advanceBuildQueue,
  advanceFTLShip,
  resolveLocationCombat,
  resolveLocationCombatDetailed,
  resolveLocationCombatWithDefense,
  computeShipHP,
  computeShipCost,
  designColonyShipPopDeduction,
  designTroopShipTroopDeduction,
  calculatePlanetStats,
  calculateResearchOutput,
  computeTechBonuses,
  computeVisibleShips,
  canDetectStar,
  arePrerequisitesMet,
  computeVisibleTechIds,
  TECH_CATEGORIES,
  CATEGORY_CONFIG,
  processTechCompletion,
  computePlanetTroops,
  computeFleetTroops,
  resolveGroundCombat,
  designHasTroopPods,
  isPlayerBlockadedAtStar,
  computeShipAttack,
  resolveOrphanSurvivors,
  applyShipRepairs,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeEmergencyFunding,
  computeStarShipOutputs,
  computeTradeGoodsPP,
  SHIP_UPKEEP_CONFIG,
} from '@mooo/shared';
import type { TechCategory, Ship, CompletedTechInfo, Planet, Star as StarType } from '@mooo/shared';
import { buildGameStateResponse } from './gameStateHelper.js';
import type { BattleResult, GroundBattleResult } from '@mooo/shared';
import { pool } from '../db/connection.js';

/** Returns designs from `completed` that are inline repeat completions —
 * i.e., their count in `completed` exceeds their count in `completedQueueItems`. */
function computeInlineCompletedDesigns(
  completed: Array<{ design: import('@mooo/shared').ShipDesign; position: number }>,
  completedQueueItems: ShipBuildQueueItem[],
): import('@mooo/shared').ShipDesign[] {
  const queueDesignCount = new Map<number, number>();
  for (const item of completedQueueItems) {
    queueDesignCount.set(item.design_id, (queueDesignCount.get(item.design_id) ?? 0) + 1);
  }
  const resultDesignCount = new Map<number, number>();
  for (const c of completed) {
    resultDesignCount.set(c.design.id, (resultDesignCount.get(c.design.id) ?? 0) + 1);
  }
  const inline: import('@mooo/shared').ShipDesign[] = [];
  for (const [designId, totalCount] of resultDesignCount) {
    const queueCount = queueDesignCount.get(designId) ?? 0;
    const count = totalCount - queueCount;
    if (count > 0) {
      const design = completed.find((c) => c.design.id === designId)!.design;
      for (let k = 0; k < count; k++) inline.push(design);
    }
  }
  return inline;
}

/** Create a ship for a completed design, deduct population/troops proportionally. */
async function createCompletedShip(
  design: import('@mooo/shared').ShipDesign,
  player: import('@mooo/shared').Player,
  star: { id: number },
  componentConfigs: import('@mooo/shared').ShipComponent[],
  hullConfigs: import('@mooo/shared').ShipHullSize[],
  techBonuses: Record<string, number>,
  effectiveColonyMult: number,
  planetContributions: Array<{ id: number; population: number; troops: number; contribution: number }>,
  onTroopsDeducted: (amount: number) => void,
): Promise<void> {
  const hp = computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs);
  await ShipsRepo.insert({
    name: design.name,
    owner_id: player.id,
    design_id: design.id,
    location_type: 'star',
    location_id: star.id,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp,
    max_hp: hp,
    is_retreating: false,
    is_blockading: false,
    fleet_id: null,
  });

  const popToDeduct = designColonyShipPopDeduction(design, componentConfigs, effectiveColonyMult);
  if (popToDeduct > 0) {
    let remPop = popToDeduct;
    while (remPop > 0 && planetContributions.some((p) => p.population > 0)) {
      const activeTotal = planetContributions.reduce((s, p) => s + (p.population > 0 ? p.contribution : 0), 0);
      if (activeTotal <= 0) break;
      let didDeduct = false;
      for (const pc of planetContributions) {
        if (pc.population <= 0 || remPop <= 0) continue;
        const share = (pc.contribution / activeTotal) * remPop;
        const deducted = Math.min(share, pc.population);
        if (deducted < Number.EPSILON) continue;
        pc.population = Math.max(0, pc.population - deducted);
        remPop = Math.max(0, remPop - deducted);
        await PlanetsRepo.updateColumn(pc.id, 'population', pc.population);
        didDeduct = true;
      }
      if (!didDeduct) break;
    }
  }

  const troopsToDeduct = designTroopShipTroopDeduction(design, componentConfigs);
  if (troopsToDeduct > 0) {
    let remT = troopsToDeduct;
    while (remT > 0 && planetContributions.some((p) => p.troops > 0)) {
      const activeTotal = planetContributions.reduce((s, p) => s + (p.troops > 0 ? p.contribution : 0), 0);
      if (activeTotal <= 0) break;
      let didDeduct = false;
      for (const pc of planetContributions) {
        if (pc.troops <= 0 || remT <= 0) continue;
        const share = (pc.contribution / activeTotal) * remT;
        const deducted = Math.min(share, pc.troops);
        if (deducted < Number.EPSILON) continue;
        pc.troops = Math.max(0, pc.troops - deducted);
        remT = Math.max(0, remT - deducted);
        await PlanetsRepo.updateColumn(pc.id, 'troops', pc.troops);
        didDeduct = true;
      }
      if (!didDeduct) break;
    }
    onTroopsDeducted(troopsToDeduct);
  }
}

export async function nextTurnRoute(app: FastifyInstance) {
  app.post<{ Body: { currentPlayer: number } }>('/api/next_turn', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    // ── 1. Apply planet turns (population growth, industry, etc.) ───────────
    let playerCompletedTechs: CompletedTechInfo[] = [];
    const players = await PlayersRepo.getAll();
    const planetSpecials = await GameConfigRepo.getPlanetSpecialBonuses();
    const planetEnvironments = await GameConfigRepo.getPlanetEnvironments();
    const popFactorMap: Record<string, number> = Object.fromEntries(
      planetEnvironments.map((e) => [e.environment, e.population_factor]),
    );
    const allTechs = await TechRepo.getAll();
    const [hullConfigs, componentConfigs, starTypes] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
      GameConfigRepo.getStarTypeConfigs(),
    ]);

    const stars = await StarsRepo.getAll();
    const starsById = new Map(stars.map((s) => [s.id, s]));

    // Clear dispatched_this_turn flags — ships dispatched last turn can no longer be cancelled
    await ShipsRepo.clearDispatchedFlags();

    // Clear old battle results so only battles from this turn appear
    await BattleResultsRepo.clearAll();

    // ── 0. Run AI for non-current (opponent) players ─────────────────────────
    const aiPlayers = players.filter((p) => p.id !== currentPlayer);
    for (const aiPlayer of aiPlayers) {
      const aiPlanets = await PlanetsRepo.getByOwner(aiPlayer.id);
      const aiNonOwnedPlanets = await PlanetsRepo.getNotOwnedBy(aiPlayer.id);
      const aiShips = await ShipsRepo.getByOwner(aiPlayer.id);
      const allShips = await ShipsRepo.getAll();
      const allPlanets = await PlanetsRepo.getAll();

      // Compute stars visible to this AI player from owned planets + ship positions
      const aiVisibleStarIds = new Set<number>(aiPlanets.map((p) => p.star_id));
      for (const ship of aiShips) {
        if (ship.location_type === 'star') aiVisibleStarIds.add(ship.location_id);
        else if (ship.location_type === 'planet') {
          const planet = allPlanets.find((pl) => pl.id === ship.location_id);
          if (planet) aiVisibleStarIds.add(planet.star_id);
        } else if (ship.location_type === 'transit') {
          aiVisibleStarIds.add(ship.location_id);
        }
      }
      await ExploredStarsRepo.markExplored(aiPlayer.id, [...aiVisibleStarIds]);

      const exploredStarIds = await ExploredStarsRepo.getByPlayer(aiPlayer.id);

      // Build AI game state snapshot
      const aiPlanetsMap: AiGameState['planets'] = {};
      for (const p of aiPlanets) {
        const stats = calculatePlanetStats(p, aiPlayer, planetSpecials);
        aiPlanetsMap[String(p.id)] = { ...p, stats };
      }
      const aiExploredMap: AiGameState['exploredPlanets'] = {};
      for (const p of aiNonOwnedPlanets) {
        if (exploredStarIds.includes(p.star_id)) {
          const stats = calculatePlanetStats(p, aiPlayer, planetSpecials);
          aiExploredMap[String(p.id)] = { ...p, stats };
        }
      }

      const opponents = await PlayersRepo.getOpponents(aiPlayer.id);

      const [aiDesigns, aiResearch, aiHullSizes, aiComponents, aiVisibleTechs, aiCurrentTechIds, aiProgress] = await Promise.all([
        ShipDesignsRepo.getForPlayer(aiPlayer.id),
        PlayerTechsRepo.getPlayerTechs(aiPlayer.id),
        GameConfigRepo.getHullSizes(),
        GameConfigRepo.getShipComponents(),
        TechRepo.getAll(),
        PlayerResearchAllocationRepo.getCurrentTechIds(aiPlayer.id),
        PlayerResearchAllocationRepo.getPlayerProgress(aiPlayer.id),
      ]);
      const aiAllocation = await PlayerResearchAllocationRepo.getPlayerAllocation(aiPlayer.id);
      const aiPlayerTechs = await PlayerTechsRepo.getPlayerTechs(aiPlayer.id);
      const aiTechBonuses = computeTechBonuses(allTechs.filter((t) => aiPlayerTechs.includes(t.id)));
      let aiResearchPerTurn = 0;
      for (const p of aiPlanets) {
        const stats = calculatePlanetStats(p, aiPlayer, planetSpecials, aiTechBonuses);
        aiResearchPerTurn += calculateResearchOutput(p, aiPlayer, planetSpecials, aiTechBonuses);
      }

      const prereqMap = await TechRepo.getPrerequisites();
      const visibleIds = computeVisibleTechIds(allTechs, prereqMap, aiPlayerTechs);
      const visibleTechList = allTechs
        .filter((t) => visibleIds.has(t.id))
        .map((t) => ({ ...t, prerequisiteIds: prereqMap[t.id] || [] }));

      const techMap = new Map(allTechs.map((t) => [t.id, t]));
      const currentTechsObj = {
        industry: aiCurrentTechIds.industry ? techMap.get(aiCurrentTechIds.industry) ?? null : null,
        research: aiCurrentTechIds.research ? techMap.get(aiCurrentTechIds.research) ?? null : null,
        defense: aiCurrentTechIds.defense ? techMap.get(aiCurrentTechIds.defense) ?? null : null,
        planetology: aiCurrentTechIds.planetology ? techMap.get(aiCurrentTechIds.planetology) ?? null : null,
        propulsion: aiCurrentTechIds.propulsion ? techMap.get(aiCurrentTechIds.propulsion) ?? null : null,
      };

      const aiBuildQueues: AiGameState['shipBuildQueues'] = {};
      const aiOwnedStarIds = [...new Set(aiPlanets.map((p) => p.star_id))];
      for (const starId of aiOwnedStarIds) {
        const items = await ShipBuildQueueRepo.getByStar(starId, aiPlayer.id);
        if (items.length > 0) {
          aiBuildQueues[String(starId)] = items;
        }
      }

      const aiGameState: AiGameState = {
        turn: aiPlayer.turn,
        player: aiPlayer,
        opponents: Object.fromEntries(opponents.map((o) => [o.id, o])),
        stars: stars,
        planets: aiPlanetsMap,
        exploredPlanets: aiExploredMap,
        ships: aiShips.map((s) => ({
          ...s,
          design: aiDesigns.find((d) => d.id === s.design_id),
        })),
        ...(() => {
          const designsById = new Map(allShips.map((s) => [s.id, aiDesigns.find((d) => d.id === s.design_id)]));
          const allPlanetsById = new Map(allPlanets.map((p) => [p.id, p]));
          const enrichedAll = allShips.map((s) => ({
            ...s,
            design: designsById.get(s.id),
            star_id: s.location_type === 'planet'
              ? (allPlanetsById.get(s.location_id)?.star_id ?? null)
              : (s.location_type === 'star' ? s.location_id : null),
          }));
          const vis = computeVisibleShips(
            aiPlayer.id,
            enrichedAll,
            aiPlanets,
            allPlanets,
            stars,
            aiPlayer.detection_range,
            aiPlayer.ship_detection_range,
          );
          return {
            detectedEnemyShips: vis.detected,
            spottedEnemyShips: vis.spotted,
          };
        })(),
        research: {
          points: aiPlayer.research_points,
          researchPerTurn: aiResearchPerTurn,
          allocation: aiAllocation,
          progress: aiProgress,
          currentTechs: currentTechsObj,
          researchedTechIds: aiPlayerTechs,
          visibleTechs: visibleTechList,
          completedTechs: [],
        },
        shipDesigns: aiDesigns,
        shipBuildQueues: aiBuildQueues,
        hullSizes: aiHullSizes,
        shipComponents: aiComponents,
        planetSpecials,
        starTypes,
      };

      try {
        const strategy = resolveStrategy(aiPlayer.id);
        const aiActions = await strategy.chooseActions(aiGameState);
        if (aiActions.length > 0) {
          await applyAiActions(aiPlayer.id, aiActions);
        }
      } catch {
        // Silently skip AI errors — don't break the turn
      }
    }

    for (const player of players) {
      const playerTechs = await PlayerTechsRepo.getPlayerTechs(player.id);
      const researchedTechsForBonuses = allTechs.filter((t) => playerTechs.includes(t.id));
      const techBonuses = computeTechBonuses(researchedTechsForBonuses);

      const planets = await PlanetsRepo.getByOwner(player.id);
      const terraformingParams = {
        terraformLevel: player.terraform_level,
        populationFactors: popFactorMap,
        sizePopulation: 0,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planets: updatedPlanets, production } = applyTurnForPlayer(
        planets, player, planetSpecials, techBonuses, terraformingParams, starsById,
      );
      await PlanetsRepo.updateMany(updatedPlanets);

        // Persist research points & process tech completion (non-deterministic)
        if (production.research > 0) {
          const playerTechs = await PlayerTechsRepo.getPlayerTechs(player.id);
          const allTechs = await TechRepo.getAll();
          const researchedTechs = allTechs.filter((t) => playerTechs.includes(t.id));
          const techBonusesR = computeTechBonuses(researchedTechs);
          const researchBonus = techBonusesR['research'] ?? 1;
          const effectiveResearch = production.research * researchBonus;

          await pool.execute(
            'UPDATE players SET research_points = research_points + ? WHERE id = ?',
            [effectiveResearch, player.id],
          );

          await PlayerResearchAllocationRepo.ensureExists(player.id);
          const currentTechIds = await PlayerResearchAllocationRepo.getCurrentTechIds(player.id);
          const allocation = await PlayerResearchAllocationRepo.getPlayerAllocation(player.id);
          const progress = await PlayerResearchAllocationRepo.getPlayerProgress(player.id);
          const completedTechs: CompletedTechInfo[] = [];
          const cats = TECH_CATEGORIES as TechCategory[];

          for (const cat of cats) {
            const techId = currentTechIds[cat];
            if (!techId) continue;

            const tech = await TechRepo.getById(techId);
            if (!tech) continue;

            const catPct = allocation[cat];
            const sigmaFraction = player.research_chance ?? 0.1;
            const result = processTechCompletion(tech, progress[cat], effectiveResearch, catPct, sigmaFraction);

            if (result.completed) {
              completedTechs.push({
                name: result.completedTechName!,
                lucky: result.completionChance < 0.05,
              });

              if (result.setUpdates) {
                for (const [col, val] of Object.entries(result.setUpdates)) {
                  await pool.execute(
                    `UPDATE players SET ${col} = ? WHERE id = ?`,
                    [val as string, player.id],
                  );
                }
              }

              if (result.appendUpdate) {
                await pool.execute(
                  `UPDATE players SET ${result.appendUpdate.column} = JSON_ARRAY_APPEND(${result.appendUpdate.column}, '$', ?) WHERE id = ?`,
                  [result.appendUpdate.value, player.id],
                );
              }

              await PlayerTechsRepo.addTech(player.id, techId);

              const cfg = CATEGORY_CONFIG[cat];
              await pool.execute(
                `UPDATE player_research_allocation SET ${cfg.currentKey} = NULL WHERE player_id = ?`,
                [player.id],
              );
            }

            await PlayerResearchAllocationRepo.updateProgress(player.id, cat, result.progress);
          }

          if (player.id === currentPlayer) {
            playerCompletedTechs = completedTechs;
          }
       }
    }

    // ── 1b. Credits: generation, upkeep, auto-generators ──────────────────────
    // Fetch ship designs early (needed for upkeep computation)
    const allDesigns = await ShipDesignsRepo.getAll();
    const allDesignsById = new Map(allDesigns.map((d) => [d.id, d]));

    // Tracks per-star PP consumed for emergency funding, keyed by player id then star id.
    const playerPpConsumedForCredits = new Map<number, Map<number, number>>();

    for (const player of players) {
      const playerTechsCr = await PlayerTechsRepo.getPlayerTechs(player.id);
      const techBonusesCr = computeTechBonuses(allTechs.filter((t) => playerTechsCr.includes(t.id)));

      // Generate credits from GDP
      const planets = await PlanetsRepo.getByOwner(player.id);
      const creditIncome = computeTotalCreditGeneration(
        planets, player, planetSpecials, techBonusesCr,
      );

      // Compute total upkeep for this player's ships
      const playerShips = await ShipsRepo.getByOwner(player.id);
      const ownedPlanetIds = new Set(planets.map((p) => p.id));
      const ownedStarIds = new Set(planets.map((p) => p.star_id));
      const shipsWithDesign = playerShips.map((s) => ({
        ...s,
        design: allDesignsById.get(s.design_id),
      }));
      const upkeepCost = computeTotalUpkeep(
        shipsWithDesign as Array<import('@mooo/shared').Ship & { design?: import('@mooo/shared').ShipDesign }>,
        ownedPlanetIds, ownedStarIds, hullConfigs, componentConfigs,
      );

      // Apply credits: add income, subtract upkeep
      const netCredits = creditIncome - upkeepCost;
      await pool.execute(
        'UPDATE players SET credits = credits + ? WHERE id = ?',
        [netCredits, player.id],
      );

      // If balance would go negative after net income, consume PP via emergency funding
      const postNetBalance = player.credits + netCredits;
      if (postNetBalance < 0) {
        const planetsByStar = new Map<number, typeof planets>();
        for (const p of planets) {
          const group = planetsByStar.get(p.star_id) ?? [];
          group.push(p);
          planetsByStar.set(p.star_id, group);
        }

        const shortfall = -postNetBalance;
        const starOutputs = computeStarShipOutputs(planetsByStar, player, techBonusesCr, planetSpecials);
        const { creditsGenerated, starPpConsumed } = computeEmergencyFunding(shortfall, starOutputs);

        if (creditsGenerated > 0) {
          await pool.execute(
            'UPDATE players SET credits = credits + ? WHERE id = ?',
            [creditsGenerated, player.id],
          );
        }

        // Store per-star PP consumption so the ship production loop can deduct it.
        playerPpConsumedForCredits.set(player.id, starPpConsumed);
      }
    }

    // ── 2. Ship production: advance build queues ─────────────────────────────

    for (const player of players) {
      const playerTechsProd = await PlayerTechsRepo.getPlayerTechs(player.id);
      const techBonusesProd = computeTechBonuses(allTechs.filter((t) => playerTechsProd.includes(t.id)));

      const planets = await PlanetsRepo.getByOwner(player.id);
      // Group planets by star
      const planetsByStar = new Map<number, typeof planets>();
      for (const planet of planets) {
        const group = planetsByStar.get(planet.star_id) ?? [];
        group.push(planet);
        planetsByStar.set(planet.star_id, group);
      }

         for (const [starId, starPlanets] of planetsByStar) {
          // Compute per-planet ship resource contribution (GDP * shipResources / 100)
          const planetContributions: Array<{ id: number; population: number; troops: number; contribution: number }> = [];
          let totalShipOutput = 0;
          for (const planet of starPlanets) {
            const stats = calculatePlanetStats(planet, player, planetSpecials, techBonusesProd);
            const contribution = ((planet.shipResources ?? 0) / 100) * stats.current_gdp;
            totalShipOutput += contribution;
            planetContributions.push({
              id: planet.id,
              population: planet.population ?? 0,
              troops: planet.troops ?? 0,
              contribution,
            });
          }

          // ── 2. Convert credits_allocated to PP — ALWAYS run, regardless of ship PP ──
          const queue = await ShipBuildQueueRepo.getByStar(starId, player.id);
          const shipQueueItems = queue.filter((item) => !item.is_trade_goods && !item.is_repeat);
          for (const item of shipQueueItems) {
            if (item.credits_allocated > 0) {
              const ppFromCredits = item.credits_allocated * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
              await ShipBuildQueueRepo.updateInvested(item.id, item.production_points_invested + ppFromCredits);
              await ShipBuildQueueRepo.updateCreditsAllocated(item.id, 0);
            }
          }

          if (totalShipOutput <= 0 && shipQueueItems.length === 0) continue;

          // Deduct PP that was consumed via emergency funding to cover credit shortfall
          const autoPpConsumed = playerPpConsumedForCredits.get(player.id)?.get(starId) ?? 0;
          let remainingPoints = Math.max(0, totalShipOutput - autoPpConsumed);
          if (totalShipOutput > 0) {
            const ownedPlanetIds = new Set(starPlanets.map((p) => p.id));
            const playerShips = await ShipsRepo.getByOwner(player.id);
            const damagedShips = playerShips
              .filter((s) =>
                s.hp < s.max_hp && s.design_id &&
                s.location_type !== 'transit' &&
                ((s.location_type === 'star' && s.location_id === starId) ||
                 (s.location_type === 'planet' && ownedPlanetIds.has(s.location_id)))
              )
              .map((s) => ({
                ...s,
                design: allDesignsById.get(s.design_id) ?? undefined,
              }))
              .filter((s) => s.design);

            if (damagedShips.length > 0) {
              const repairResult = applyShipRepairs(damagedShips, remainingPoints, hullConfigs, componentConfigs);
              for (const repaired of repairResult.repaired) {
                await ShipsRepo.updateColumn(repaired.id, 'hp', repaired.hp);
              }
              remainingPoints = totalShipOutput - repairResult.pointsUsed;
            }
          }

           // ── 2b. Build queue ─────────────────────────────────────────────
           // Split queue: trade goods vs ship builds
           const tradeGoodsItems = queue.filter((item) => item.is_trade_goods);

           // Process trade goods: consume available PP at 2 PP = 1 credit rate
           const tgResult = computeTradeGoodsPP(tradeGoodsItems.length, remainingPoints);
           if (tgResult.creditsGenerated > 0) {
             for (let i = 0; i < tradeGoodsItems.length; i++) {
               const tg = tradeGoodsItems[i];
               const ppConsumed = tgResult.ppPerItem[i] ?? 0;
               if (ppConsumed > 0) {
                 await ShipBuildQueueRepo.updateInvested(tg.id, tg.production_points_invested + ppConsumed);
               }
             }
             remainingPoints -= tgResult.totalPpConsumed;
             await pool.execute(
               'UPDATE players SET credits = credits + ? WHERE id = ?',
               [tgResult.creditsGenerated, player.id],
             );
           }

           // Skip if there were only trade goods in the queue
           if (shipQueueItems.length === 0) continue;

           // Re-fetch queue after credits have been applied. Keep repeat items
           // — advanceBuildQueue needs them to detect spawning. Trade goods
           // are handled separately above.
           const queueAfterCredits = await ShipBuildQueueRepo.getByStar(starId, player.id);
           const shipQueueAfterCredits = queueAfterCredits.filter((item) => !item.is_trade_goods);

           // Enrich queue items with design + cost (repeat items pass through)
           const enriched = shipQueueAfterCredits.map((item) => {
             const design = item.design ?? allDesignsById.get(item.design_id);
             if (!design) return item;
             return {
               ...item,
               design,
               total_cost: item.total_cost ?? computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs),
             };
           });

           // Track remaining troops for canComplete callback
           let troopsAvailable = planetContributions.reduce((s, p) => s + p.troops, 0);

           const result = advanceBuildQueue(enriched, remainingPoints, hullConfigs, componentConfigs, (item) => {
             const design = item.design!;
             const troopsNeeded = designTroopShipTroopDeduction(design, componentConfigs);
             if (troopsNeeded > 0 && troopsAvailable < troopsNeeded) {
               return false;
             }
             return true;
           });

           // Separate real items from synthetic spawn items (negative id)
           const realUpdated = result.updated.filter((u) => u.id > 0);
           const syntheticSpawns = result.updated.filter((u) => u.id < 0);

           // Update production_points_invested for real items
           for (const updated of realUpdated) {
             await ShipBuildQueueRepo.updateInvested(updated.id, updated.production_points_invested);
           }

           // Identify completed items: real queue items missing from updated
           const updatedRealIds = new Set(realUpdated.map((u) => u.id));
           const completedQueueItems = shipQueueAfterCredits.filter((i) => !updatedRealIds.has(i.id));

           // Identify inline repeat completions: designs in result.completed
           // whose count exceeds the corresponding count in completedQueueItems.
           const inlineCompletedDesigns = computeInlineCompletedDesigns(
             result.completed, completedQueueItems,
           );

           const starForShip = stars.find((s) => s.id === starId) ?? stars[0];
           const effectiveColonyMult = (player.colony_multiplier ?? 1) * (techBonusesProd['colony_multiplier'] ?? 1);

           // Create ships for completed queue items
           for (const item of completedQueueItems) {
             await ShipBuildQueueRepo.deleteById(item.id);
             const design = item.design ?? allDesignsById.get(item.design_id);
             if (design) {
               await createCompletedShip(design, player, starForShip, componentConfigs,
                 hullConfigs, techBonusesProd, effectiveColonyMult, planetContributions, (t) => {
                   troopsAvailable -= t;
                 });
             }
           }

           // Create ships for inline repeat completions
           for (const design of inlineCompletedDesigns) {
             await createCompletedShip(design, player, starForShip, componentConfigs,
               hullConfigs, techBonusesProd, effectiveColonyMult, planetContributions, (t) => {
                 troopsAvailable -= t;
               });
           }

           // Persist synthetic spawns, then update positions to account for new DB rows
           if (syntheticSpawns.length > 0) {
             const dbIds: number[] = [];
             for (const spawn of syntheticSpawns) {
               const inserted = await ShipBuildQueueRepo.enqueueRepeatSpawn(
                 spawn.planet_id, spawn.design_id, spawn.position, spawn.production_points_invested,
               );
               dbIds.push(inserted.id);
             }
             // Recompute final positions: realUpdated[0..n] + syntheticSpawns
             // (both are already in contiguous order from advanceBuildQueue).
             // We need to rebuild the full ordered array.
             const fullOrderedIds: number[] = [];
             const allWithPositions = result.updated.map((u) => u);
             let dbIdx = 0;
             for (const item of allWithPositions) {
               if (item.id < 0) {
                 fullOrderedIds.push(dbIds[dbIdx++]);
               } else {
                 fullOrderedIds.push(item.id);
               }
             }
             await ShipBuildQueueRepo.setPositions(fullOrderedIds);
           }
        }
      }

    // ── 3. Ship movement: advance FTL transit ────────────────────────────────
    const playersById = new Map(players.map((p) => [p.id, p]));
    const allShips = await ShipsRepo.getAll();
    for (const ship of allShips) {
      if (ship.location_type !== 'transit') continue;
      const originStar = starsById.get(ship.location_id);
      const destStar = ship.dest_star_id != null ? starsById.get(ship.dest_star_id) : null;
      if (!originStar || !destStar) continue;

      const owner = playersById.get(ship.owner_id);
      const ftlSpeed = owner?.ftl_speed ?? 0.01;
      const updated = advanceFTLShip(ship, originStar, destStar, ftlSpeed);
      if (updated.location_id !== ship.location_id || updated.location_type !== ship.location_type) {
        await ShipsRepo.update(updated);
      } else {
        await ShipsRepo.update(updated);
      }
    }

    // Clear is_blockading for any ship that ended up in transit (safety cleanup)
    await ShipsRepo.clearBlockadingForTransit();

    // ── 4. Combat: resolve at each location ──────────────────────────────────
    const shipsAfterMovement = await ShipsRepo.getAll();
    const allPlanets = await PlanetsRepo.getAll();
    const planetByStar = new Map<number, typeof allPlanets>();
    for (const p of allPlanets) {
      const existing = planetByStar.get(p.star_id) ?? [];
      existing.push(p);
      planetByStar.set(p.star_id, existing);
    }
    const playerNames = new Map(players.map((p) => [p.id, p]));
    const allBattles: (BattleResult | GroundBattleResult)[] = [];

    // Build surrender chance map: owner_id → probability from player species stats
    const surrenderChances: Record<number, number> = {};
    const xenoFriendliness: Record<number, number> = {};
    for (const p of players) {
      surrenderChances[p.id] = p.surrender_chance ?? 0.2;
      xenoFriendliness[p.id] = p.xeno_friendliness ?? 1.0;
    }

    const byLocation = new Map<string, Ship[]>();
    const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
    for (const ship of shipsAfterMovement) {
      if (ship.location_type === 'transit') continue;
      const key = `${ship.location_type}:${ship.location_id}`;
      const group = byLocation.get(key) ?? [];
      group.push(ship);
      byLocation.set(key, group);
    }

    for (const [locationKey, locationShips] of byLocation) {
      const shipOwnerIds = new Set(locationShips.map((s) => s.owner_id));

      const isStar = locationKey.startsWith('star:');
      const starId = Number(locationKey.split(':')[1]);
      const star = stars.find((s) => s.id === starId);
      const starName = star?.name ?? `Star ${starId}`;

      // Gather planet defenses at this star so we can include defense owners
      // in the combat trigger check — defense installations fight independently.
      const planetsAtStar = isStar ? (planetByStar.get(starId) ?? []) : [];
      const planetDefenses = planetsAtStar
        .filter((p) => p.owner_id !== null && (p.defense ?? 0) > 0)
        .map((p) => ({
          planetId: p.id,
          planetName: p.name ?? `Planet ${p.id}`,
          ownerId: p.owner_id!,
          defense: p.defense ?? 0,
        }));

      // Combine ship owners + defense owners to determine if combat should trigger.
      const ownerIds = new Set([...shipOwnerIds, ...planetDefenses.map((pd) => pd.ownerId)]);
      if (ownerIds.size <= 1) continue;

      const enrichedForCombat = locationShips.map((s) => ({
        ...s,
        design: allDesignsById.get(s.design_id),
      }));

      let survivorList: (typeof enrichedForCombat);
      let battles: BattleResult[];
      let defenseRemaining: Record<number, number> | undefined;

      if (isStar && planetDefenses.length > 0) {
        const result = resolveLocationCombatWithDefense(
          enrichedForCombat, componentConfigs, hullConfigs, starName, starId, planetDefenses,
          surrenderChances, xenoFriendliness,
        );
        survivorList = result.survivors as typeof enrichedForCombat;
        battles = result.battles;
        defenseRemaining = result.defenseRemaining;
      } else {
        const result = resolveLocationCombatDetailed(
          enrichedForCombat, componentConfigs, starName, starId, surrenderChances, xenoFriendliness,
        );
        survivorList = result.survivors as typeof enrichedForCombat;
        battles = result.battles;
      }
      allBattles.push(...battles);

      // Update planet defense values after combat (proportional to defense ship HP remaining)
      if (defenseRemaining) {
        for (const [pid, defVal] of Object.entries(defenseRemaining)) {
          const planet = planetsById.get(Number(pid));
          if (planet && Math.abs((planet.defense ?? 0) - defVal) > 0.001) {
            await PlanetsRepo.updateColumn(Number(pid), 'defense', defVal);
            planet.defense = defVal;
          }
        }
      }

      const survivorIds = new Set(survivorList.map((s) => s.id));

      for (const survivor of survivorList) {
        await ShipsRepo.update(survivor);
      }

      for (const ship of locationShips) {
        if (!survivorIds.has(ship.id)) {
          await ShipsRepo.deleteById(ship.id);
        }
      }
    }

    // Clean up empty fleets (all ships destroyed in combat)
    const emptyFleetIds = await FleetsRepo.getEmptyFleetIds();
    for (const fid of emptyFleetIds) {
      await FleetsRepo.deleteById(fid);
    }

    // Battle results collected in allBattles are persisted after both
    // space combat and ground combat sections complete.

    // ── 5. Invasion: handle troop pod landings and ground combat ──────────────
    // Only ships orbiting an enemy planet (location_type === 'planet') can invade.
    // Ships at star-level must be moved to planet orbit first (via UI or AI).
    const invasionShips = await ShipsRepo.getAll();
    const defeatedPlanetIds = new Map<number, number>();

    // Group planet-orbiting ships by the planet they're at
    const shipsByPlanet = new Map<number, Array<{ ship: (typeof invasionShips)[0]; designId: number }>>();
    for (const ship of invasionShips) {
      if (ship.location_type !== 'planet') continue;
      const design = allDesignsById.get(ship.design_id);
      if (!design || !designHasTroopPods(design)) continue;
      const list = shipsByPlanet.get(ship.location_id) ?? [];
      list.push({ ship, designId: ship.design_id });
      shipsByPlanet.set(ship.location_id, list);
    }
    for (const [planetId, shipEntries] of shipsByPlanet) {
      const planet = planetsById.get(planetId);
      if (!planet || planet.owner_id === null) continue;

      // Group by attacker player
      const byOwner = new Map<number, Array<{ ship: (typeof invasionShips)[0]; designId: number }>>();
      for (const entry of shipEntries) {
        if (entry.ship.owner_id === planet.owner_id) continue;
        const list = byOwner.get(entry.ship.owner_id) ?? [];
        list.push(entry);
        byOwner.set(entry.ship.owner_id, list);
      }

      for (const [attackerOwnerId, attackerEntries] of byOwner) {
        if (defeatedPlanetIds.has(planet.id)) break;

        const attackerPlayer = players.find((p) => p.id === attackerOwnerId);
        const defenderPlayer = players.find((p) => p.id === planet.owner_id);
        if (!attackerPlayer || !defenderPlayer) continue;

        // Check blockades
        const enrichedAllShips = invasionShips.map((s) => ({ ...s, design: allDesignsById.get(s.design_id) }));
        if (isPlayerBlockadedAtStar(enrichedAllShips, planet.star_id, attackerOwnerId, componentConfigs)) {
          continue;
        }

        // Check if defender has armed combat ships at the planet orbit OR at the star system
        const shipsInStarSystem = invasionShips.filter((s) => {
          if (s.owner_id !== planet.owner_id) return false;
          if (s.location_type === 'transit') return false;
          if (s.location_type === 'planet' && s.location_id !== planet.id) return false;
          if (s.location_type === 'star' && s.location_id !== planet.star_id) return false;
          return true;
        });
        const defenderHasArmedShips = shipsInStarSystem.some((s) => {
          const d = allDesignsById.get(s.design_id);
          return d != null && computeShipAttack(d.components, componentConfigs) > 0;
        });
        if (defenderHasArmedShips) continue;

        // Compute attacking troop count
        const attackingShips = attackerEntries.map((e) => ({
          ...e.ship,
          design: allDesignsById.get(e.designId),
        }));
        const atkPods = computeFleetTroops(attackingShips, componentConfigs);
        if (atkPods <= 0) continue;

        // Use persisted troops from planet row (may be depleted from prior attacks)
        const defTroops = planet.troops ?? 0;
        const attackerTechs = await PlayerTechsRepo.getPlayerTechs(attackerOwnerId);
        const defenderTechs = await PlayerTechsRepo.getPlayerTechs(defenderPlayer.id);
        const atkBonuses = computeTechBonuses(allTechs.filter((t) => attackerTechs.includes(t.id)));
        const defBonuses = computeTechBonuses(allTechs.filter((t) => defenderTechs.includes(t.id)));

        const atkAttack = attackerPlayer.troop_attack * (atkBonuses['troop_attack'] ?? 1);
        const defAttack = defenderPlayer.troop_attack * (defBonuses['troop_attack'] ?? 1);

        const combatResult = resolveGroundCombat(atkPods, atkAttack, defTroops, defAttack, planet.defense ?? 0);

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
        };
        allBattles.push(groundBattle);

        if (combatResult.attackerWon) {
          // Attacker takes the planet — population stays same,
          // attacking survivors become new defending troops
          defeatedPlanetIds.set(planet.id, attackerOwnerId);

          await PlanetsRepo.update({
            ...planet,
            owner_id: attackerOwnerId,
            defense: 0,
            troops: combatResult.attackerSurvivors,
          });
          planet.owner_id = attackerOwnerId;
          planet.defense = 0;
          planet.troops = combatResult.attackerSurvivors;

          // Destroy all attacking troop transport ships
          for (const entry of attackerEntries) {
            await ShipsRepo.deleteById(entry.ship.id);
          }
        } else {
          // Defender wins — repelled
          // Update defender troops to combat survivors
          await PlanetsRepo.updateColumn(planet.id, 'troops', combatResult.defenderSurvivors);
          planet.troops = combatResult.defenderSurvivors;

          // Destroy all attacking troop transport ships
          for (const entry of attackerEntries) {
            await ShipsRepo.deleteById(entry.ship.id);
          }
        }
      }
    }

    // ── 6. Troop regeneration ──
    // Now handled by applyTurnToPlanet() in shared — includes defense
    // spending multiplier for both regen rate and capacity cap.

    // ── 7. Post-invasion cleanup: orphaned ships at planet orbit ──
    // After star-level combat and invasion, any remaining planet-orbiting ships
    // whose owner has no armed presence at the star system should either
    // surrender to an armed opponent or be destroyed.
    {
      const allPlanetsById = new Map(allPlanets.map((p) => [p.id, p]));
      const postCombatShips = await ShipsRepo.getAll();

      // Group planet-orbiting ships by star_id
      const planetOrbitShips = postCombatShips.filter((s) => s.location_type === 'planet');
      const orbitShipsByStar = new Map<number, Ship[]>();
      for (const ship of planetOrbitShips) {
        const planetEntry = allPlanetsById.get(ship.location_id);
        if (!planetEntry) continue;
        const existing = orbitShipsByStar.get(planetEntry.star_id) ?? [];
        existing.push(ship);
        orbitShipsByStar.set(planetEntry.star_id, existing);
      }

      for (const [starId, orbitShips] of orbitShipsByStar) {
        // Determine which owners have armed ships at this star (star-level only)
        const ownerHasArmedAtStar = new Set<number>();
        const armedAtStarOpponents: Ship[] = [];
        for (const s of postCombatShips) {
          if (s.location_type !== 'star' || s.location_id !== starId) continue;
          const d = allDesignsById.get(s.design_id);
          if (d && computeShipAttack(d.components, componentConfigs) > 0) {
            ownerHasArmedAtStar.add(s.owner_id);
            armedAtStarOpponents.push({ ...s, design: d });
          }
        }

        // Planetary defense installations also count as armed presence.
        // An owner with any planet at this star still having defense > 0
        // should not have their orbiting ships treated as orphans.
        for (const planet of allPlanetsById.values()) {
          if (planet.star_id === starId && planet.owner_id !== null && (planet.defense ?? 0) > 0) {
            ownerHasArmedAtStar.add(planet.owner_id);
          }
        }

        // Find orphaned ships — those whose owner has no armed presence at the star
        const orphans: Ship[] = [];
        for (const ship of orbitShips) {
          if (!ownerHasArmedAtStar.has(ship.owner_id)) {
            orphans.push(ship);
          }
        }
        if (orphans.length === 0) continue;

        const enrichedOrphans = orphans.map((s) => ({
          ...s,
          design: allDesignsById.get(s.design_id),
        }));

        const star = stars.find((st) => st.id === starId);
        const starName = star?.name ?? `Star ${starId}`;

         const { battles, survivors } = resolveOrphanSurvivors(
           enrichedOrphans, armedAtStarOpponents, componentConfigs,
           surrenderChances, xenoFriendliness,
           starName, starId,
         );

         // Merge orphan surrender battles into existing battle for the same star
         for (const battle of battles) {
           const existing = allBattles.find((b: BattleResult | GroundBattleResult) =>
             !('battleType' in b) && (b as BattleResult).star_id === battle.star_id);
            if (existing) {
              const ext = existing as BattleResult;
              const mergedSurrendered = [...(ext.surrenderedShips ?? []), ...(battle.surrenderedShips ?? [])];
              ext.surrenderedShips = mergedSurrendered.length > 0 ? mergedSurrendered : undefined;
              const mergedDestroyed = [...(ext.destroyedUnarmedShips ?? []), ...(battle.destroyedUnarmedShips ?? [])];
              ext.destroyedUnarmedShips = mergedDestroyed.length > 0 ? mergedDestroyed : undefined;
            } else {
             allBattles.push(battle);
           }
         }

        // Remove orphaned ships that were destroyed or update surrendered ones
        const survivorIds = new Set(survivors.map((s) => s.id));
        for (const orphan of orphans) {
          if (!survivorIds.has(orphan.id)) {
            await ShipsRepo.deleteById(orphan.id);
          } else {
            const survivorEntry = survivors.find((s) => s.id === orphan.id);
            if (survivorEntry && (survivorEntry.owner_id !== orphan.owner_id || survivorEntry.hp !== orphan.hp)) {
              await ShipsRepo.update(survivorEntry);
            }
          }
        }

      }
    }

    // Persist battle results to DB so they survive page reload
    // (collected during space combat + ground combat sections)
    // Filter out redundant surrender battles — those with no combat rounds,
    // no surrendered ships, and both sides fully wiped. The main combat
    // battle already covers these engagements.
    const filteredBattles = allBattles.filter((b) => {
      if ('battleType' in b && b.battleType === 'ground') return true;
      const sb = b as BattleResult;
      return sb.rounds.length > 0
        || (sb.surrenderedShips != null && sb.surrenderedShips.length > 0)
        || (sb.destroyedUnarmedShips != null && sb.destroyedUnarmedShips.length > 0)
        || sb.attackerSurvivors.length > 0
        || sb.defenderSurvivors.length > 0;
    });

    const battlesWithRowId: typeof allBattles = [];
    if (filteredBattles.length > 0) {
      const currentPlayerObj = players.find((p) => p.id === currentPlayer);
      const turnNumber = currentPlayerObj?.turn ?? 1;
      const jsonStr = JSON.stringify;
      for (let i = 0; i < filteredBattles.length; i++) {
        const battle = filteredBattles[i];
        const atkId = await BattleResultsRepo.insert(turnNumber, battle.attackerOwnerId, jsonStr(battle));
        const defId = await BattleResultsRepo.insert(turnNumber, battle.defenderOwnerId, jsonStr(battle));
        const rowId = battle.attackerOwnerId === currentPlayer ? atkId :
                      battle.defenderOwnerId === currentPlayer ? defId : null;
        if (rowId !== null) {
          const enriched = { ...battle, dbRowId: rowId };
          battlesWithRowId.push(enriched);
        }

        // ── Determine whether the current player can observe this battle ──
        if (battle.attackerOwnerId !== currentPlayer && battle.defenderOwnerId !== currentPlayer) {
          // This battle is between two opponents — check if current player can detect it
          let targetStar: { id: number; x: number; y: number } | null = null;

          if ('battleType' in battle && battle.battleType === 'ground') {
            const planet = allPlanets.find((p) => p.id === battle.planetId);
            if (planet) {
              const star = starsById.get(planet.star_id);
              if (star) targetStar = { id: star.id, x: star.x, y: star.y };
            }
          } else {
            const spaceBattle = battle as BattleResult;
            if (spaceBattle.star_id != null) {
              const star = starsById.get(spaceBattle.star_id);
              if (star) targetStar = { id: star.id, x: star.x, y: star.y };
            }
          }

          if (targetStar) {
            const observerPlayer = players.find((p) => p.id === currentPlayer)!;
            const ownedPlanetsForObserver = allPlanets.filter((p) => p.owner_id === currentPlayer);
            const ownShipsForObserver = shipsAfterMovement.filter((s) => s.owner_id === currentPlayer);

            const visibility = canDetectStar(
              currentPlayer,
              targetStar as StarType,
              ownedPlanetsForObserver,
              ownShipsForObserver,
              stars,
              allPlanets,
              observerPlayer.detection_range,
              observerPlayer.ship_detection_range,
            );

            if (visibility !== 'none') {
              const partial = visibility === 'spotted';
              const observedBattle = {
                ...battle,
                observed: true,
                partialObservation: partial,
              } as typeof battle & { observed: boolean; partialObservation: boolean };

              const obsId = await BattleResultsRepo.insert(turnNumber, currentPlayer, jsonStr(battle));
              const enrichedObserved = {
                ...observedBattle,
                dbRowId: obsId,
              };
              battlesWithRowId.push(enrichedObserved);
            }
          }
        }
      }
    }

    // Increment turn counter for all players
    await pool.execute('UPDATE players SET turn = turn + 1');

    const { checkVictory } = await import('../services/checkVictory.js');
    const victory = await checkVictory();
    const data = await buildGameStateResponse(currentPlayer, playerCompletedTechs, battlesWithRowId, {
      gameOver: victory.gameOver,
      winner: victory.winnerId !== null ? { id: victory.winnerId, name: victory.winnerName! } : null,
    });
    return reply.send(data);
  });
}
