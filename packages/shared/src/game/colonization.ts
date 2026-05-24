import type { Player } from '../types/player.js';

/** Environment tiers for UI color-coding and colony base targeting. */
export type EnvironmentTier = 'safe' | 'marginal' | 'harsh';

/** Safe: default colonizable environments. */
const SAFE_ENVS = new Set(['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia']);
/** Marginal: need colony_base_marginal tier components. */
const MARGINAL_ENVS = new Set(['dead', 'tundra', 'barren', 'minimal']);
/** Harsh: need colony_base_harsh tier components. */
const HARSH_ENVS = new Set(['radiated', 'toxic', 'inferno']);

/** Returns the tier for a given environment. */
export function getEnvironmentTier(env: string): EnvironmentTier {
  if (SAFE_ENVS.has(env)) return 'safe';
  if (MARGINAL_ENVS.has(env)) return 'marginal';
  if (HARSH_ENVS.has(env)) return 'harsh';
  return 'marginal'; // fallback for unknown
}

/**
 * Returns the colony base component name for an uncolonizable environment,
 * or null if it's a safe environment (uses the standard colony_base).
 */
export function getColonyBaseComponent(env: string): string | null {
  const componentMap: Record<string, string> = {
    'minimal': 'colony_base_minimal',
    'barren': 'colony_base_barren',
    'tundra': 'colony_base_tundra',
    'dead': 'colony_base_dead',
    'inferno': 'colony_base_inferno',
    'toxic': 'colony_base_toxic',
    'radiated': 'colony_base_radiated',
  };
  return componentMap[env] ?? null;
}

/**
 * Parse the colonizable_env JSON string from the database into a string array.
 * Throws if the value is not valid JSON or not an array of strings.
 */
export function parseColonizableEnv(raw: string): string[] {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`colonizable_env is not an array: ${raw}`);
  }
  for (const item of parsed) {
    if (typeof item !== 'string') {
      throw new Error(`colonizable_env contains non-string item: ${item}`);
    }
  }
  return parsed as string[];
}

/**
 * Check whether a planet's environment is colonizable by the given player.
 * Safe environments are always colonizable.
 * Non-safe environments are colonizable if the environment is in the player's
 * colonizable_env list (gated by colony base techs).
 */
export function isEnvironmentColonizable(environment: string, player: Player): boolean {
  if (SAFE_ENVS.has(environment)) return true;
  return player.colonizable_env.includes(environment);
}
