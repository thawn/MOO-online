<script lang="ts">
  import type { PendingTreatyOffer } from '@mooo/shared';
  import { TREATY_STATUS_LABELS } from './diplomacy.js';

  interface Props {
    offer: PendingTreatyOffer;
    loading?: boolean;
    onAccept: () => void;
    onDecline: () => void;
  }

  let { offer, loading = false, onAccept, onDecline }: Props = $props();

  const treatyLabel = $derived(TREATY_STATUS_LABELS[offer.treatyType]);
  const acceptLabel = $derived(
    offer.cancelsAttacks && offer.attackOrdersToCancel > 0 ? 'Cancel Attacks & Accept' : 'Accept'
  );
</script>

<div class="modal-backdrop" role="presentation">
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="modal treaty-offer-modal"
    role="alertdialog"
    aria-modal="true"
    aria-label="Diplomatic proposal"
    tabindex="-1"
  >
    <h4 class="offer-title">Diplomatic Proposal from {offer.proposerName}</h4>
    <p class="offer-treaty">{offer.proposerName} proposes a <strong>{treatyLabel}</strong>.</p>
    {#if offer.cancelsAttacks}
      <p class="offer-warning">
        {#if offer.attackOrdersToCancel > 0}
          Accepting will cancel all your attack orders against {offer.proposerName} and sign the
          {treatyLabel}.
        {:else}
          Accepting will sign the {treatyLabel}; any attacks you issue against {offer.proposerName}
          will be cancelled once the treaty is in force.
        {/if}
      </p>
      <p class="offer-note">
        After acceptance, relations improve over several turns and {offer.proposerName} will not change
        the treaty unless it is violated.
      </p>
    {:else}
      <p class="offer-note">Declining keeps the current diplomatic state unchanged.</p>
    {/if}
    <div class="modal-actions">
      <button class="primary" onclick={onAccept} disabled={loading}>{acceptLabel}</button>
      <button class="secondary" onclick={onDecline} disabled={loading}>Decline</button>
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
    z-index: 2100;
  }

  .modal {
    width: min(480px, calc(100vw - 2rem));
    padding: 1.1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .offer-title {
    margin: 0 0 0.6rem;
    font-size: 0.95rem;
    color: #e6edf3;
  }

  .offer-treaty {
    margin: 0 0 0.5rem;
    font-size: 0.8rem;
    color: #c5d0de;
  }

  .offer-warning {
    margin: 0 0 0.5rem;
    font-size: 0.8rem;
    color: #f0b429;
    line-height: 1.4;
  }

  .offer-note {
    margin: 0 0 0.9rem;
    font-size: 0.72rem;
    color: #8b9bb0;
    line-height: 1.4;
  }

  .modal-actions {
    display: flex;
    justify-content: center;
    gap: 0.5rem;
  }

  .modal-actions button {
    padding: 0.4rem 1.1rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .modal-actions button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .modal-actions button.primary {
    background: #238636;
    color: #ffffff;
  }

  .modal-actions button.primary:hover:not(:disabled) {
    background: #2ea043;
  }

  .modal-actions button.secondary {
    background: transparent;
    border: 1px solid #2a3950;
    color: #8b9bb0;
  }

  .modal-actions button.secondary:hover:not(:disabled) {
    border-color: #8b9bb0;
    color: #c5d0de;
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw;
    }
  }
</style>
