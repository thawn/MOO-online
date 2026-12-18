/**
 * Normalize an allocation map so its values sum to the target total.
 */
export function normalizeAllocation<T extends Record<string, number>>(
  allocation: T,
  total = 100
): T {
  const sum = Object.values(allocation).reduce((a, b) => a + b, 0);
  if (sum > 0 && Math.abs(sum - total) > 0.01) {
    for (const key of Object.keys(allocation)) {
      allocation[key as keyof T] = ((allocation[key as keyof T] / sum) * total) as T[keyof T];
    }
  }
  return allocation;
}
