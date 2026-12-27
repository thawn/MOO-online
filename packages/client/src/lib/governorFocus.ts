import { isGovernorType, type GovernorType, type Player, type Star } from '@mooo/shared';
import { EMPIRE_FOCUS_OPTIONS, FOCUS_LABELS } from './uiConstants.js';

export const GOVERNOR_LABELS: Record<GovernorType, string> = {
  ship: 'Governor: Ship',
  defense: 'Governor: Defense',
  research: 'Governor: Research',
  terraform: 'Governor: Terraform',
};

export const SYSTEM_GOVERNOR_VALUE = 'inherit';
export const SYSTEM_NO_GOVERNOR_VALUE = 'none';
export const GOVERNOR_VALUE_PREFIX = 'governor:';

export function governorChoiceValue(governor: GovernorType): string {
  return `${GOVERNOR_VALUE_PREFIX}${governor}`;
}

export function parseGovernorChoiceValue(value: string): GovernorType | null {
  if (!value.startsWith(GOVERNOR_VALUE_PREFIX)) return null;
  const governor = value.slice(GOVERNOR_VALUE_PREFIX.length);
  return isGovernorType(governor) ? governor : null;
}

export function getSystemChoiceValue(
  star: Pick<Star, 'system_focus' | 'governor'> | null | undefined
): string {
  if (!star) return SYSTEM_GOVERNOR_VALUE;
  if (isGovernorType(star.governor)) return governorChoiceValue(star.governor);
  if (star.system_focus) return star.system_focus;
  if (star.governor === 'none') return SYSTEM_NO_GOVERNOR_VALUE;
  return SYSTEM_GOVERNOR_VALUE;
}

export function getEmpireChoiceValue(
  player: Pick<Player, 'empire_focus' | 'empire_governor'> | null | undefined
): string {
  if (!player) return 'industryResources';
  if (isGovernorType(player.empire_governor)) return governorChoiceValue(player.empire_governor);
  return player.empire_focus || 'industryResources';
}

export function getEmpireChoiceLabel(
  player: Pick<Player, 'empire_focus' | 'empire_governor'> | null | undefined
): string {
  if (!player) return FOCUS_LABELS.industryResources;
  if (isGovernorType(player.empire_governor)) return GOVERNOR_LABELS[player.empire_governor];
  return FOCUS_LABELS[player.empire_focus] ?? player.empire_focus;
}

export interface SystemChoiceUpdate {
  system_focus?: string | null;
  governor: 'inherit' | 'none' | GovernorType;
}

export function decodeSystemChoice(value: string): SystemChoiceUpdate {
  const governor = parseGovernorChoiceValue(value);
  if (governor) return { governor };
  if (value === SYSTEM_GOVERNOR_VALUE) return { system_focus: null, governor: 'inherit' };
  if (value === SYSTEM_NO_GOVERNOR_VALUE) return { system_focus: null, governor: 'none' };
  return { system_focus: value, governor: 'none' };
}

export interface EmpireChoiceUpdate {
  empire_focus?: string;
  empire_governor: 'none' | GovernorType;
}

export function decodeEmpireChoice(value: string): EmpireChoiceUpdate {
  const governor = parseGovernorChoiceValue(value);
  if (governor) return { empire_governor: governor };
  return { empire_focus: value, empire_governor: 'none' };
}

export { EMPIRE_FOCUS_OPTIONS };
