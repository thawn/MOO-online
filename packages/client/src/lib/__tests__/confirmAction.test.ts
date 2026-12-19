import { describe, it, expect, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  confirmPending,
  requestConfirmation,
  resetConfirmations,
  resolveConfirmation,
} from '../confirmAction.js';

describe('confirmAction', () => {
  beforeEach(() => resetConfirmations());

  it('queues confirmations and resolves in order', async () => {
    const first = requestConfirmation('First?');
    const second = requestConfirmation('Second?');
    expect(get(confirmPending)?.message).toBe('First?');
    resolveConfirmation(true);
    await expect(first).resolves.toBe(true);
    expect(get(confirmPending)?.message).toBe('Second?');
    resolveConfirmation(false);
    await expect(second).resolves.toBe(false);
    expect(get(confirmPending)).toBeNull();
  });

  it('reset resolves pending confirmations false', async () => {
    const pending = requestConfirmation('Cancel?');
    resetConfirmations();
    await expect(pending).resolves.toBe(false);
    expect(get(confirmPending)).toBeNull();
  });
});
