import { describe, it, expect, vi } from 'vitest';
import { runGameAction } from '../actions.js';

describe('runGameAction', () => {
  it('sets loading, reloads, runs callback, and clears loading', async () => {
    const status = { loading: false, error: '' };
    const reload = vi.fn().mockResolvedValue(undefined);
    const onSuccess = vi.fn();
    const order: string[] = [];
    reload.mockImplementation(async () => order.push('reload'));
    onSuccess.mockImplementation(() => order.push('success'));

    const result = await runGameAction({
      call: async () => {
        order.push('call');
        return 42;
      },
      currentPlayer: () => 7,
      reloadGame: reload,
      status,
      onSuccess,
    });

    expect(result).toBe(42);
    expect(order).toEqual(['call', 'reload', 'success']);
    expect(reload).toHaveBeenCalledWith(7);
    expect(status.loading).toBe(false);
    expect(status.error).toBe('');
  });

  it('captures errors and always clears loading', async () => {
    const status = { loading: false, error: '' };
    const onError = vi.fn();
    const result = await runGameAction({
      call: async () => {
        throw new Error('boom');
      },
      currentPlayer: () => 1,
      reloadGame: vi.fn(),
      status,
      onError,
    });
    expect(result).toBeUndefined();
    expect(status.error).toBe('boom');
    expect(status.loading).toBe(false);
    expect(onError).toHaveBeenCalled();
  });
});
