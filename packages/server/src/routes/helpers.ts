import type { FastifyReply } from 'fastify';
import type { ServiceResult } from '../services/types.js';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';

/** Load persisted battle result rows for a player with their db row IDs. */
export async function loadPlayerBattleRows(currentPlayer: number) {
  const battleRows = await BattleResultsRepo.getForPlayer(currentPlayer);
  return battleRows.map((row) => ({
    ...JSON.parse(row.json_blob),
    dbRowId: row.id,
  }));
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string };

export function validateBody(body: unknown): ValidationResult<Record<string, unknown>> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body is required' };
  }
  return { ok: true, value: body as Record<string, unknown> };
}

export function validatePositiveInt(
  value: unknown,
  label: string,
  message = `${label} is required`
): ValidationResult<number> {
  if (!Number.isInteger(value) || (value as number) <= 0) {
    return { ok: false, message };
  }
  return { ok: true, value: value as number };
}

export function validatePositiveIntArray(
  value: unknown,
  label: string,
  message = `${label} must be a non-empty array of positive integers`,
  minLength = 1
): ValidationResult<number[]> {
  if (
    !Array.isArray(value) ||
    value.length < minLength ||
    !value.every((id) => Number.isInteger(id) && id > 0)
  ) {
    return { ok: false, message };
  }
  return { ok: true, value: value as number[] };
}

export function validateBoolean(
  value: unknown,
  label: string,
  message = `${label} (boolean) is required`
): ValidationResult<boolean> {
  if (typeof value !== 'boolean') return { ok: false, message };
  return { ok: true, value };
}

export function validateString(
  value: unknown,
  label: string,
  message = `${label} is required`
): ValidationResult<string> {
  if (typeof value !== 'string' || !value.trim()) {
    return { ok: false, message };
  }
  return { ok: true, value };
}

export function sendValidationError(reply: FastifyReply, result: { message: string }) {
  return reply.status(400).send({ message: result.message });
}

export function sendServiceResult<T>(
  reply: FastifyReply,
  result: ServiceResult<T>,
  mapSuccess?: (data: T) => unknown
) {
  if (!result.ok) {
    return reply.status(result.status).send({
      message: result.message,
      ...(result.treaty_conflict ? { treaty_conflict: result.treaty_conflict } : {}),
    });
  }
  return reply.send(mapSuccess ? mapSuccess(result.data) : result.data);
}
