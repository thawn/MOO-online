import { describe, it, expect, vi, beforeEach } from 'vitest';
import { modalClose } from '../modalClose.js';

describe('modalClose', () => {
  let el: HTMLElement;
  let onClose: () => void;

  beforeEach(() => {
    el = document.createElement('div');
    el.id = 'modal-backdrop';
    document.body.appendChild(el);
    onClose = vi.fn();
  });

  it('calls onClose when Escape key is pressed', () => {
    const result = modalClose(el, { onClose });
    const event = new KeyboardEvent('keydown', { key: 'Escape' });
    document.dispatchEvent(event);
    expect(onClose).toHaveBeenCalledTimes(1);
    result.destroy();
  });

  it('does not call onClose for other keys', () => {
    const result = modalClose(el, { onClose });
    const event = new KeyboardEvent('keydown', { key: 'Enter' });
    document.dispatchEvent(event);
    expect(onClose).not.toHaveBeenCalled();
    result.destroy();
  });

  it('calls onClose when backdrop itself is clicked', () => {
    const result = modalClose(el, { onClose });
    el.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    result.destroy();
  });

  it('does not call onClose when clicking a child element', () => {
    const child = document.createElement('button');
    el.appendChild(child);
    const result = modalClose(el, { onClose });
    child.click();
    expect(onClose).not.toHaveBeenCalled();
    result.destroy();
  });

  it('cleans up event listeners on destroy', () => {
    const result = modalClose(el, { onClose });
    result.destroy();

    // After destroy, Escape should no longer trigger onClose
    const event = new KeyboardEvent('keydown', { key: 'Escape' });
    document.dispatchEvent(event);
    expect(onClose).not.toHaveBeenCalled();

    // Click on backdrop should also no longer trigger
    el.click();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('update is a no-op', () => {
    const result = modalClose(el, { onClose });
    expect(() => result.update()).not.toThrow();
    result.destroy();
  });
});
