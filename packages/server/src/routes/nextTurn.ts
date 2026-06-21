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
import type { TechCategory, Ship, CompletedTechInfo, Planet } from '@mooo/shared';
import { buildGameStateResponse } from './gameStateHelper.js';
import type { BattleResult, GroundBattleResult } from '@mooo/shared';
import { pool } from '../db/connection.js';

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

           // ── 2b. Build queue ────────────────────────────────────────────
           if (remainingPoints <= 0) {
             // No PP to spend this turn — but credits_allocated was already applied above.
             // Check for items that are complete from credit PP alone.
             const queueNoPP = await ShipBuildQueueRepo.getByStar(starId, player.id);
             // Keep repeat items so we can detect spawning (trade goods handled separately)
             const shipQueueNoPP = queueNoPP.filter((item) => !item.is_trade_goods);
             if (shipQueueNoPP.filter((i) => !i.is_repeat).length === 0) continue;

             // Track remaining troops for canComplete callback
             let troopsAvailable = planetContributions.reduce((s, p) => s + p.troops, 0);

             const completedNoPP: ShipBuildQueueItem[] = [];
             const stillInQueue: ShipBuildQueueItem[] = [];
             for (const item of shipQueueNoPP) {
               // Repeat items stay in queue — they never complete
               if (item.is_repeat) {
                 stillInQueue.push(item);
                 continue;
               }
               const design = item.design ?? allDesignsById.get(item.design_id);
               if (!design) {
                 stillInQueue.push(item);
                 continue;
               }
               const totalCost = item.total_cost ?? computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs);
               if (item.production_points_invested >= totalCost) {
                 // Check canComplete (troops available for troop ships)
                 const troopsNeeded = designTroopShipTroopDeduction(design, componentConfigs);
                 if (troopsNeeded > 0 && troopsAvailable < troopsNeeded) {
                   // Held — not enough troops
                   stillInQueue.push(item);
                 } else {
                   completedNoPP.push(item);
                   if (troopsNeeded > 0) {
                     troopsAvailable -= troopsNeeded;
                   }
                 }
               } else {
                 stillInQueue.push(item);
               }
             }

             if (completedNoPP.length === 0) continue;

             // Detect repeat spawns: for each completed item, check if it was
             // immediately before a repeat marker in the original queue.
             const sortedOriginal = [...shipQueueNoPP].sort((a, b) => a.position - b.position);
             const spawnItems: { design_id: number; planet_id: number; insertIdx: number }[] = [];
             for (const comp of completedNoPP) {
               const compIdx = sortedOriginal.indexOf(comp);
               const nextItem = sortedOriginal[compIdx + 1];
               if (nextItem && nextItem.is_repeat) {
                 // Find where to insert: index of next item in stillInQueue
                 const insertIdx = stillInQueue.indexOf(nextItem);
                 spawnItems.push({
                   design_id: comp.design_id,
                   planet_id: comp.planet_id,
                   insertIdx: insertIdx >= 0 ? insertIdx : stillInQueue.length,
                 });
               }
             }

             // Insert spawns into stillInQueue before the repeat marker, in reverse order
             for (let si = spawnItems.length - 1; si >= 0; si--) {
               const sp = spawnItems[si];
               const spawnRow = {
                 id: -(si + 1),
                 design_id: sp.design_id,
                 planet_id: sp.planet_id,
                 position: sp.insertIdx,
                 production_points_invested: 0,
                 is_repeat: 0,
                 is_trade_goods: 0,
                 credits_allocated: 0,
               };
               stillInQueue.splice(sp.insertIdx, 0, spawnRow as any);
             }

             const starNoPP = stars.find((s) => s.id === starId) ?? stars[0];
             for (const item of completedNoPP) {
               await ShipBuildQueueRepo.deleteById(item.id);
               const design = item.design ?? allDesignsById.get(item.design_id);
               if (design) {
                 const hp = computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs);
                 await ShipsRepo.insert({
                   name: design.name,
                   owner_id: player.id,
                   design_id: design.id,
                   location_type: 'star',
                   location_id: starNoPP.id,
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
               }
             }

             // Insert spawned items and renumber all remaining
              const spawnDbItems: ShipBuildQueueItem[] = [];
              for (const sq of stillInQueue) {
                if (sq.id < 0) {
                  const idx = stillInQueue.indexOf(sq as any);
                  const inserted = await ShipBuildQueueRepo.enqueueRepeatSpawn(
                    sq.planet_id, sq.design_id, idx, sq.production_points_invested,
                  );
                  spawnDbItems.push(inserted);
                }
              }
              // Rebuild ordered ID array with spawned item DB IDs replacing placeholder negatives
              const orderedIds: number[] = [];
              let spawnIdx = 0;
              for (const sq of stillInQueue) {
                if (sq.id < 0) {
                  orderedIds.push(spawnDbItems[spawnIdx++].id);
                } else {
                  orderedIds.push(sq.id);
                }
              }
              await ShipBuildQueueRepo.setPositions(orderedIds);

              continue;
           }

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

          if (shipQueueItems.length === 0) continue;

           // Re-fetch queue after credits have been applied
           const queueAfterCredits = await ShipBuildQueueRepo.getByStar(starId, player.id);
           // Keep repeat items — advanceBuildQueue needs them to detect spawning.
           // Trade goods are handled separately above.
           const shipQueueAfterCredits = queueAfterCredits.filter((item) => !item.is_trade_goods);

           // Enrich queue items with design + cost (repeat items have no design, pass through)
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

          for (const updated of result.updated) {
            await ShipBuildQueueRepo.updateInvested(updated.id, updated.production_points_invested);
          }

          const updatedIds = new Set(result.updated.map((u) => u.id));
          const completedItems = shipQueueAfterCredits.filter((i) => !updatedIds.has(i.id));
          const completedIds = new Set(completedItems.map((i) => i.id));
          const starForShip = stars.find((s) => s.id === starId) ?? stars[0];
          for (const item of completedItems) {
            await ShipBuildQueueRepo.deleteById(item.id);
            const design = item.design ?? allDesignsById.get(item.design_id);
            if (design) {
              const hp = computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs);
              await ShipsRepo.insert({
                name: design.name,
                owner_id: player.id,
                design_id: design.id,
                location_type: 'star',
                location_id: starForShip.id,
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

              const effectiveColonyMult = (player.colony_multiplier ?? 1) * (techBonusesProd['colony_multiplier'] ?? 1);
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
                    didDeduct = true;
                  }
                  if (!didDeduct) break;
                }

                for (const pc of planetContributions) {
                  const existing = starPlanets.find((p) => p.id === pc.id);
                  if (existing && (existing.population ?? 0) !== pc.population) {
                    existing.population = pc.population;
                    await PlanetsRepo.updateColumn(pc.id, 'population', pc.population);
                  }
                }
              }

              const troopsToDeduct = designTroopShipTroopDeduction(design, componentConfigs);
              troopsAvailable -= troopsToDeduct;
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
                    didDeduct = true;
                  }
                  if (!didDeduct) break;
                }

                for (const pc of planetContributions) {
                  const existing = starPlanets.find((p) => p.id === pc.id);
                  if (existing && (existing.troops ?? 0) !== pc.troops) {
                    existing.troops = pc.troops;
                    await PlanetsRepo.updateColumn(pc.id, 'troops', pc.troops);
                  }
                }
              }
            }
          }

           // Create ships for inline repeat completions — these are entries in
           // result.completed that came from processRepeatSpawns (never existed
           // as DB queue items). Count them as the excess of result.completed
           // over completedItems.
          const inlineCompletedCount = Math.max(0, result.completed.length - completedItems.length);
          if (inlineCompletedCount > 0) {
            // Collect designs from result.completed to find which ones are inline.
            // completedItems accounts for completedItems.length entries from result.completed;
            // the remaining inlineCompletedCount entries are inline repeats.
            const completedDesignCount = new Map<number, number>();
            for (const item of completedItems) {
              completedDesignCount.set(item.design_id, (completedDesignCount.get(item.design_id) ?? 0) + 1);
            }
            for (const comp of result.completed) {
              const count = completedDesignCount.get(comp.design.id) ?? 0;
              completedDesignCount.set(comp.design.id, count + 1);
            }
            // Actually simpler: iterate result.completed and for each, either it maps
            // to a completedItems entry or it's an inline completion.
            // Since completedItems are the ones that had a DB row, the inline ones
            // are the extra. Just count per-design and create the excess.
            const resultDesignCount = new Map<number, number>();
            for (const comp of result.completed) {
              resultDesignCount.set(comp.design.id, (resultDesignCount.get(comp.design.id) ?? 0) + 1);
            }
            const queueDesignCount = new Map<number, number>();
            for (const item of completedItems) {
              queueDesignCount.set(item.design_id, (queueDesignCount.get(item.design_id) ?? 0) + 1);
            }
            for (const [designId, totalCount] of resultDesignCount) {
              const queueCount = queueDesignCount.get(designId) ?? 0;
              const inlineCount = totalCount - queueCount;
              if (inlineCount > 0) {
                const design = allDesignsById.get(designId);
                if (design) {
                  for (let k = 0; k < inlineCount; k++) {
                    const hp = computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs);
                    await ShipsRepo.insert({
                      name: design.name,
                      owner_id: player.id,
                      design_id: design.id,
                      location_type: 'star',
                      location_id: starForShip.id,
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

                    const effectiveColonyMult = (player.colony_multiplier ?? 1) * (techBonusesProd['colony_multiplier'] ?? 1);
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
                          didDeduct = true;
                        }
                        if (!didDeduct) break;
                      }
                      for (const pc of planetContributions) {
                        const existing = starPlanets.find((p) => p.id === pc.id);
                        if (existing && (existing.population ?? 0) !== pc.population) {
                          existing.population = pc.population;
                          await PlanetsRepo.updateColumn(pc.id, 'population', pc.population);
                        }
                      }
                    }

                    const troopsToDeduct = designTroopShipTroopDeduction(design, componentConfigs);
                    troopsAvailable -= troopsToDeduct;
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
                          didDeduct = true;
                        }
                        if (!didDeduct) break;
                      }
                      for (const pc of planetContributions) {
                        const existing = starPlanets.find((p) => p.id === pc.id);
                        if (existing && (existing.troops ?? 0) !== pc.troops) {
                          existing.troops = pc.troops;
                          await PlanetsRepo.updateColumn(pc.id, 'troops', pc.troops);
                        }
                      }
                    }
                  }
                }
              }
            }
          }

          if (completedIds.size > 0 && result.updated.length > 0) {
            // Update positions to their values from advanceBuildQueue (not renumbered).
            for (const item of result.updated) {
              await ShipBuildQueueRepo.updatePosition(item.id, item.position);
            }
          }

            // Insert repeat spawns into the DB at the correct position,
            // then bump all items at >= that position.
            if (result.repeatSpawns && result.repeatSpawns.length > 0) {
              for (const spawn of result.repeatSpawns) {
                await ShipBuildQueueRepo.enqueueRepeatSpawn(
                  spawn.planet_id, spawn.design_id, spawn.position, spawn.production_points_invested,
                );
                // Bump positions of items at spawn.position and beyond
                const updatedAfterSpawn = result.updated.map((u) => {
                  if (u.position >= spawn.position) {
                    return { ...u, position: u.position + 1 };
                  }
                  return u;
                });
                // Update bumped positions to their actual values.
                for (const item of updatedAfterSpawn) {
                  await ShipBuildQueueRepo.updatePosition(item.id, item.position);
                }
                // Update result.updated to reflect new positions for subsequent spawns
                for (const u of result.updated) {
                  if (u.position >= spawn.position) {
                    u.position++;
                  }
                }
              }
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
        const enriched = { ...battle, dbRowId: rowId ?? undefined };
        battlesWithRowId.push(enriched);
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
