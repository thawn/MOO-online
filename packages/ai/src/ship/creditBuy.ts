import { computeCreditsCostForDesign, computeCreditsNeededForQueueItem } from '@mooo/shared';
import type { AiGameState, AllocateCreditsAction, BuildShipAction } from '../types.js';
import type { ShipComponent } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';
import { isScoutDesign, isTroopTransportDesign, isWarshipDesign } from '../helpers.js';

interface CreditCandidate {
  priority: number;
  origin: number;
  cost: number;
  queueItemId?: number;
  buildAction?: BuildShipAction;
}

function designPriority(
  design: { components: string[] } | undefined,
  componentConfigs?: readonly ShipComponent[]
): number {
  if (isWarshipDesign(design, componentConfigs) || isTroopTransportDesign(design)) return 0;
  if (design?.components.some((c) => c === 'colony_base' || c === 'colony_pod')) return 1;
  if (isScoutDesign(design, componentConfigs)) return 2;
  return 3;
}

/**
 * Spend surplus credits to complete ships: accelerate ships already in the
 * build queues and instantly buy newly planned ships. Returns the build
 * actions (with `buyWithCredits` set on purchased ones) plus allocate-credits
 * actions for existing queue items.
 */
export function applyCreditPurchases(
  state: AiGameState,
  buildActions: BuildShipAction[],
  config: AiConfig = DEFAULT_AI_CONFIG
): (BuildShipAction | AllocateCreditsAction)[] {
  const { creditBuyEnabled, creditBuyMinReserve, creditBuyMaxFraction } = config.military;
  if (!creditBuyEnabled) return buildActions;

  const surplus = Math.max(0, state.player.credits - creditBuyMinReserve);
  const fraction = Math.min(1, Math.max(0, creditBuyMaxFraction));
  let remaining = Math.max(0, Math.floor(surplus * fraction));
  if (remaining <= 0) return buildActions;

  const designsById = new Map(state.shipDesigns.map((d) => [d.id, d]));
  const candidates: CreditCandidate[] = [];

  for (const queue of Object.values(state.shipBuildQueues)) {
    for (const item of queue) {
      if (item.is_trade_goods || item.is_repeat) continue;
      const design = item.design ?? designsById.get(item.design_id);
      if (!design) continue;
      const cost = computeCreditsNeededForQueueItem(
        item,
        design,
        state.hullSizes,
        state.shipComponents
      );
      if (cost <= 0) continue;
      candidates.push({
        priority: designPriority(design, state.shipComponents),
        origin: 0,
        cost,
        queueItemId: item.id,
      });
    }
  }

  for (const action of buildActions) {
    const design = designsById.get(action.designId);
    if (!design) continue;
    const cost = computeCreditsCostForDesign(design, state.hullSizes, state.shipComponents);
    if (cost <= 0) continue;
    candidates.push({
      priority: designPriority(design, state.shipComponents),
      origin: 1,
      cost,
      buildAction: action,
    });
  }

  candidates.sort((a, b) => a.priority - b.priority || a.origin - b.origin);

  const purchasedExisting: AllocateCreditsAction[] = [];
  const purchasedNew = new Set<BuildShipAction>();
  for (const candidate of candidates) {
    if (candidate.cost > remaining) continue;
    remaining -= candidate.cost;
    if (candidate.queueItemId !== undefined) {
      purchasedExisting.push({ type: 'allocateCredits', queueItemId: candidate.queueItemId });
    } else if (candidate.buildAction) {
      purchasedNew.add(candidate.buildAction);
    }
  }

  const markedBuilds = buildActions.map((action) =>
    purchasedNew.has(action) ? { ...action, buyWithCredits: true } : action
  );
  return [...purchasedExisting, ...markedBuilds];
}
