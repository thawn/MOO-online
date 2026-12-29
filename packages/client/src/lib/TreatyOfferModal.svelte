<script lang="ts">
  import type {
    CounterTreatyOffer,
    PendingTreatyOffer,
    TreatyOfferResolution,
    TreatySweeteners,
    TreatyType,
  } from '@mooo/shared';
  import { counterCompensationBudget, counterOfferAcceptanceProbability } from '@mooo/shared';
  import { TREATY_STATUS_LABELS } from './diplomacy.js';
  import OfferCard from './OfferCard.svelte';
  import SweetenerEditor from './SweetenerEditor.svelte';
  import {
    clampSweetenersToAssets,
    cloneSweeteners,
    emptySweeteners,
    sweetenerValue,
    toPercent,
  } from './negotiation.js';

  interface Props {
    offer: PendingTreatyOffer;
    resolution?: TreatyOfferResolution | null;
    loading?: boolean;
    onAccept: () => void;
    onDecline: () => void;
    onAcknowledge: () => void;
    onCounter: (counter: CounterTreatyOffer) => void;
  }

  let {
    offer,
    resolution = null,
    loading = false,
    onAccept,
    onDecline,
    onAcknowledge,
    onCounter,
  }: Props = $props();

  let counterOpen = $state(false);
  let counterTreaty = $state<TreatyType>(offer.treatyType);
  let requested = $state<TreatySweeteners>(cloneSweeteners(offer.sweeteners));
  let offered = $state<TreatySweeteners>(emptySweeteners());

  $effect(() => {
    if (resolution?.offerId === offer.id && resolution.outcome === 'counter_rejected') {
      counterOpen = false;
    }
  });

  const treatyLabel = $derived(TREATY_STATUS_LABELS[offer.treatyType]);
  const acceptLabel = $derived(
    offer.cancelsAttacks && offer.attackOrdersToCancel > 0 ? 'Cancel Attacks & Accept' : 'Accept'
  );
  const counterTreatyOptions = $derived(
    offer.counterTreatyOptions.map((value) => ({
      value,
      label: TREATY_STATUS_LABELS[value],
    }))
  );

  const requestedValue = $derived(sweetenerValue(offer.proposerAssets, requested));
  const playerOfferedValue = $derived(sweetenerValue(offer.playerAssets, offered));

  const adjustedAiBudget = $derived(
    counterCompensationBudget(
      offer.treatyType,
      counterTreaty,
      offer.sweetenerValue,
      offer.proposerThresholdFactor ?? 1
    )
  );
  const acceptanceChance = $derived(
    counterOfferAcceptanceProbability(
      offer.treatyType,
      counterTreaty,
      offer.sweetenerValue,
      requestedValue,
      playerOfferedValue,
      offer.proposerThresholdFactor ?? 1
    )
  );
  const acceptancePercent = $derived(toPercent(acceptanceChance));
  const requiredPlayerCompensation = $derived(
    Math.max(0, Math.round((requestedValue - adjustedAiBudget) * 100) / 100)
  );

  function openCounter() {
    counterTreaty = offer.treatyType;
    requested = cloneSweeteners(offer.sweeteners);
    offered = emptySweeteners();
    counterOpen = true;
  }

  function submitCounter() {
    onCounter({
      treatyType: counterTreaty,
      sweeteners: clampSweetenersToAssets(offer.proposerAssets, requested),
      playerSweeteners: clampSweetenersToAssets(offer.playerAssets, offered),
    });
  }
</script>

