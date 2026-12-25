import { describe, it, expect, afterEach } from 'vitest';
import { resolveDifficultyConfig } from '@mooo/ai';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadAiConfigFileFromEnv,
  parseAiConfigFile,
  resolveAiConfigForPlayer,
} from '../ai/config.js';

describe('AI config file loading', () => {
  const originalInline = process.env.AI_CONFIG;
  const originalFile = process.env.AI_CONFIG_FILE;
  const originalDifficulty = process.env.AI_DIFFICULTY;

  afterEach(() => {
    if (originalInline === undefined) delete process.env.AI_CONFIG;
    else process.env.AI_CONFIG = originalInline;
    if (originalFile === undefined) delete process.env.AI_CONFIG_FILE;
    else process.env.AI_CONFIG_FILE = originalFile;
    if (originalDifficulty === undefined) delete process.env.AI_DIFFICULTY;
    else process.env.AI_DIFFICULTY = originalDifficulty;
  });

  it('parses valid config objects and rejects malformed payloads', () => {
    expect(parseAiConfigFile('{"default":{"military":{"minWarships":5}}}')).toEqual({
      default: { military: { minWarships: 5 } },
    });
    expect(() => parseAiConfigFile('not json')).toThrow(/Invalid AI config JSON/);
    expect(() => parseAiConfigFile('[]')).toThrow(/must be a JSON object/);
    expect(() => parseAiConfigFile('{"players": []}')).toThrow(/must be an object/);
    expect(() => parseAiConfigFile('{"difficulty":"legendary"}')).toThrow(/difficulty/);
    expect(parseAiConfigFile('{"difficulty":"hard"}').difficulty).toBe('hard');
  });

  it('resolves precedence default -> species -> name -> player id', () => {
    const file = {
      default: { military: { minWarships: 3, warshipBuffer: 1 } },
      species: { Human: { military: { minWarships: 4 } } },
      names: { Bob: { military: { minWarships: 5 } } },
      players: { '7': { military: { minWarships: 6 } } },
    };

    const fromDefault = resolveAiConfigForPlayer({ id: 1 }, file);
    expect(fromDefault.military.minWarships).toBe(3);
    expect(fromDefault.military.warshipBuffer).toBe(1);

    const fromSpecies = resolveAiConfigForPlayer({ id: 1, species: 'Human' }, file);
    expect(fromSpecies.military.minWarships).toBe(4);

    const fromName = resolveAiConfigForPlayer({ id: 1, species: 'Human', name: 'Bob' }, file);
    expect(fromName.military.minWarships).toBe(5);

    const fromId = resolveAiConfigForPlayer({ id: 7, species: 'Human', name: 'Bob' }, file);
    expect(fromId.military.minWarships).toBe(6);
    expect(fromId.economy.minResearchPct).toBe(20);
  });

  it('loads inline AI_CONFIG JSON and AI_CONFIG_FILE path', () => {
    process.env.AI_CONFIG = '{"default":{"economy":{"minResearchPct":35}}}';
    expect(loadAiConfigFileFromEnv()?.default?.economy?.minResearchPct).toBe(35);

    delete process.env.AI_CONFIG;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mooo-ai-config-'));
    const filePath = path.join(tmpDir, 'ai-config.json');
    fs.writeFileSync(filePath, '{"players":{"2":{"military":{"minWarships":8}}}}');
    process.env.AI_CONFIG_FILE = filePath;
    expect(loadAiConfigFileFromEnv()?.players?.['2']?.military?.minWarships).toBe(8);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('applies difficulty presets from env and file, with player overrides on top', () => {
    process.env.AI_DIFFICULTY = 'easy';
    const fromEnv = resolveAiConfigForPlayer({ id: 1 });
    expect(fromEnv.economy.industryPriority).toBe(
      resolveDifficultyConfig('easy').economy.industryPriority
    );

    const fromFile = resolveAiConfigForPlayer(
      { id: 1 },
      { difficulty: 'hard', players: { '1': { military: { minWarships: 9 } } } }
    );
    expect(fromFile.economy.industryPriority).toBe(
      resolveDifficultyConfig('hard').economy.industryPriority
    );
    expect(fromFile.military.minWarships).toBe(9);

    expect(() => resolveAiConfigForPlayer({ id: 1 }, { difficulty: 'medium' })).not.toThrow();
  });

  it('uses per-player stored ai_difficulty over env/file base with file overrides on top', () => {
    process.env.AI_DIFFICULTY = 'easy';
    const fromPlayer = resolveAiConfigForPlayer(
      { id: 1, ai_difficulty: 'impossible' },
      { players: { '1': { military: { minWarships: 9 } } } }
    );
    expect(fromPlayer.economy.industryPriority).toBe(
      resolveDifficultyConfig('impossible').economy.industryPriority
    );
    expect(fromPlayer.military.minWarships).toBe(9);
    expect(fromPlayer.military.warWarshipMultiplier).toBe(
      resolveDifficultyConfig('impossible').military.warWarshipMultiplier
    );
  });

  it('ignores the human control marker when resolving AI config', () => {
    process.env.AI_DIFFICULTY = 'easy';
    const config = resolveAiConfigForPlayer({ id: 1, ai_difficulty: 'human' });
    expect(config.economy.industryPriority).toBe(
      resolveDifficultyConfig('easy').economy.industryPriority
    );
  });

  it('rejects an invalid AI_DIFFICULTY env value', () => {
    process.env.AI_DIFFICULTY = 'legendary';
    expect(() => resolveAiConfigForPlayer({ id: 1 })).toThrow(/Unknown AI difficulty/);
  });

  it('resolveAiConfigForPlayer reads env config by default', () => {
    process.env.AI_CONFIG = '{"players":{"3":{"military":{"minWarships":11}}}}';
    expect(resolveAiConfigForPlayer({ id: 3 }).military.minWarships).toBe(11);
    expect(resolveAiConfigForPlayer({ id: 4 }).military.minWarships).toBe(4);
    expect(resolveAiConfigForPlayer({ id: 4 }).military.militaryRatioToOpponent).toBe(1);
  });
});
