<script lang="ts">
  interface Props {
    message: string;
    onConfirm: () => void;
    onCancel: () => void;
  }

  let { message, onConfirm, onCancel }: Props = $props();
</script>

<div class="modal-backdrop" role="presentation" onclick={onCancel}>
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="modal confirm-modal"
    role="alertdialog"
    aria-modal="true"
    aria-label="Confirm hostile action"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <p class="confirm-message">{message}</p>
    <div class="modal-actions">
      <button class="danger" onclick={onConfirm}>Confirm</button>
      <button class="secondary" onclick={onCancel}>Cancel</button>
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2000;
  }

  .modal {
    width: min(440px, calc(100vw - 2rem));
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .confirm-message {
    font-size: 0.8rem;
    color: #e0e8f0;
    line-height: 1.4;
    margin-bottom: 0.75rem;
  }

  .modal-actions {
    display: flex;
    justify-content: center;
    gap: 0.5rem;
  }

  .modal-actions button {
    padding: 0.4rem 1.2rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .modal-actions button.danger {
    background: #da3633;
    color: #ffffff;
  }

  .modal-actions button.danger:hover {
    background: #f85149;
  }

  .modal-actions button.secondary {
    background: transparent;
    border: 1px solid #2a3950;
    color: #6b7b8d;
  }

  .modal-actions button.secondary:hover {
    border-color: #6b7b8d;
    color: #c5d0de;
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw;
    }
  }
</style>
