import fs from 'node:fs';
import type { DeepPartial, AiConfig } from '@mooo/ai';
import { resolveAiConfig } from '@mooo/ai';

/** Config file shape accepted by AI_CONFIG_FILE / AI_CONFIG. */
export interface AiConfigFile {
  /** Baseline overrides applied to every player. */
  default?: DeepPartial<AiConfig>;
  /** Overrides keyed by species name. */
  species?: Record<string, DeepPartial<AiConfig>>;
  /** Overrides keyed by player name. */
  names?: Record<string, DeepPartial<AiConfig>>;
  /** Overrides keyed by player id (stringified). */
  players?: Record<string, DeepPartial<AiConfig>>;
}

export interface AiConfigPlayerIdentity {
  id: number;
  name?: string;
  species?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMerge(base: Record<string, unknown>, override: unknown): Record<string, unknown> {
  if (!isPlainObject(override)) return base;
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (isPlainObject(result[key]) && isPlainObject(value)) {
      result[key] = deepMerge(result[key] as Record<string, unknown>, value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

/** Parse and lightly validate an AI config file payload. */
export function parseAiConfigFile(raw: string): AiConfigFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid AI config JSON: ${(err as Error).message}`);
  }
  if (!isPlainObject(parsed)) {
    throw new Error('AI config must be a JSON object');
  }
  for (const key of ['default', 'species', 'names', 'players'] as const) {
    const value = parsed[key];
    if (value !== undefined && !isPlainObject(value)) {
      throw new Error(`AI config "${key}" must be an object`);
    }
  }
  return parsed as AiConfigFile;
}

/** Load AI config file from AI_CONFIG (inline JSON) or AI_CONFIG_FILE (path). */
export function loadAiConfigFileFromEnv(): AiConfigFile | null {
  const inline = process.env.AI_CONFIG;
  if (inline && inline.trim() !== '') {
    return parseAiConfigFile(inline);
  }
  const filePath = process.env.AI_CONFIG_FILE;
  if (filePath && filePath.trim() !== '') {
    return parseAiConfigFile(fs.readFileSync(filePath, 'utf8'));
  }
  return null;
}

/** Resolve the effective config for a player from a config file payload. */
export function resolveAiConfigForPlayer(
  player: AiConfigPlayerIdentity,
  fileConfig: AiConfigFile | null = loadAiConfigFileFromEnv()
): AiConfig {
  let merged: Record<string, unknown> = {};
  if (fileConfig) {
    merged = deepMerge(merged, fileConfig.default);
    if (player.species && fileConfig.species?.[player.species]) {
      merged = deepMerge(merged, fileConfig.species[player.species]);
    }
    if (player.name && fileConfig.names?.[player.name]) {
      merged = deepMerge(merged, fileConfig.names[player.name]);
    }
    const byId = fileConfig.players?.[String(player.id)];
    if (byId) {
      merged = deepMerge(merged, byId);
    }
  }
  return resolveAiConfig(merged as DeepPartial<AiConfig>);
}
