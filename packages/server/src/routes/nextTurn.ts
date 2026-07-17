import type { FastifyInstance } from 'fastify';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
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
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { applyAiActions } from '../ai/applier.js';
import { resolveStrategy } from '../ai/strategies.js';
import type { AiGameState } from '@mooo/ai';
import {
  applyTurnForPlayer,
  advanceBuildQueue,
  advanceFTLShip,
  computeShipHP,
  computeShipCost,
  designColonyShipPopDeduction,
  designTroopShipTroopDeduction,
  designHasFTL,
  calculatePlanetStats,
  calculateResearchOutput,
  calculateTroopCap,
  computeTechBonuses,
  computeVisibleShips,
  canDetectStar,
  computeVisibleTechIds,
  TECH_CATEGORIES,
  CATEGORY_CONFIG,
  processCategoryLevelCompletion,
  applyShipRepairs,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeEmergencyFunding,
  computeStarShipOutputs,
  computeTradeGoodsPP,
  SHIP_UPKEEP_CONFIG,
} from '@mooo/shared';
import type { TechCategory, CompletedTechInfo, Star as StarType } from '@mooo/shared';
import { combatStandingPenalty, jointAttackBonus, passiveDecay } from '@mooo/shared';
import { buildGameStateResponse } from './gameStateHelper.js';
import { resolveSpaceCombat } from '../services/spaceCombat.js';
import { resolveInvasion, resolveOrphanCleanup } from '../services/invasion.js';
import type { BattleResult, GroundBattleResult, BattleReport } from '@mooo/shared';
import { pool } from '../db/connection.js';
import { computeWarState } from '@mooo/ai';

/** Returns designs from `completed` that are inline repeat completions —
 * i.e., their count in `completed` exceeds their count in `completedQueueItems`. */
