/**
 * Columns the client is permitted to write per table.
 * Replaces the user_writable_columns database table.
 */
export const USER_WRITABLE_COLUMNS = {
  planets: [
    'name',
    'focus',
    'governor',
    'governor_defense_target',
    'lockedSliders',
    'shipResources',
    'defenseResources',
    'industryResources',
    'ecoResources',
    'researchResources',
  ],
  stars: ['name', 'system_focus', 'governor', 'governor_defense_target'],
  ships: ['name', 'is_retreating'],
  players: ['empire_focus', 'empire_governor', 'empire_governor_defense_target'],
} as const;

export type UserWritableTable = keyof typeof USER_WRITABLE_COLUMNS;
export type WritableColumn<T extends UserWritableTable> = (typeof USER_WRITABLE_COLUMNS)[T][number];

/** Returns true if col is a writable column for the given table */
export function isWritableColumn<T extends UserWritableTable>(
  table: T,
  col: string
): col is WritableColumn<T> {
  return (USER_WRITABLE_COLUMNS[table] as readonly string[]).includes(col);
}
