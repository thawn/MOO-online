import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import type { TreatyType } from '@mooo/shared';

export type TreatyMap = Map<string, TreatyType>;

export function treatyKey(id1: number, id2: number): string {
  return id1 < id2 ? `${id1}:${id2}` : `${id2}:${id1}`;
}

export async function loadTreatyMap(): Promise<TreatyMap> {
  const records = await TreatiesRepo.getAll();
  return new Map(
    records.map((record) => [treatyKey(record.player1Id, record.player2Id), record.treatyType])
  );
}
