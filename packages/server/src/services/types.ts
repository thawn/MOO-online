import type { BattleTargetConflict } from '@mooo/shared';

/**
 * Result type returned by all service functions.
 *
 * Routes map this to HTTP responses; the AI applier silently ignores failures.
 */
export type ServiceResult<T = undefined> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      message: string;
      treaty_conflict?: BattleTargetConflict;
    };

/** Convenience helper for a successful result with no payload. */
export function ok(): ServiceResult<undefined>;
export function ok<T>(data: T): ServiceResult<T>;
export function ok<T>(data?: T): ServiceResult<T | undefined> {
  return { ok: true, data };
}

/** Convenience helper for a failed result. */
export function fail(status: number, message: string): ServiceResult<never> {
  return { ok: false, status, message };
}