<div class="modal-backdrop" role="presentation">
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="modal treaty-offer-modal"
    role="alertdialog"
    aria-modal="true"
    aria-label={offer.informational ? 'War declaration' : 'Diplomatic proposal'}
    tabindex="-1"
  >
    {#if offer.informational}
      <h4 class="offer-title">War Declaration from {offer.proposerName}</h4>
      <p class="offer-warning">
        {offer.proposerName} has declared war on you. Hostilities are not cancelled by this declaration
        and there is no option to prevent it.
      </p>
      <p class="offer-note">
        Your attacks against {offer.proposerName} remain active and combat will proceed as normal.
      </p>
      <div class="modal-actions">
        <button class="primary" onclick={onAcknowledge} disabled={loading}>Acknowledge</button>
      </div>
    {:else}
      <h4 class="offer-title">Diplomatic Proposal from {offer.proposerName}</h4>
      <p class="offer-treaty">
        {offer.proposerName} proposes a <strong>{treatyLabel}</strong>.
      </p>
      {#if offer.cancelsAttacks}
        <p class="offer-warning">
          {#if offer.attackOrdersToCancel > 0}
            Accepting will cancel all {offer.attackOrdersToCancel} of your attack orders against
            {offer.proposerName} and end hostilities.
          {:else}
            Accepting will end hostilities against {offer.proposerName}; any attacks you issue
            against them will be cancelled once the treaty is in force.
          {/if}
        </p>
        <p class="offer-note">
          After acceptance, relations improve over several turns and {offer.proposerName} will not change
          the treaty or attack you unless it is violated.
        </p>
      {:else}
        <p class="offer-note">
          This agreement does not stop hostilities; your attacks remain active.
        </p>
      {/if}

      <OfferCard
        side="opponent"
        heading="{offer.proposerName}'s offer"
        badge="AI OFFER"
        direction="{offer.proposerName} → You"
        treatyPrefix="{offer.proposerName} proposes"
        {treatyLabel}
      >
        <SweetenerEditor
          assets={offer.proposerAssets}
          sweeteners={offer.sweeteners}
          readonly
          sectionLabel="{offer.proposerName} gives you"
        />
        <p class="offer-value">
          Total standing value: {offer.sweetenerValue}
          {#if offer.standingGap > 0}
            (threshold gap: {offer.standingGap})
          {/if}
        </p>
      </OfferCard>

      {#if resolution?.offerId === offer.id && resolution.outcome === 'counter_rejected'}
        <p class="counter-rejected">{resolution.message}</p>
      {/if}

      {#if !counterOpen}
        <div class="modal-actions">
          <button class="primary" onclick={onAccept} disabled={loading}>{acceptLabel}</button>
          <button class="secondary" onclick={onDecline} disabled={loading}>Decline</button>
          {#if offer.canCounter}
            <button class="secondary" onclick={openCounter} disabled={loading}>Counter Offer</button
            >
          {/if}
        </div>
        {#if !offer.canCounter && offer.counterAttempted}
          <p class="offer-note counter-used">Counter-offer already attempted.</p>
        {/if}
      {:else}
        <OfferCard
          side="player"
          heading="Your counter-offer"
          badge="YOUR OFFER"
          direction="You → {offer.proposerName}"
          treatyPrefix="You propose"
          treatyType={counterTreaty}
          treatyOptions={counterTreatyOptions}
          onTreatyChange={(value) => (counterTreaty = value as TreatyType)}
          treatyDisabled={loading}
        >
          <div class="requested-section">
            <SweetenerEditor
              assets={offer.proposerAssets}
              sweeteners={requested}
              creditsLabel="Requested credits"
              sectionLabel="You ask {offer.proposerName} for"
              disabled={loading}
              onChange={(value) => (requested = value)}
            />
          </div>
          <div class="player-section">
            <SweetenerEditor
              assets={offer.playerAssets}
              sweeteners={offered}
              creditsLabel="Offered credits"
              sectionLabel="You give {offer.proposerName}"
              disabled={loading}
              onChange={(value) => (offered = value)}
            />
          </div>
          <div class="counter-summary">
            <p class="counter-value">
              Requested compensation: <strong>{requestedValue}</strong> standing
            </p>
            <p class="counter-value">
              Offered compensation: <strong>{playerOfferedValue}</strong> standing
            </p>
            <p class="counter-value">
              Adjusted AI budget: <strong>{adjustedAiBudget}</strong> standing
              {#if adjustedAiBudget < 0}
                <span class="counter-hint">
                  (you must offer at least {requiredPlayerCompensation} net compensation)
                </span>
              {/if}
            </p>
            <p class="counter-value">
              AI acceptance chance: <strong>{acceptancePercent}%</strong>
            </p>
          </div>
          <div class="modal-actions">
            <button class="primary" onclick={submitCounter} disabled={loading}
              >Send Counter-Offer</button
            >
            <button class="secondary" onclick={() => (counterOpen = false)} disabled={loading}>
              Back
            </button>
          </div>
        </OfferCard>
      {/if}
    {/if}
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
    width: min(560px, calc(100vw - 2rem));
    max-height: 90vh;
    overflow-y: auto;
    padding: 1.1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
    font-family: monospace;
    color: #c9d1d9;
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
    margin: 0 0 0.7rem;
    font-size: 0.72rem;
    color: #8b9bb0;
    line-height: 1.4;
  }

  .offer-value {
    margin: 0.35rem 0 0;
    font-size: 0.72rem;
    color: #8b9bb0;
  }

  .counter-rejected {
    margin: 0 0 0.6rem;
    font-size: 0.75rem;
    color: #f85149;
    line-height: 1.4;
  }

  .modal-actions {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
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

  .counter-summary {
    margin-top: 0.4rem;
    padding-top: 0.4rem;
    border-top: 1px solid #21262d;
  }

  .counter-value {
    font-size: 0.75rem;
    color: #c5d0de;
    margin: 0.25rem 0;
  }

  .counter-hint {
    color: #6e7681;
    font-size: 0.68rem;
  }

  .counter-used {
    text-align: center;
    margin-top: 0.4rem;
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw;
    }
  }
</style>
