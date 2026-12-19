import {
  canIntercept,
  isWithinInterceptRange,
  resolveInterception,
  treatyAllowsCombat,
} from '@mooo/shared';
import type { InterceptResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { breakTreatyWithOpponent } from './treatyEnforcement.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { recordExplorationForPlayer } from './exploration.js';
import { enrichShips, loadShipViewContext } from './shipView.js';
import { fail, ok } from './types.js';
import type { ServiceResult } from './types.js';

export async function interceptShip(
  currentPlayer: number,
  shipId: number,
  targetShipId: number,
  ignoreTreaty?: boolean
): Promise<ServiceResult<{ battle: InterceptResponse['battle'] }>> {
  const [config, view] = await Promise.all([loadConfigSnapshot(), loadShipViewContext()]);
  const stars = [...view.starsById.values()];
  const starsById = view.starsById;
  const interceptor = view.ships.find((s) => s.id === shipId);
  const target = view.ships.find((s) => s.id === targetShipId);

  if (!interceptor) return fail(400, 'Interceptor ship not found');
  if (!target) return fail(400, 'Target ship not found');
  if (interceptor.owner_id !== currentPlayer)
    return fail(403, 'You do not own the interceptor ship');
  if (target.owner_id === currentPlayer) return fail(400, 'Cannot intercept your own ships');
  if (interceptor.fleet_id != null && target.fleet_id === interceptor.fleet_id) {
    return fail(400, 'Cannot intercept your own fleet');
  }
  if (target.location_type !== 'transit') return fail(400, 'Target is not in FTL transit');

  const playerTechs = await PlayerTechsRepo.getPlayerTechs(currentPlayer);
  const interceptTech = config.allTechs.find((t) => t.name === 'FTL Interception');
  if (!interceptTech || !playerTechs.includes(interceptTech.id)) {
    return fail(403, 'FTL Interception technology not researched');
  }

  const [interceptorWithDesign] = enrichShips([interceptor], view.designsById, view.planetsById);
  if (!canIntercept(interceptorWithDesign, config.componentConfigs)) {
    return fail(400, 'Interceptor ship must have FTL drive and weapons');
  }

  const player = await PlayersRepo.getById(currentPlayer);
  if (!player) return fail(400, 'Player not found');

  if (
    !isWithinInterceptRange(
      interceptorWithDesign,
      target,
      stars,
      player.detection_range,
      player.ship_detection_range
    )
  ) {
    return fail(400, 'Target ship is out of interception range');
  }

  const targetPlayer = await PlayersRepo.getById(target.owner_id);
  const treaty = await TreatiesRepo.getPlayerTreaty(currentPlayer, target.owner_id);
  if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
    if (!ignoreTreaty) {
      return fail(
        403,
        'Cannot intercept while a non-aggression pact is active with the target ship owner. ' +
          'Authorize the action to break the pact.'
      );
    }
    await breakTreatyWithOpponent(currentPlayer, target.owner_id);
  }

  const result = resolveInterception(
    interceptorWithDesign,
    target,
    config.componentConfigs,
    starsById,
    targetPlayer?.name ?? 'Unknown',
    player.name,
    currentPlayer
  );

  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    await ShipsRepo.update(result.interceptorShip);
    await ShipsRepo.update(result.targetShip);

    const atkAlive = result.battleResult.attackerSurvivors.some((s) => s.hp > 0);
    const defAlive = result.battleResult.defenderSurvivors.some((s) => s.hp > 0);

    if (atkAlive) {
      const survHp = result.battleResult.attackerSurvivors.find((s) => s.hp > 0);
      if (survHp) await ShipsRepo.updateColumn(interceptor.id, 'hp', survHp.hp);
    } else {
      await ShipsRepo.deleteById(interceptor.id);
    }

    if (defAlive) {
      const survHp = result.battleResult.defenderSurvivors.find((s) => s.hp > 0);
      if (survHp) await ShipsRepo.updateColumn(target.id, 'hp', survHp.hp);
    } else {
      await ShipsRepo.deleteById(target.id);
    }
  });

  await recordExplorationForPlayer(currentPlayer);
  return ok({ battle: result.battleResult });
}
