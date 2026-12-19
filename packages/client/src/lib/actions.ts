import { api, ApiError } from '../api/client.js';
import { gameStore } from '../stores/gameStore.js';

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
      await (reloadGame ?? gameStore.load)(currentPlayer());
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

export function isTreatyConflictError(e: unknown): e is ApiError & {
  body: { treaty_conflict: import('@mooo/shared').TreatyAuthorization; message: string };
} {
  return (
    e instanceof ApiError &&
    e.status === 409 &&
    !!e.body &&
    typeof e.body === 'object' &&
    'treaty_conflict' in e.body &&
    'message' in e.body &&
    typeof (e.body as { message: unknown }).message === 'string'
  );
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
