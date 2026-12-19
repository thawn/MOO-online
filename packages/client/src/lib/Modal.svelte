<script lang="ts">
  import type { Snippet } from 'svelte';
  import { X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { modalClose } from './modalClose.js';

  interface Props {
    onClose: () => void;
    title?: string;
    ariaLabel?: string;
    modalClass?: string;
    children: Snippet;
    header?: Snippet;
    showClose?: boolean;
    width?: string;
    maxWidth?: string;
    zIndex?: number;
  }

  let {
    onClose,
    title,
    ariaLabel,
    modalClass = '',
    children,
    header,
    showClose = true,
    width = 'min(720px, calc(100vw - 2rem))',
    maxWidth = '95vw',
    zIndex = 1000,
  }: Props = $props();
</script>

<div
  class="modal-backdrop"
  role="presentation"
  style="z-index: {zIndex}"
  use:modalClose={{ onClose }}
>
  <div
    class="modal {modalClass}"
    role="dialog"
    aria-modal="true"
    aria-label={ariaLabel ?? title}
    tabindex="-1"
    style="width: {width}; max-width: {maxWidth}"
    onclick={(event) => event.stopPropagation()}
  >
    {#if title || header || showClose}
      <div class="modal-header">
        {#if title}
          <h2>{title}</h2>
        {/if}
        {@render header?.()}
        {#if showClose}
          <button class="close-btn" onclick={onClose} aria-label="Close"
            ><Icon icon={X} size="1em" /></button
          >
        {/if}
      </div>
    {/if}
    {@render children()}
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .modal {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1.5rem;
    max-height: 90vh;
    overflow-y: auto;
    color: #c9d1d9;
    font-family: inherit;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1rem;
    border-bottom: 1px solid #30363d;
    padding-bottom: 0.5rem;
    gap: 0.5rem;
  }

  .modal-header h2 {
    margin: 0;
    color: #e6edf3;
    font-size: 1.1rem;
  }

  .close-btn {
    background: none;
    border: none;
    color: #8b949e;
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
    padding: 0.25rem 0.5rem;
    border-radius: 4px;
  }

  .close-btn:hover {
    background: #21262d;
    color: #e6edf3;
  }

  @media (max-width: 600px) {
    .modal {
      width: 98vw !important;
      padding: 0.75rem;
    }
  }
</style>
