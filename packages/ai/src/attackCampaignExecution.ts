import {
  designIsInterstellarTroopShip,
  designIsRegularTroopTransport,
  designTroopCapacity,
  shipLoadedTroops,
} from '@mooo/shared';
import type { PlanetWithStats, Ship, ShipDesign } from '@mooo/shared';
import { estimatePlanetGroundRequirement } from './attackCampaign.js';
import { getShipStarId, resolveStateView, type AiStateView } from './stateView.js';
import type {
  AiAttackCampaignState,
  AiGameState,
  AttackCampaignTarget,
  TransferTroopsAction,
} from './types.js';

export interface CampaignTargetNeed {
  campaign: AiAttackCampaignState;
  target: AttackCampaignTarget;
  planet: PlanetWithStats;
  starId: number;
  requiredTroops: number;
  attackerSurvivors: number;
  troopLosses: number;
}

export interface ActiveCampaignNeeds {
  campaign: AiAttackCampaignState;
  needs: CampaignTargetNeed[];
  targetStarIds: Set<number>;
  requiredTroopCapacity: number;
  needsFtl: boolean;
}

export interface CampaignTroopTransportStatus {
  requiredTroopCapacity: number;
  crossStarRequiredTroops: number;
  neededFtlHulls: number;
  neededRegularDonors: number;
  ftlDesign?: ShipDesign;
  regularDesign?: ShipDesign;
  reloadStarIds: number[];
}

type ExecutionInput = AiGameState | AiStateView;

function getTroopDesigns(state: AiGameState): {
  ftl?: ShipDesign;
  regular?: ShipDesign;
} {
  const designs = state.shipDesigns.filter((design) => design.owner_id === state.player.id);
  return {
    ftl: designs.find((design) => designIsInterstellarTroopShip(design)),
    regular: designs.find((design) => designIsRegularTroopTransport(design)),
  };
}

export function getActiveCampaignNeeds(input: ExecutionInput): ActiveCampaignNeeds[] {
  const view = resolveStateView(input);
  const state = view.state;
  const result: ActiveCampaignNeeds[] = [];
  const ownedStarIds = view.ownedStarIds;
  for (const campaign of state.attackCampaigns ?? []) {
    if (campaign.status !== 'active') continue;
    const needs: CampaignTargetNeed[] = [];
    const targetStarIds = new Set<number>();
    let needsFtl = false;

    for (const target of campaign.targetPlanets) {
      const planet = view.planetsById.get(target.planetId);
      if (!planet || planet.owner_id !== campaign.opponentId) continue;
      const requirement = estimatePlanetGroundRequirement(state, planet, campaign.opponentId);
      if (!requirement) continue;
      needs.push({
        campaign,
        target,
        planet,
        starId: target.starId ?? planet.star_id,
        requiredTroops: requirement.requiredTroops,
        attackerSurvivors: requirement.attackerSurvivors,
        troopLosses: requirement.troopLosses,
      });
      targetStarIds.add(target.starId ?? planet.star_id);
      if (!ownedStarIds.has(target.starId ?? planet.star_id)) needsFtl = true;
    }

    if (needs.length > 0) {
      result.push({
        campaign,
        needs,
        targetStarIds,
        requiredTroopCapacity: needs.reduce((sum, need) => sum + need.requiredTroops, 0),
        needsFtl,
      });
    }
  }
  return result;
}

export function getActiveCampaignStarIds(input: ExecutionInput): Set<number> {
  const stars = new Set<number>();
  for (const active of getActiveCampaignNeeds(input)) {
    for (const starId of active.targetStarIds) stars.add(starId);
  }
  return stars;
}

