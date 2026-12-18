import type { DiplomaticState, PlayerPublic, Star } from '@mooo/shared';
import { stateFromStanding, treatyAllowsCombat } from '@mooo/shared';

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
