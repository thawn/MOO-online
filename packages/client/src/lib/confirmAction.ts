import { writable, get } from 'svelte/store';

export interface PendingConfirmation {
  message: string;
  resolve: (confirmed: boolean) => void;
}

const queue: PendingConfirmation[] = [];
export const confirmPending = writable<PendingConfirmation | null>(null);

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
}
