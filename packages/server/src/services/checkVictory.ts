import { pool } from '../db/connection.js';
import type { RowDataPacket } from 'mysql2/promise';

interface VictoryResult {
  gameOver: boolean;
  winnerId: number | null;
  winnerName: string | null;
  eliminatedPlayerIds: number[];
}

/**
 * Check for victory/elimination conditions based on planet ownership.
 * A player is eliminated when they own 0 planets.
 * If only one active player remains, they win.
 *
 * This is idempotent — safe to call multiple times.
 */
export async function checkVictory(): Promise<VictoryResult> {
  // Get planet counts per owner
  const [planetRows] = await pool.execute<RowDataPacket[]>(
    `SELECT owner_id, COUNT(*) as cnt FROM planets WHERE owner_id IS NOT NULL GROUP BY owner_id`,
  );
  const planetCounts = new Map<number, number>();
  for (const row of planetRows) {
    planetCounts.set(Number(row.owner_id), Number(row.cnt));
  }

  // Load all players
  const [playerRows] = await pool.execute<RowDataPacket[]>(
    'SELECT id, name, status FROM players',
  );
  const players = playerRows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    status: String(row.status),
  }));

  if (players.length === 0) {
    return { gameOver: false, winnerId: null, winnerName: null, eliminatedPlayerIds: [] };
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

  if (activePlayers.length === 1) {
    winnerId = activePlayers[0].id;
    winnerName = activePlayers[0].name;
  }

  // Update player statuses in DB
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const player of players) {
      let newStatus: string;
      if (player.id === winnerId) {
        newStatus = 'winner';
      } else if (eliminatedIds.includes(player.id)) {
        newStatus = 'eliminated';
      } else {
        newStatus = 'active';
      }

      // Only write if changed (avoid unnecessary writes)
      if (player.status !== newStatus) {
        await conn.execute('UPDATE players SET status = ? WHERE id = ?', [newStatus, player.id]);
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const gameOver = winnerId !== null;

  return {
    gameOver,
    winnerId,
    winnerName,
    eliminatedPlayerIds: eliminatedIds,
  };
}
