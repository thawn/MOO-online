import { describe, it, expect } from 'vitest';
import {
  REPLAY_VERSION,
  type GameSnapshot,
  type ReplayFile,
  type ExploredStarsRow,
  type PlayerTechsRowPlain,
} from '../replay.js';

describe('replay types', () => {
  it('REPLAY_VERSION equals 1', () => {
    expect(REPLAY_VERSION).toBe(1);
  });

  it('creates a valid GameSnapshot with all required fields', () => {
    const snapshot: GameSnapshot = {
      version: REPLAY_VERSION,
      turn: 0,
      stars: [],
      planets: [],
      ships: [],
      players: [],
      ship_designs: [],
      explored_stars: [],
      ship_build_queue: [],
      player_techs: [],
      player_research_allocation: [],
    };

    expect(snapshot.version).toBe(1);
    expect(snapshot.turn).toBe(0);
    expect(Array.isArray(snapshot.stars)).toBe(true);
    expect(Array.isArray(snapshot.planets)).toBe(true);
    expect(Array.isArray(snapshot.ships)).toBe(true);
    expect(Array.isArray(snapshot.players)).toBe(true);
    expect(Array.isArray(snapshot.ship_designs)).toBe(true);
    expect(Array.isArray(snapshot.explored_stars)).toBe(true);
    expect(Array.isArray(snapshot.ship_build_queue)).toBe(true);
    expect(Array.isArray(snapshot.player_techs)).toBe(true);
    expect(Array.isArray(snapshot.player_research_allocation)).toBe(true);
  });

  it('ReplayFile as array of GameSnapshots works correctly', () => {
    const snapshot0: GameSnapshot = {
      version: REPLAY_VERSION,
      turn: 0,
      stars: [],
      planets: [],
      ships: [],
      players: [],
      ship_designs: [],
      explored_stars: [],
      ship_build_queue: [],
      player_techs: [],
      player_research_allocation: [],
    };

    const snapshot1: GameSnapshot = {
      ...snapshot0,
      turn: 1,
    };

    const replayFile: ReplayFile = [snapshot0, snapshot1];

    expect(replayFile.length).toBe(2);
    expect(replayFile[0].turn).toBe(0);
    expect(replayFile[1].turn).toBe(1);
  });

  it('ExploredStarsRow has correct fields', () => {
    const row: ExploredStarsRow = {
      player_id: 1,
      star_id: 5,
    };

    expect(row.player_id).toBe(1);
    expect(row.star_id).toBe(5);
    expect(Object.keys(row)).toHaveLength(2);
    expect('player_id' in row).toBe(true);
    expect('star_id' in row).toBe(true);
  });

  it('PlayerTechsRowPlain has correct fields', () => {
    const row: PlayerTechsRowPlain = {
      player_id: 2,
      tech_id: 10,
    };

    expect(row.player_id).toBe(2);
    expect(row.tech_id).toBe(10);
    expect(Object.keys(row)).toHaveLength(2);
    expect('player_id' in row).toBe(true);
    expect('tech_id' in row).toBe(true);
  });
});
