/** Format a numeric standing value to at most 2 decimal places without float artifacts. */
export function formatStanding(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Format a standing value with a leading '+' for positive values. */
export function formatSignedStanding(value: number): string {
  const formatted = formatStanding(value);
  return Number(formatted) > 0 ? `+${formatted}` : formatted;
}
