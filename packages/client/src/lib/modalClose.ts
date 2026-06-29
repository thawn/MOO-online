import { onMount, onDestroy } from 'svelte';

/**
 * Svelte action that closes a modal on Escape key press and backdrop click.
 *
 * Attaches an Escape-key listener to the document and forwards the backdrop
 * click to `onClose`.  Call `onClose` from the action's return to dispose
 * the document listener.
 *
 * @param node      — The backdrop element (receives the click handler).
 * @param onClose   — Callback invoked on Escape or backdrop click.
 */
export function modalClose(
  node: HTMLElement,
  { onClose }: { onClose: () => void },
) {
  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }

  function handleBackdropClick(this: HTMLElement, e: MouseEvent) {
    if (e.target === node) {
      onClose();
    }
  }

  document.addEventListener('keydown', handleKeydown);
  node.addEventListener('click', handleBackdropClick);

  return {
    update({ onClose }: { onClose: () => void }) {
      // If onClose reference changed, re-bind.
      // In practice this is rarely needed — kept for correctness.
    },
    destroy() {
      document.removeEventListener('keydown', handleKeydown);
      node.removeEventListener('click', handleBackdropClick);
    },
  };
}