export function getCampaignTransportStatus(
  input: ExecutionInput,
  activeNeeds: ActiveCampaignNeeds[]
): CampaignTroopTransportStatus {
  const view = resolveStateView(input);
  const state = view.state;
  const { ftl: ftlDesign, regular: regularDesign } = getTroopDesigns(state);
  const ownedStarIds = view.ownedStarIds;
  const designById = new Map(state.shipDesigns.map((design) => [design.id, design]));

  let requiredTroopCapacity = 0;
  let crossStarRequiredTroops = 0;
  for (const active of activeNeeds) {
    for (const need of active.needs) {
      requiredTroopCapacity += need.requiredTroops;
      if (!ownedStarIds.has(need.starId)) crossStarRequiredTroops += need.requiredTroops;
    }
  }

  let ftlHullCapacity = 0;
  let loadedFtlCapacity = 0;
  let loadedRegularCapacity = 0;
  const reloadStarIds = new Set<number>();
  const regularShips: Array<{ loaded: number; starId: number | null }> = [];

  for (const ship of state.ships) {
    if (ship.owner_id !== state.player.id) continue;
    const design = ship.design as ShipDesign | undefined;
    if (!design) continue;
    if (designIsInterstellarTroopShip(design)) {
      const capacity = shipTroopCapacityForDesign(design, state);
      const loaded = shipLoadedTroops(ship, state.shipComponents);
      ftlHullCapacity += capacity;
      loadedFtlCapacity += loaded;
      if (loaded < capacity) {
        const starId = getShipStarId(state, ship);
        if (starId != null) reloadStarIds.add(starId);
      }
    } else if (designIsRegularTroopTransport(design)) {
      regularShips.push({
        loaded: shipLoadedTroops(ship, state.shipComponents),
        starId: getShipStarId(state, ship),
      });
    }
  }
  for (const regular of regularShips) {
    if (
      crossStarRequiredTroops === 0 ||
      (regular.starId != null && reloadStarIds.has(regular.starId))
    ) {
      loadedRegularCapacity += regular.loaded;
    }
  }

  let queuedFtlCapacity = 0;
  let queuedRegularCapacity = 0;
  for (const queue of Object.values(state.shipBuildQueues ?? {})) {
    for (const item of queue) {
      const design = designById.get(item.design_id);
      if (!design) continue;
      if (designIsInterstellarTroopShip(design)) {
        queuedFtlCapacity += shipTroopCapacityForDesign(design, state);
      } else if (designIsRegularTroopTransport(design)) {
        queuedRegularCapacity += shipTroopCapacityForDesign(design, state);
      }
    }
  }

  const ftlCapacity = ftlHullCapacity + queuedFtlCapacity;
  const neededFtlHulls = Math.max(0, crossStarRequiredTroops - ftlCapacity);
  const loadedAfterFtlBuilds =
    loadedFtlCapacity +
    queuedFtlCapacity +
    loadedRegularCapacity +
    queuedRegularCapacity +
    neededFtlHulls;
  const neededRegularDonors = Math.max(0, requiredTroopCapacity - loadedAfterFtlBuilds);

  return {
    requiredTroopCapacity,
    crossStarRequiredTroops,
    neededFtlHulls,
    neededRegularDonors,
    ftlDesign,
    regularDesign,
    reloadStarIds: [...reloadStarIds],
  };
}

function shipTroopCapacityForDesign(design: ShipDesign, state: AiGameState): number {
  return designTroopCapacity(design, state.shipComponents);
}

export function getCampaignTransferTroopActions(input: ExecutionInput): TransferTroopsAction[] {
  const state = resolveStateView(input).state;
  if (getActiveCampaignNeeds(input).length === 0) return [];
  const { ftl: ftlDesign, regular: regularDesign } = getTroopDesigns(state);
  if (!ftlDesign || !regularDesign) return [];

  const actions: TransferTroopsAction[] = [];
  const donorByStar = new Map<number, Array<{ ship: Ship; loaded: number }>>();

  for (const ship of state.ships) {
    if (ship.owner_id !== state.player.id) continue;
    const design = ship.design as ShipDesign | undefined;
    if (!design || !designIsRegularTroopTransport(design)) continue;
    const loaded = shipLoadedTroops(ship, state.shipComponents);
    if (loaded <= 0) continue;
    const starId = getShipStarId(state, ship);
    if (starId == null) continue;
    const list = donorByStar.get(starId) ?? [];
    list.push({ ship, loaded });
    donorByStar.set(starId, list);
  }

  for (const ship of state.ships) {
    if (ship.owner_id !== state.player.id) continue;
    const design = ship.design as ShipDesign | undefined;
    if (!design || !designIsInterstellarTroopShip(design)) continue;
    const starId = getShipStarId(state, ship);
    if (starId == null) continue;
    const capacity = shipTroopCapacityForDesign(design, state);
    const loaded = shipLoadedTroops(ship, state.shipComponents);
    let remaining = capacity - loaded;
    if (remaining <= 0) continue;

    const donors = donorByStar.get(starId) ?? [];
    const chosenIds: number[] = [];
    for (const donor of donors) {
      if (remaining <= 0) break;
      if (donor.loaded <= 0) continue;
      const transfer = Math.min(donor.loaded, remaining);
      donor.loaded -= transfer;
      remaining -= transfer;
      chosenIds.push(donor.ship.id);
    }
    if (chosenIds.length > 0) {
      actions.push({ type: 'transferTroops', targetShipId: ship.id, donorShipIds: chosenIds });
    }
  }
  return actions;
}