function computeInlineCompletedDesigns(
  completed: Array<{ design: import('@mooo/shared').ShipDesign; position: number }>,
  completedQueueItems: ShipBuildQueueItem[]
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
  planetContributions: Array<{
    id: number;
    population: number;
    troops: number;
    contribution: number;
  }>,
  onTroopsDeducted: (amount: number) => void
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
    dispatched_this_turn: 0,
    is_blockading: false,
    fleet_id: null,
  });

  const popToDeduct = designColonyShipPopDeduction(design, componentConfigs, effectiveColonyMult);
  if (popToDeduct > 0) {
    let remPop = popToDeduct;
    while (remPop > 0 && planetContributions.some((p) => p.population > 0)) {
      const activeTotal = planetContributions.reduce(
        (s, p) => s + (p.population > 0 ? p.contribution : 0),
        0
      );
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
      const activeTotal = planetContributions.reduce((s, p) => s + Math.max(0, p.troops), 0);
      if (activeTotal <= 0) break;
      let didDeduct = false;
      for (const pc of planetContributions) {
        if (pc.troops <= 0 || remT <= 0) continue;
        const share = (Math.max(0, pc.troops) / activeTotal) * remT;
        const deducted = Math.min(share, pc.troops);
        if (deducted < Number.EPSILON) continue;
        pc.troops = Math.max(0, pc.troops - deducted);
        remT = Math.max(0, remT - deducted);
        await PlanetsRepo.updateColumn(pc.id, 'troops', pc.troops);
        didDeduct = true;
      }
      if (!didDeduct) break;
    }
    if (remT <= 0) {
      onTroopsDeducted(troopsToDeduct);
    }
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
      planetEnvironments.map((e) => [e.environment, e.population_factor])
    );
    const allTechs = await TechRepo.getAll();

    // Precompute tech bonuses for each player (reused across planet turn, research, credits, ship production, combat)
    const playerTechBonuses = new Map<number, Record<string, number>>();
    const playerTechIds = new Map<number, number[]>();
    await Promise.all(
      players.map(async (p) => {
        const techIds = await PlayerTechsRepo.getPlayerTechs(p.id);
        playerTechIds.set(p.id, techIds);
        const researched = allTechs.filter((t) => techIds.includes(t.id));
        playerTechBonuses.set(p.id, computeTechBonuses(researched));
      })
    );

    const [hullConfigs, componentConfigs, starTypes] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
      GameConfigRepo.getStarTypeConfigs(),
    ]);

    const stars = await StarsRepo.getAll();
    const starsById = new Map(stars.map((s) => [s.id, s]));

    // Clear dispatched_this_turn flags — ships dispatched last turn can no longer be cancelled
    await ShipsRepo.clearDispatchedFlags();

    // ── 0. Run AI for non-current (opponent) players ─────────────────────────
    const aiPlayers = players.filter((p) => p.id !== currentPlayer);

    // Load previous battle results before clearing for AI war state computation
    const prevBattlesByOwnerId = new Map<number, BattleReport[]>();
    for (const aiPlayer of aiPlayers) {
      const rows = await BattleResultsRepo.getForPlayer(aiPlayer.id);
      prevBattlesByOwnerId.set(
        aiPlayer.id,
        rows.map((r) => JSON.parse(r.json_blob) as BattleReport)
      );
    }

    // Clear old battle results so only battles from this turn appear
    await BattleResultsRepo.clearAll();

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

      const [aiDesigns, aiResearchIds, aiHullSizes, aiComponents, aiCurrentLevels, aiProgress] =
        await Promise.all([
          ShipDesignsRepo.getForPlayer(aiPlayer.id),
          PlayerTechsRepo.getPlayerTechs(aiPlayer.id),
          GameConfigRepo.getHullSizes(),
          GameConfigRepo.getShipComponents(),
          PlayerResearchAllocationRepo.getCurrentTechLevels(aiPlayer.id),
          PlayerResearchAllocationRepo.getPlayerProgress(aiPlayer.id),
        ]);
      const aiAllocation = await PlayerResearchAllocationRepo.getPlayerAllocation(aiPlayer.id);
      const aiPlayerTechs = playerTechIds.get(aiPlayer.id) ?? aiResearchIds;
      const aiTechBonuses =
        playerTechBonuses.get(aiPlayer.id) ??
        computeTechBonuses(allTechs.filter((t) => aiPlayerTechs.includes(t.id)));
      let aiResearchPerTurn = 0;
      for (const p of aiPlanets) {
        const _stats = calculatePlanetStats(p, aiPlayer, planetSpecials, aiTechBonuses);
        aiResearchPerTurn += calculateResearchOutput(p, aiPlayer, planetSpecials, aiTechBonuses);
      }

      // Build max levels per category from researched techs
      const aiMaxLevels = { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 };
      for (const techId of aiPlayerTechs) {
        const t = allTechs.find((x) => x.id === techId);
        if (t) {
          aiMaxLevels[t.category] = Math.max(aiMaxLevels[t.category], t.level);
        }
      }

      const visibleIds = computeVisibleTechIds(allTechs, aiMaxLevels);
      const visibleTechList = allTechs.filter((t) => visibleIds.has(t.id));

      // Build category techs grouped by level
      const aiCategoryTechs: Record<
        string,
        Array<{ level: number; cost: number; techs: typeof allTechs }>
      > = {};
      for (const cat of ['industry', 'research', 'defense', 'planetology', 'propulsion']) {
        const catTechs = visibleTechList.filter((t) => t.category === cat);
        const levels = Array.from(new Set(catTechs.map((t) => t.level))).sort((a, b) => a - b);
        aiCategoryTechs[cat] = levels.map((lvl) => {
          const lvlTechs = catTechs.filter((t) => t.level === lvl);
          return { level: lvl, cost: lvlTechs.reduce((s, t) => s + t.cost, 0), techs: lvlTechs };
        });
      }

      const aiBuildQueues: AiGameState['shipBuildQueues'] = {};
      const aiOwnedStarIds = [...new Set(aiPlanets.map((p) => p.star_id))];
      for (const starId of aiOwnedStarIds) {
        const items = await ShipBuildQueueRepo.getByStar(starId, aiPlayer.id);
        if (items.length > 0) {
          aiBuildQueues[String(starId)] = items;
        }
      }

      const aiBattleResults = prevBattlesByOwnerId.get(aiPlayer.id) ?? [];

      const lastTurnPlanetsLost = (() => {
        const lostPlanetIds = new Set<number>();
        for (const battle of aiBattleResults) {
          if ('battleType' in battle && battle.battleType === 'ground') {
            if (battle.defenderOwnerId === aiPlayer.id && battle.attackerWon) {
              lostPlanetIds.add(battle.planetId);
            }
          }
        }
        return lostPlanetIds.size;
      })();

      const aiWarState = computeWarState(
        aiBattleResults.filter(
          (b) => !('battleType' in b) || b.battleType !== 'ground'
        ) as BattleResult[],
        aiPlayer.war_threshold_pp,
        aiPlayer.aggression_factor,
        lastTurnPlanetsLost
      );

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
          const designsById = new Map(
            allShips.map((s) => [s.id, aiDesigns.find((d) => d.id === s.design_id)])
          );
          const allPlanetsById = new Map(allPlanets.map((p) => [p.id, p]));
          const enrichedAll = allShips.map((s) => ({
            ...s,
            design: designsById.get(s.id),
            star_id:
              s.location_type === 'planet'
                ? (allPlanetsById.get(s.location_id)?.star_id ?? null)
                : s.location_type === 'star'
                  ? s.location_id
                  : null,
          }));
          const vis = computeVisibleShips(
            aiPlayer.id,
            enrichedAll,
            aiPlanets,
            allPlanets,
            stars,
            aiPlayer.detection_range,
            aiPlayer.ship_detection_range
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
          currentLevels: aiCurrentLevels,
          maxLevels: aiMaxLevels,
          researchedTechIds: aiPlayerTechs,
          visibleTechs: visibleTechList,
          categoryTechs: aiCategoryTechs,
          completedTechs: [],
        },
        shipDesigns: aiDesigns,
        shipBuildQueues: aiBuildQueues,
        hullSizes: aiHullSizes,
        shipComponents: aiComponents,
        planetSpecials,
        starTypes,
        warState: aiWarState,
        battleResults: aiBattleResults as any,
        lastTurnPlanetsLost,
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
      const techBonuses = playerTechBonuses.get(player.id)!;

      const planets = await PlanetsRepo.getByOwner(player.id);
      const terraformingParams = {
        terraformLevel: player.terraform_level,
        populationFactors: popFactorMap,
        sizePopulation: 0,
        terraformProgress: 0,
        terraformCount: 0,
      };
      const { planets: updatedPlanets, production } = applyTurnForPlayer(
        planets,
        player,
        planetSpecials,
        techBonuses,
        terraformingParams,
        starsById,
        { skipTroopCap: true }
      );
      await PlanetsRepo.updateMany(updatedPlanets);

      // Persist research points & process tech level completion (non-deterministic)
      if (production.research > 0) {
        const researchBonus = techBonuses['research'] ?? 1;
        const effectiveResearch = production.research * researchBonus;

        await pool.execute(
          'UPDATE players SET research_points = research_points + ? WHERE id = ?',
          [effectiveResearch, player.id]
        );

        await PlayerResearchAllocationRepo.ensureExists(player.id);
        const currentLevels = await PlayerResearchAllocationRepo.getCurrentTechLevels(player.id);
        const allocation = await PlayerResearchAllocationRepo.getPlayerAllocation(player.id);
        const progress = await PlayerResearchAllocationRepo.getPlayerProgress(player.id);
        const completedTechs: CompletedTechInfo[] = [];
        const cats = TECH_CATEGORIES as TechCategory[];

        for (const cat of cats) {
          const targetLevel = currentLevels[cat];
          if (!targetLevel) continue;

          const levelTechs = await TechRepo.getByCategoryAndLevel(cat, targetLevel);
          if (levelTechs.length === 0) continue;

          const levelCost = Math.min(...levelTechs.map((t) => t.cost));
          const catPct = allocation[cat];
          const sigmaFraction = player.research_chance ?? 0.1;
          const result = processCategoryLevelCompletion(
            levelTechs,
            targetLevel,
            levelCost,
            progress[cat],
            effectiveResearch,
            catPct,
            sigmaFraction
          );

          if (result.completed) {
            completedTechs.push({
              names: result.completedTechNames,
              level: targetLevel,
              category: cat,
              lucky: result.completionChance < 0.05,
            });

            if (result.setUpdates) {
              for (const [col, val] of Object.entries(result.setUpdates)) {
                await pool.execute(`UPDATE players SET ${col} = ? WHERE id = ?`, [
                  val as string,
                  player.id,
                ]);
              }
            }

            for (const append of result.appendUpdates) {
              await pool.execute(
                `UPDATE players SET ${append.column} = JSON_ARRAY_APPEND(${append.column}, '$', ?) WHERE id = ?`,
                [append.value, player.id]
              );
            }

            await PlayerTechsRepo.addTechsForLevel(player.id, levelTechs);

            const cfg = CATEGORY_CONFIG[cat];
            await pool.execute(
              `UPDATE player_research_allocation SET ${cfg.currentKey} = 0 WHERE player_id = ?`,
              [player.id]
            );

            // Auto-select next level if available
            const maxAvailable = await TechRepo.getMaxLevelsByCategory();
            const catMax = maxAvailable[cat] ?? 0;
            if (targetLevel < catMax) {
              await pool.execute(
                `UPDATE player_research_allocation SET ${cfg.currentKey} = ? WHERE player_id = ?`,
                [targetLevel + 1, player.id]
              );
            }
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

    const allPlanetsForUpkeep = await PlanetsRepo.getAll();

    for (const player of players) {
      const techBonusesCr = playerTechBonuses.get(player.id)!;

      // Generate credits from GDP
      const planets = await PlanetsRepo.getByOwner(player.id);
      const creditIncome = computeTotalCreditGeneration(
        planets,
        player,
        planetSpecials,
        techBonusesCr
      );

      // Compute total upkeep for this player's ships
      const playerShips = await ShipsRepo.getByOwner(player.id);
      const ownedPlanetIds = new Set(planets.map((p) => p.id));
      const ownedStarIds = new Set(planets.map((p) => p.star_id));
      const opponentStarIds = new Set<number>(
        allPlanetsForUpkeep
          .filter((p) => p.owner_id !== null && p.owner_id !== player.id)
          .map((p) => p.star_id)
      );
      const shipsWithDesign = playerShips.map((s) => ({
        ...s,
        design: allDesignsById.get(s.design_id),
      }));
      const upkeepCost = computeTotalUpkeep(
        shipsWithDesign as Array<
          import('@mooo/shared').Ship & { design?: import('@mooo/shared').ShipDesign }
        >,
        ownedPlanetIds,
        ownedStarIds,
        opponentStarIds,
        hullConfigs,
        componentConfigs
      );

      // Apply credits: add income, subtract upkeep
      const netCredits = creditIncome - upkeepCost;
      await pool.execute('UPDATE players SET credits = credits + ? WHERE id = ?', [
        netCredits,
        player.id,
      ]);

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
        const starOutputs = computeStarShipOutputs(
          planetsByStar,
          player,
          techBonusesCr,
          planetSpecials
        );
        const { creditsGenerated, starPpConsumed } = computeEmergencyFunding(
          shortfall,
          starOutputs
        );

        if (creditsGenerated > 0) {
          await pool.execute('UPDATE players SET credits = credits + ? WHERE id = ?', [
            creditsGenerated,
            player.id,
          ]);
        }

        // Store per-star PP consumption so the ship production loop can deduct it.
        playerPpConsumedForCredits.set(player.id, starPpConsumed);
      }
    }

    // ── 2. Ship production: advance build queues ─────────────────────────────

    for (const player of players) {
      const techBonusesProd = playerTechBonuses.get(player.id)!;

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
        const planetContributions: Array<{
          id: number;
          population: number;
          troops: number;
          contribution: number;
        }> = [];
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
            await ShipBuildQueueRepo.updateInvested(
              item.id,
              item.production_points_invested + ppFromCredits
            );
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
            .filter(
              (s) =>
                s.hp < s.max_hp &&
                s.design_id &&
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
            const repairResult = applyShipRepairs(
              damagedShips,
              remainingPoints,
              hullConfigs,
              componentConfigs
            );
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
              await ShipBuildQueueRepo.updateInvested(
                tg.id,
                tg.production_points_invested + ppConsumed
              );
            }
          }
          remainingPoints -= tgResult.totalPpConsumed;
          await pool.execute('UPDATE players SET credits = credits + ? WHERE id = ?', [
            tgResult.creditsGenerated,
            player.id,
          ]);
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
            total_cost:
              item.total_cost ??
              computeShipCost(design.hull_size, design.components, hullConfigs, componentConfigs),
          };
        });

        // Track remaining troops for canComplete callback
        let troopsAvailable = planetContributions.reduce((s, p) => s + p.troops, 0);

        const result = advanceBuildQueue(
          enriched,
          remainingPoints,
          hullConfigs,
          componentConfigs,
          (item) => {
            const design = item.design!;
            const troopsNeeded = designTroopShipTroopDeduction(design, componentConfigs);
            if (troopsNeeded > 0 && troopsAvailable < troopsNeeded) {
              return false;
            }
            troopsAvailable -= troopsNeeded;
            return true;
          }
        );

        // Separate real items from synthetic spawn items (negative id)
        const realUpdated = result.updated.filter((u) => u.id > 0);
        const syntheticSpawns = result.updated.filter((u) => u.id < 0);

        // Update production_points_invested for real items
        for (const updated of realUpdated) {
          await ShipBuildQueueRepo.updateInvested(updated.id, updated.production_points_invested);
        }

        // Identify completed items: real queue items missing from updated
        const updatedRealIds = new Set(realUpdated.map((u) => u.id));
        const completedQueueItems = shipQueueAfterCredits.filter(
          (item) => !updatedRealIds.has(item.id)
        );

        // Identify inline repeat completions: designs in result.completed
        // whose count exceeds their count in completedQueueItems.
        const inlineCompletedDesigns = computeInlineCompletedDesigns(
          result.completed,
          completedQueueItems
        );

        const starForShip = stars.find((s) => s.id === starId) ?? stars[0];
        const effectiveColonyMult =
          (player.colony_multiplier ?? 1) * (techBonusesProd['colony_multiplier'] ?? 1);

        const originStar = starsById.get(starId);

        const dispatchTarget = originStar?.deployment_target_star_id ?? null;

        const shouldDispatch = dispatchTarget != null && dispatchTarget !== starId;

        // Create ships for completed queue items
        // (troop reservation already happened during advanceBuildQueue's canComplete callback)
        for (const item of completedQueueItems) {
          await ShipBuildQueueRepo.deleteById(item.id);
          const design = item.design ?? allDesignsById.get(item.design_id);
          if (design) {
            const isDispatched = shouldDispatch && designHasFTL(design);

            if (isDispatched) {
              await ShipsRepo.insert({
                name: design.name,
                owner_id: player.id,
                design_id: design.id,
                location_type: 'transit',
                location_id: starId,
                dest_star_id: dispatchTarget,
                transit_progress: 0,
                origin_x: null,
                origin_y: null,
                hp: computeShipHP(
                  design.hull_size,
                  design.components,
                  hullConfigs,
                  componentConfigs
                ),
                max_hp: computeShipHP(
                  design.hull_size,
                  design.components,
                  hullConfigs,
                  componentConfigs
                ),
                is_retreating: false,
                dispatched_this_turn: 1,
                is_blockading: false,
                fleet_id: null,
              });
            } else {
              await createCompletedShip(
                design,
                player,
                starForShip,
                componentConfigs,
                hullConfigs,
                techBonusesProd,
                effectiveColonyMult,
                planetContributions,
                () => {}
              );
            }
          }
        }

        // Create ships for inline repeat completions
        for (const design of inlineCompletedDesigns) {
          if (shouldDispatch && designHasFTL(design)) {
            await ShipsRepo.insert({
              name: design.name,
              owner_id: player.id,
              design_id: design.id,
              location_type: 'transit',
              location_id: starId,
              dest_star_id: dispatchTarget,
              transit_progress: 0,
              origin_x: null,
              origin_y: null,
              hp: computeShipHP(design.hull_size, design.components, hullConfigs, componentConfigs),
              max_hp: computeShipHP(
                design.hull_size,
                design.components,
                hullConfigs,
                componentConfigs
              ),
              is_retreating: false,
              dispatched_this_turn: 1,
              is_blockading: false,
              fleet_id: null,
            });
          } else {
            await createCompletedShip(
              design,
              player,
              starForShip,
              componentConfigs,
              hullConfigs,
              techBonusesProd,
              effectiveColonyMult,
              planetContributions,
              () => {}
            );
          }
        }

        // Persist synthetic spawns, then update positions to account for new DB rows
        if (syntheticSpawns.length > 0) {
          const dbIds: number[] = [];
          for (const spawn of syntheticSpawns) {
            const inserted = await ShipBuildQueueRepo.enqueueRepeatSpawn(
              spawn.planet_id,
              spawn.design_id,
              spawn.position,
              spawn.production_points_invested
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

      // ── 2c. Cap troops after ship production ───────────────────────────────
      // Troops were left uncapped by applyTurnForPlayer so ship production
      // could consume excess. Now apply the cap to discard remaining surplus.
      // Re-read from DB because advanceBuildQueue deduces troops during completion.
      const postProductionPlanets = await PlanetsRepo.getByOwner(player.id);
      const cappedPlanets = postProductionPlanets.map((p) => ({
        ...p,
        troops: Math.min(calculateTroopCap(p, player), p.troops ?? 0),
      }));
      await PlanetsRepo.updateMany(cappedPlanets);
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
      if (
        updated.location_id !== ship.location_id ||
        updated.location_type !== ship.location_type ||
        updated.transit_progress !== ship.transit_progress
      ) {
        await ShipsRepo.update(updated);
      }
    }

    // Clear is_blockading for any ship that ended up in transit (safety cleanup)
    await ShipsRepo.clearBlockadingForTransit();
    await StarsRepo.clearAllDefendOnly();

    // ── 4. Space combat ──────────────────────────────────────────────────────
    const shipsAfterMovement = await ShipsRepo.getAll();
    const allPlanets = await PlanetsRepo.getAll();
    const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
    const allBattles: (BattleResult | GroundBattleResult)[] = [];

    const spaceBattles = await resolveSpaceCombat(
      shipsAfterMovement,
      allPlanets,
      stars,
      starsById,
      players,
      componentConfigs,
      hullConfigs,
      allDesignsById,
      playerTechIds
    );
    allBattles.push(...spaceBattles);

    // ── 5. Invasion + orphan cleanup ─────────────────────────────────────────
    const groundBattles = await resolveInvasion(
      allPlanets,
      players,
      playersById,
      stars,
      starsById,
      allDesignsById,
      componentConfigs,
      playerTechBonuses
    );
    allBattles.push(...groundBattles);

    const orphanBattles = await resolveOrphanCleanup(
      allPlanets,
      stars,
      allDesignsById,
      componentConfigs,
      players
    );
    for (const battle of orphanBattles) {
      const existing = allBattles.find(
        (b) => !('battleType' in b) && (b as BattleResult).star_id === battle.star_id
      );
      if (existing) {
        const ext = existing as BattleResult;
        const mergedSurrendered = [
          ...(ext.surrenderedShips ?? []),
          ...(battle.surrenderedShips ?? []),
        ];
        ext.surrenderedShips = mergedSurrendered.length > 0 ? mergedSurrendered : undefined;
        const mergedDestroyed = [
          ...(ext.destroyedUnarmedShips ?? []),
          ...(battle.destroyedUnarmedShips ?? []),
        ];
        ext.destroyedUnarmedShips = mergedDestroyed.length > 0 ? mergedDestroyed : undefined;
      } else {
        allBattles.push(battle);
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
      return (
        sb.rounds.length > 0 ||
        (sb.surrenderedShips != null && sb.surrenderedShips.length > 0) ||
        (sb.destroyedUnarmedShips != null && sb.destroyedUnarmedShips.length > 0) ||
        sb.attackerSurvivors.length > 0 ||
        sb.defenderSurvivors.length > 0
      );
    });

    const battlesWithRowId: typeof allBattles = [];
    const currentPlayerObj = players.find((p) => p.id === currentPlayer);
    const turnNumber = currentPlayerObj?.turn ?? 1;
    if (filteredBattles.length > 0) {
      const jsonStr = JSON.stringify;
      for (let i = 0; i < filteredBattles.length; i++) {
        const battle = filteredBattles[i];
        const atkId = await BattleResultsRepo.insert(
          turnNumber,
          battle.attackerOwnerId,
          jsonStr(battle)
        );
        const defId = await BattleResultsRepo.insert(
          turnNumber,
          battle.defenderOwnerId,
          jsonStr(battle)
        );
        const rowId =
          battle.attackerOwnerId === currentPlayer
            ? atkId
            : battle.defenderOwnerId === currentPlayer
              ? defId
              : null;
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
            const ownShipsForObserver = shipsAfterMovement.filter(
              (s) => s.owner_id === currentPlayer
            );

            const visibility = canDetectStar(
              currentPlayer,
              targetStar as StarType,
              ownedPlanetsForObserver,
              ownShipsForObserver,
              stars,
              allPlanets,
              observerPlayer.detection_range,
              observerPlayer.ship_detection_range
            );

            if (visibility !== 'none') {
              const partial = visibility === 'spotted';
              const observedBattle = {
                ...battle,
                observed: true,
                partialObservation: partial,
              } as typeof battle & { observed: boolean; partialObservation: boolean };

              const obsId = await BattleResultsRepo.insert(
                turnNumber,
                currentPlayer,
                jsonStr(battle)
              );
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

    // ── 6. Persist diplomatic states ────────────────────────────────────────
    // Find all player pairs that had combat this turn (both space and ground)
    const combatPairsByPlayer = new Map<number, Set<number>>();
    for (const battle of allBattles) {
      const atkId = battle.attackerOwnerId;
      const defId = battle.defenderOwnerId;
      if (atkId === 0 || defId === 0) continue;

      // Track pairs for both participants
      if (!combatPairsByPlayer.has(atkId)) combatPairsByPlayer.set(atkId, new Set());
      if (!combatPairsByPlayer.has(defId)) combatPairsByPlayer.set(defId, new Set());
      combatPairsByPlayer.get(atkId)!.add(defId);
      combatPairsByPlayer.get(defId)!.add(atkId);
    }

    // ── 6a. Apply standing modifiers ─────────────────────────────────────────
    // Passive decay for all players
    for (const player of players) {
      const diploEntries = await DiplomaticStatesRepo.getAllWithStale(player.id);
      for (const [oppId, entry] of diploEntries) {
        const decayed = passiveDecay(entry.standing);
        if (decayed !== entry.standing) {
          await DiplomaticStatesRepo.modifyStanding(player.id, oppId, decayed - entry.standing);
        }
      }
    }

    // Combat penalties — reduce standing for combat pairs
    for (const battle of allBattles) {
      const atkId = battle.attackerOwnerId;
      const defId = battle.defenderOwnerId;
      if (atkId === 0 || defId === 0) continue;

      const penalty =
        'battleType' in battle && battle.battleType === 'ground' ? 8 : combatStandingPenalty(0, 0);
      await DiplomaticStatesRepo.modifyStanding(atkId, defId, -penalty);
      await DiplomaticStatesRepo.modifyStanding(defId, atkId, -penalty);

      // Joint attack bonus — third parties at war with defender gain standing with attacker
      for (const thirdParty of players) {
        if (thirdParty.id === atkId || thirdParty.id === defId) continue;
        const thirdStandingWithDef = await DiplomaticStatesRepo.getStanding(thirdParty.id, defId);
        if (thirdStandingWithDef < -30) {
          await DiplomaticStatesRepo.modifyStanding(thirdParty.id, atkId, jointAttackBonus());
        }
      }
    }

    // Increment stale_turns for all players, then update combat pairs
    const turnNumberAfter = (currentPlayerObj?.turn ?? 1) + 1;
    for (const player of players) {
      await DiplomaticStatesRepo.incrementStale(player.id);

      // For pairs with combat this turn, reset stale to 0 and set state to 'war'
      const combatPairs = combatPairsByPlayer.get(player.id);
      if (combatPairs) {
        for (const opponentId of combatPairs) {
          await DiplomaticStatesRepo.set(player.id, opponentId, 'war', turnNumberAfter, 0);
        }
      }
    }

    // ── 6b. Persist detection-based diplomatic contact ────────────────────────
    // For each player, find enemy ships within detection/spotted range.
    // Create a 'peace' diplomatic record if none exists (does not overwrite combat).
    const allShipDesigns = await ShipDesignsRepo.getAll();
    const designsById = new Map(allShipDesigns.map((d) => [d.id, d]));
    const shipsWithDesign = shipsAfterMovement.map((ship) => ({
      ...ship,
      design: designsById.get(ship.design_id),
      star_id:
        ship.location_type === 'planet'
          ? (planetsById.get(ship.location_id)?.star_id ?? null)
          : ship.location_type === 'star'
            ? ship.location_id
            : null,
    }));
    for (const player of players) {
      const ownedPlanets = allPlanets.filter((p) => p.owner_id === player.id);
      const vis = computeVisibleShips(
        player.id,
        shipsWithDesign,
        ownedPlanets,
        allPlanets,
        stars,
        player.detection_range,
        player.ship_detection_range
      );
      const detectedOpponentIds = new Set<number>();
      for (const ship of vis.detected) {
        if (ship.owner_id !== player.id) detectedOpponentIds.add(ship.owner_id);
      }
      for (const ship of vis.spotted) {
        if (ship.owner_id !== player.id) detectedOpponentIds.add(ship.owner_id);
      }
      // Skip any pair that already has a combat record this turn
      const combatPairs = combatPairsByPlayer.get(player.id);
      for (const opponentId of detectedOpponentIds) {
        if (combatPairs?.has(opponentId)) continue;
        await DiplomaticStatesRepo.createIfNotExists(player.id, opponentId, turnNumberAfter);
      }
    }

    // Increment turn counter for all players
    await pool.execute('UPDATE players SET turn = turn + 1');

    const { checkVictory } = await import('../services/checkVictory.js');
    const victory = await checkVictory();
    const data = await buildGameStateResponse(
      currentPlayer,
      playerCompletedTechs,
      battlesWithRowId,
      {
        gameOver: victory.gameOver,
        winner:
          victory.winnerId !== null ? { id: victory.winnerId, name: victory.winnerName! } : null,
      }
    );
    return reply.send(data);
  });
}
