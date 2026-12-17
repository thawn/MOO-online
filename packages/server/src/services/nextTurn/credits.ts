import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import { pool } from '../../db/connection.js';
import {
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeStarShipOutputs,
  computeEmergencyFunding,
  computeTradeIncome,
} from '@mooo/shared';
import type { TradeIncome } from '@mooo/shared';
import type { Player } from '@mooo/shared';
import type { SharedConfig, PlayerTechData } from './types.js';

/**
 * Process credits for all players: GDP and trade income, upkeep, emergency funding.
 */
export async function processCredits(
  players: Player[],
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>
): Promise<{
  playerPpConsumedForCredits: Map<number, Map<number, number>>;
  tradeIncome: TradeIncome;
  creditIncomeByPlayer: Map<number, number>;
}> {
  const allPlanets = await PlanetsRepo.getAll();
  const playerPpConsumedForCredits = new Map<number, Map<number, number>>();
  const creditIncomeByPlayer = new Map<number, number>();
  const tradePairs = (await TreatiesRepo.getAll())
    .filter((treaty) => treaty.treatyType === 'trade')
    .map(({ player1Id, player2Id }) => ({ player1Id, player2Id }));
  const techBonusesByPlayer = new Map(
    players.map((player) => [player.id, playerTechData.get(player.id)!.techBonuses])
  );
  const tradeIncome = computeTradeIncome(
    allPlanets,
    players,
    sharedConfig.stars,
    tradePairs,
    sharedConfig.planetSpecials,
    techBonusesByPlayer
  );

  for (const player of players) {
    const techBonusesCr = playerTechData.get(player.id)!.techBonuses;

    // Generate credits from GDP
    const planets = await PlanetsRepo.getByOwner(player.id);
    const creditIncome = computeTotalCreditGeneration(
      planets,
      player,
      sharedConfig.planetSpecials,
      techBonusesCr
    );
    creditIncomeByPlayer.set(player.id, creditIncome);
    const totalIncome = creditIncome + (tradeIncome.byPlayer.get(player.id) ?? 0);

    // Compute total upkeep for this player's ships
    const playerShips = await ShipsRepo.getByOwner(player.id);
    const ownedPlanetIds = new Set(planets.map((p) => p.id));
    const ownedStarIds = new Set(planets.map((p) => p.star_id));
    const opponentStarIds = new Set<number>(
      allPlanets
        .filter((p) => p.owner_id !== null && p.owner_id !== player.id)
        .map((p) => p.star_id)
    );
    const shipsWithDesign = playerShips.map((s) => ({
      ...s,
      design: sharedConfig.allDesignsById.get(s.design_id),
    }));
    const upkeepCost = computeTotalUpkeep(
      shipsWithDesign as Array<
        import('@mooo/shared').Ship & { design?: import('@mooo/shared').ShipDesign }
      >,
      ownedPlanetIds,
      ownedStarIds,
      opponentStarIds,
      sharedConfig.hullConfigs,
      sharedConfig.componentConfigs
    );

    // Apply credits: add income, subtract upkeep
    const netCredits = totalIncome - upkeepCost;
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
        sharedConfig.planetSpecials
      );
      const { creditsGenerated, starPpConsumed } = computeEmergencyFunding(shortfall, starOutputs);

      if (creditsGenerated > 0) {
        await pool.execute('UPDATE players SET credits = credits + ? WHERE id = ?', [
          creditsGenerated,
          player.id,
        ]);
      }

      playerPpConsumedForCredits.set(player.id, starPpConsumed);
    }
  }

  return { playerPpConsumedForCredits, tradeIncome, creditIncomeByPlayer };
}
