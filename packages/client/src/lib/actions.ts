import { api } from '../api/client.js';
import { reloadGameData } from './app/gameController.js';

export interface ActionStatus {
  loading?: boolean;
  error?: string;
}

export interface RunGameActionOptions<T> {
  call: () => Promise<T>;
  currentPlayer: () => number;
  reload?: boolean;
  reloadGame?: (playerId: number) => Promise<void>;
  onSuccess?: (result: T) => void | Promise<void>;
  onError?: (error: unknown) => void;
  errorMessage?: (error: unknown) => string;
  status?: ActionStatus;
}

export async function runGameAction<T>(options: RunGameActionOptions<T>): Promise<T | undefined> {
  const {
    call,
    currentPlayer,
    reload = true,
    reloadGame,
    onSuccess,
    onError,
    errorMessage,
    status,
  } = options;
  if (status) {
    status.loading = true;
    status.error = '';
  }
  try {
    const result = await call();
    if (reload) {
      await (reloadGame ?? reloadGameData)(currentPlayer());
    }
    await onSuccess?.(result);
    return result;
  } catch (e) {
    const message = errorMessage ? errorMessage(e) : e instanceof Error ? e.message : String(e);
    if (status) status.error = message;
    onError?.(e);
    return undefined;
  } finally {
    if (status) status.loading = false;
  }
}

export function isTreatyConflictError(e: unknown): e is Error & {
  status: number;
  body: { treaty_conflict: unknown; message: string };
} {
  if (!e || typeof e !== 'object') return false;
  const err = e as { status?: unknown; body?: unknown };
  return (
    err.status === 409 &&
    !!err.body &&
    typeof err.body === 'object' &&
    'treaty_conflict' in err.body &&
    'message' in err.body &&
    typeof (err.body as { message: unknown }).message === 'string'
  );
}

export function normalizeBattleTargetConflict(
  raw: unknown
): import('@mooo/shared').BattleTargetConflict | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const targetStarId = record.target_star_id;
  if (!Number.isInteger(targetStarId)) return null;
  const legacyOpponents = Array.isArray(record.opponent_ids)
    ? (record.opponent_ids as number[])
    : [];
  const present = Array.isArray(record.present_owner_ids)
    ? (record.present_owner_ids as number[])
    : legacyOpponents;
  const protectedOwners = Array.isArray(record.protected_owner_ids)
    ? (record.protected_owner_ids as number[])
    : legacyOpponents;
  return {
    target_star_id: targetStarId as number,
    present_owner_ids: present.filter((id) => Number.isInteger(id) && id > 0),
    protected_owner_ids: protectedOwners.filter((id) => Number.isInteger(id) && id > 0),
  };
}

export async function colonizePlanet(
  status: ActionStatus,
  currentPlayerId: number,
  planetId: number,
  shipId: number,
  reloadGame?: (playerId: number) => Promise<void>
): Promise<void> {
  await runGameAction({
    call: () =>
      api.colonize({
        currentPlayer: currentPlayerId,
        ship_id: shipId,
        planet_id: planetId,
      }),
    currentPlayer: () => currentPlayerId,
    reloadGame,
    status,
  });
}
