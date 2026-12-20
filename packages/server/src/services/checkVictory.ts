import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { loadTreatyMap } from './treaties.js';
import type { RowDataPacket } from 'mysql2/promise';

interface VictoryResult {
  gameOver: boolean;
  winnerId: number | null;
  winnerName: string | null;
  victoryType: 'conquest' | 'diplomacy' | null;
  eliminatedPlayerIds: number[];
}

/**
 * Check for victory/elimination conditions.
 * Conquest: last player with planets wins.
 * Diplomacy: a surviving player allied with every other surviving player wins.
 * Diplomacy takes priority over conquest if both trigger on the same turn.
 *
 * This is idempotent — safe to call multiple times.
 */
export async function checkVictory(): Promise<VictoryResult> {
  // Get planet counts per owner
  const [planetRows] = await pool.execute<RowDataPacket[]>(
    `SELECT owner_id, COUNT(*) as cnt FROM planets WHERE owner_id IS NOT NULL GROUP BY owner_id`
  );
  const planetCounts = new Map<number, number>();
  for (const row of planetRows) {
    planetCounts.set(Number(row.owner_id), Number(row.cnt));
  }

  // Load all players
  const [playerRows] = await pool.execute<RowDataPacket[]>('SELECT id, name, status FROM players');
  const players = playerRows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    status: String(row.status),
  }));

  if (players.length === 0) {
    return {
      gameOver: false,
      winnerId: null,
      winnerName: null,
      victoryType: null,
      eliminatedPlayerIds: [],
    };
  }

  // Single player — instant diplomacy victory (no opponents to ally with)
  if (players.length === 1) {
    return {
      gameOver: true,
      winnerId: players[0].id,
      winnerName: players[0].name,
      victoryType: 'diplomacy',
      eliminatedPlayerIds: [],
    };
  }

  const eliminatedIds: number[] = [];
  const activePlayers: typeof players = [];

  for (const player of players) {
    const hasPlanets = (planetCounts.get(player.id) ?? 0) > 0;
    if (!hasPlanets) {
      eliminatedIds.push(player.id);
    } else {
      activePlayers.push(player);
    }
  }

  let winnerId: number | null = null;
  let winnerName: string | null = null;
  let victoryType: 'conquest' | 'diplomacy' | null = null;

  // Check diplomacy victory first (takes priority)
  const treatyMap = await loadTreatyMap();
  for (const player of activePlayers) {
    // Preserve diplomacy priority over conquest when all opponents were allied.
    const opponents = activePlayers.length === 1 ? players : activePlayers;
    const opponentIds = opponents.filter((p) => p.id !== player.id).map((p) => p.id);
    const hasAllianceWithAll = opponentIds.every(
      (oid) =>
        treatyMap.get(player.id < oid ? `${player.id}:${oid}` : `${oid}:${player.id}`) ===
        'alliance'
    );
    if (hasAllianceWithAll) {
      winnerId = player.id;
      winnerName = player.name;
      victoryType = 'diplomacy';
      break;
    }
  }

  // Check conquest victory (only if no diplomacy winner)
  if (!victoryType && activePlayers.length === 1) {
    winnerId = activePlayers[0].id;
    winnerName = activePlayers[0].name;
    victoryType = 'conquest';
  }

  // Update player statuses in DB
  await withTransaction(pool as unknown as PoolWithTransactions, async () => {
    for (const player of players) {
      let newStatus: string;
      if (player.id === winnerId) {
        newStatus = 'winner';
      } else if (eliminatedIds.includes(player.id)) {
        newStatus = 'eliminated';
      } else {
        newStatus = 'active';
      }
      if (player.status !== newStatus) {
        await pool.execute('UPDATE players SET status = ? WHERE id = ?', [newStatus, player.id]);
      }
    }
  });

  const gameOver = winnerId !== null;

  return {
    gameOver,
    winnerId,
    winnerName,
    victoryType,
    eliminatedPlayerIds: eliminatedIds,
  };
}
