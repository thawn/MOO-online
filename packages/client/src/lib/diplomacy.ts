import type { DiplomaticState, PlayerPublic, Star, TreatyType } from '@mooo/shared';
import type { TargetOption } from './confirmAction.js';
import { stateFromStanding, treatyAllowsCombat, TREATY_TYPES } from '@mooo/shared';

const TREATY_STATUS_LABELS: Record<TreatyType, string> = {
  war: 'At War',
  ceasefire: 'Ceasefire',
  peace: 'Peace',
  trade: 'Trade Agreement',
  non_aggression: 'Non-Aggression Pact',
  mutual_defense: 'Mutual Defense Pact',
  alliance: 'Alliance',
};

export interface DiplomaticStatus {
  label: string;
  cssClass: 'war' | 'alert' | 'peace';
}

/** Highest active treaty between the pair (war dominates; trade is independent). */
export function getHighestActiveTreaty(
  state: Pick<DiplomaticState, 'treaty' | 'tradeActive'>
): TreatyType | undefined {
  if (state.treaty === 'war') return 'war';
  const active: TreatyType[] = [];
  if (state.treaty) active.push(state.treaty);
  if (state.tradeActive) active.push('trade');
  if (active.length === 0) return undefined;
  return active.reduce((best, treaty) =>
    TREATY_TYPES.indexOf(treaty) > TREATY_TYPES.indexOf(best) ? treaty : best
  );
}

/** Status badge label/tone: highest active treaty, else standing-derived state. */
export function getDiplomaticStatus(ds: DiplomaticState): DiplomaticStatus {
  const treaty = getHighestActiveTreaty(ds);
  if (treaty) {
    const cssClass = treaty === 'war' ? 'war' : treaty === 'ceasefire' ? 'alert' : 'peace';
    return { label: TREATY_STATUS_LABELS[treaty], cssClass };
  }
  if (ds.state === 'war') return { label: 'At War', cssClass: 'war' };
  if (ds.state === 'alert') return { label: 'Tension', cssClass: 'alert' };
  return { label: 'Peace', cssClass: 'peace' };
}

export function findDiplomaticState(
  states: readonly DiplomaticState[],
  opponentId: number
): DiplomaticState | undefined {
  return states.find((d) => d.opponentId === opponentId);
}

export function isAtWar(states: readonly DiplomaticState[], opponentId: number): boolean {
  const ds = findDiplomaticState(states, opponentId);
  if (!ds) return false;
  return (ds.state ?? stateFromStanding(ds.standing)) === 'war';
}

export function findProtectedTreaty(
  states: readonly DiplomaticState[],
  opponentId: number
): DiplomaticState | null {
  const ds = findDiplomaticState(states, opponentId);
  if (!ds || !ds.treaty) return null;
  return treatyAllowsCombat(ds.treaty) ? null : ds;
}

export function opponentName(opponents: readonly PlayerPublic[], opponentId: number): string {
  const opp = opponents.find((o) => o.id === opponentId);
  return opp ? opp.name : `Player ${opponentId}`;
}

export function buildTargetOptions(
  states: readonly DiplomaticState[],
  opponents: readonly PlayerPublic[],
  ownerIds: readonly number[]
): TargetOption[] {
  return ownerIds.map((id) => {
    const ds = findDiplomaticState(states, id);
    const breaksTreaty = findProtectedTreaty(states, id) !== null;
    return {
      id,
      label: opponentName(opponents, id),
      statusLabel: ds ? getDiplomaticStatus(ds).label : undefined,
      breaksTreaty,
    };
  });
}

export function parseDefendOnlyOwners(
  starOrOwners: Pick<Star, 'defend_only_owners'> | string | null | undefined
): number[] {
  const raw =
    typeof starOrOwners === 'string' ? starOrOwners : (starOrOwners?.defend_only_owners ?? '');
  return raw
    .split(',')
    .filter(Boolean)
    .map(Number)
    .filter((id) => Number.isFinite(id));
}

export function isDefendOnlyOwner(
  starOrOwners: Pick<Star, 'defend_only_owners'> | string | null | undefined,
  playerId: number
): boolean {
  return parseDefendOnlyOwners(starOrOwners).includes(playerId);
}
