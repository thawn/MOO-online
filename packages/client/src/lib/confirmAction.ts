import { writable, get } from 'svelte/store';
import type { TreatyType } from '@mooo/shared';

export interface PendingConfirmation {
  message: string;
  resolve: (confirmed: boolean) => void;
}

export interface TargetOption {
  id: number;
  label: string;
  /** Diplomatic status badge text (e.g. War, Non-Aggression Pact). */
  statusLabel?: string;
  /** True when selecting this target will break a NAP+ pact. */
  breaksTreaty?: boolean;
  /** Treaty that would be broken (NAP, mutual defense, alliance). */
  treatyType?: TreatyType;
  /** Human-readable label for the treaty that would be broken. */
  treatyLabel?: string;
  /** Standing penalty for breaking the treaty. */
  breakingPenalty?: number;
  /** False when the player is not at war with this target (and no war treaty). */
  atWar?: boolean;
}

export interface TargetSelectionOptions {
  title: string;
  message: string;
  targets: TargetOption[];
  defaultSelectedIds?: number[];
  /** When true, confirming with no targets selected is disabled (cancel aborts). */
  requireSelection?: boolean;
  /** Button label when one or more targets are selected. */
  confirmLabel?: string;
  /** Button label when no targets are selected. */
  emptySelectionLabel?: string;
}

export interface PendingTargetSelection extends TargetSelectionOptions {
  resolve: (selectedIds: number[] | null) => void;
}

const queue: PendingConfirmation[] = [];
export const confirmPending = writable<PendingConfirmation | null>(null);

const targetQueue: PendingTargetSelection[] = [];
export const targetSelectionPending = writable<PendingTargetSelection | null>(null);

function showNextTarget(): void {
  targetSelectionPending.set(targetQueue[0] ?? null);
}

export function requestTargetSelection(options: TargetSelectionOptions): Promise<number[] | null> {
  return new Promise<number[] | null>((resolve) => {
    targetQueue.push({ ...options, resolve });
    if (targetQueue.length === 1) showNextTarget();
  });
}

export function resolveTargetSelection(selectedIds: number[] | null): void {
  const current = get(targetSelectionPending);
  if (!current) return;
  targetQueue.shift();
  current.resolve(selectedIds);
  showNextTarget();
}

function showNext(): void {
  confirmPending.set(queue[0] ?? null);
}

export function requestConfirmation(message: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    queue.push({ message, resolve });
    if (queue.length === 1) showNext();
  });
}

export function resolveConfirmation(confirmed: boolean): void {
  const current = get(confirmPending);
  if (!current) return;
  queue.shift();
  current.resolve(confirmed);
  showNext();
}

export function resetConfirmations(): void {
  const pending = [...queue];
  queue.length = 0;
  confirmPending.set(null);
  pending.forEach((item) => item.resolve(false));

  const pendingTargets = [...targetQueue];
  targetQueue.length = 0;
  targetSelectionPending.set(null);
  pendingTargets.forEach((item) => item.resolve(null));
}
