import { describe, it, expect } from 'vitest';
import {
  REPLAY_VERSION,
  RUNTIME_TABLES,
  REPLAY_TABLES,
  isValidGameSnapshot,
  parseReplayFile,
  type GameSnapshot,
  type ReplayFile,
} from '../replay.js';
import type { ExploredStarsRow, PlayerTechsRow } from '../generated.js';

describe('replay types', () => {
  it('REPLAY_VERSION equals 8', () => {
    expect(REPLAY_VERSION).toBe(8);
  });

  it('uses one canonical runtime table tuple for replay validation', () => {
    expect(REPLAY_TABLES).toBe(RUNTIME_TABLES);
    expect(new Set(RUNTIME_TABLES).size).toBe(RUNTIME_TABLES.length);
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
      fleets: [],
      explored_stars: [],
      ship_build_queue: [],
      player_techs: [],
      player_research_allocation: [],
      player_treaties: [],
      player_diplomatic_states: [],
      player_tributes: [],
      pending_treaty_offers: [],
      player_treaty_tracking: [],
      ai_diplomatic_intents: [],
      ai_attack_campaigns: [],
      battle_results: [],
    };

    expect(snapshot.version).toBe(8);
    expect(snapshot.turn).toBe(0);
    expect(Array.isArray(snapshot.stars)).toBe(true);
    expect(Array.isArray(snapshot.planets)).toBe(true);
    expect(Array.isArray(snapshot.ships)).toBe(true);
    expect(Array.isArray(snapshot.players)).toBe(true);
    expect(Array.isArray(snapshot.ship_designs)).toBe(true);
    expect(Array.isArray(snapshot.fleets)).toBe(true);
    expect(Array.isArray(snapshot.explored_stars)).toBe(true);
    expect(Array.isArray(snapshot.ship_build_queue)).toBe(true);
    expect(Array.isArray(snapshot.player_techs)).toBe(true);
    expect(Array.isArray(snapshot.player_research_allocation)).toBe(true);
    expect(Array.isArray(snapshot.player_treaties)).toBe(true);
    expect(Array.isArray(snapshot.player_diplomatic_states)).toBe(true);
    expect(Array.isArray(snapshot.player_tributes)).toBe(true);
    expect(Array.isArray(snapshot.battle_results)).toBe(true);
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
      fleets: [],
      explored_stars: [],
      ship_build_queue: [],
      player_techs: [],
      player_research_allocation: [],
      player_treaties: [],
      player_diplomatic_states: [],
      player_tributes: [],
      pending_treaty_offers: [],
      player_treaty_tracking: [],
      ai_diplomatic_intents: [],
      ai_attack_campaigns: [],
      battle_results: [],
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
      id: 3,
      player_id: 1,
      star_id: 5,
    };

    expect(row.id).toBe(3);
    expect(row.player_id).toBe(1);
    expect(row.star_id).toBe(5);
    expect(Object.keys(row)).toHaveLength(3);
    expect('player_id' in row).toBe(true);
    expect('star_id' in row).toBe(true);
  });

  it('PlayerTechsRow has correct fields', () => {
    const row: PlayerTechsRow = {
      player_id: 2,
      tech_id: 10,
    };

    expect(row.player_id).toBe(2);
    expect(row.tech_id).toBe(10);
    expect(Object.keys(row)).toHaveLength(2);
    expect('player_id' in row).toBe(true);
    expect('tech_id' in row).toBe(true);
  });

  it('isValidGameSnapshot enforces version and table arrays', () => {
    const snapshot: GameSnapshot = {
      version: REPLAY_VERSION,
      turn: 0,
      stars: [],
      planets: [],
      ships: [],
      players: [],
      ship_designs: [],
      fleets: [],
      explored_stars: [],
      ship_build_queue: [],
      player_techs: [],
      player_research_allocation: [],
      player_treaties: [],
      player_diplomatic_states: [],
      player_tributes: [],
      pending_treaty_offers: [],
      player_treaty_tracking: [],
      ai_diplomatic_intents: [],
      ai_attack_campaigns: [],
      battle_results: [],
    };
    expect(isValidGameSnapshot(snapshot)).toBe(true);
    expect(isValidGameSnapshot({ ...snapshot, version: REPLAY_VERSION + 1 })).toBe(false);
    expect(isValidGameSnapshot({ ...snapshot, planets: undefined })).toBe(false);
  });

  it('parseReplayFile rejects wrong versions and malformed snapshots', () => {
    const snapshot = {
      version: REPLAY_VERSION,
      turn: 0,
      stars: [],
      planets: [],
      ships: [],
      players: [],
      ship_designs: [],
      fleets: [],
      explored_stars: [],
      ship_build_queue: [],
      player_techs: [],
      player_research_allocation: [],
      player_treaties: [],
      player_diplomatic_states: [],
      player_tributes: [],
      pending_treaty_offers: [],
      player_treaty_tracking: [],
      ai_diplomatic_intents: [],
      ai_attack_campaigns: [],
      battle_results: [],
    };
    expect(parseReplayFile(JSON.stringify([snapshot]))).toHaveLength(1);
    expect(() => parseReplayFile(JSON.stringify([{ ...snapshot, version: 1 }]))).toThrow(
      /expected version/
    );
    expect(() => parseReplayFile('[]')).toThrow(/at least one snapshot/);
  });
});
