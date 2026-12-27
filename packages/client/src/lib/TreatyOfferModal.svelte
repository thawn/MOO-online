<script lang="ts">
  import type {
    CounterTreatyOffer,
    PendingTreatyOffer,
    TreatyOfferResolution,
    TreatyType,
  } from '@mooo/shared';
  import {
    counterCompensationBudget,
    counterOfferAcceptanceProbability,
    standingDeltaFromCredits,
  } from '@mooo/shared';
  import { TREATY_STATUS_LABELS } from './diplomacy.js';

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
  let counterCredits = $state<number>(offer.sweeteners.credits);
  let counterTechIds = $state<number[]>([...offer.sweeteners.techIds]);
  let counterPlanetIds = $state<number[]>([...offer.sweeteners.planetIds]);
  let playerCredits = $state<number>(0);
  let playerTechIds = $state<number[]>([]);
  let playerPlanetIds = $state<number[]>([]);

  $effect(() => {
    if (resolution?.offerId === offer.id && resolution.outcome === 'counter_rejected') {
      counterOpen = false;
    }
  });

  const treatyLabel = $derived(TREATY_STATUS_LABELS[offer.treatyType]);
  const acceptLabel = $derived(
    offer.cancelsAttacks && offer.attackOrdersToCancel > 0 ? 'Cancel Attacks & Accept' : 'Accept'
  );

  const sweetenerItems = $derived.by(() => {
    const items: string[] = [];
    if (offer.sweeteners.credits > 0) {
      items.push(`${offer.sweeteners.credits} credits`);
    }
    for (const techId of offer.sweeteners.techIds) {
      const tech = offer.proposerAssets.techs.find((t) => t.id === techId);
      items.push(`Technology: ${tech?.name ?? `#${techId}`}`);
    }
    for (const planetId of offer.sweeteners.planetIds) {
      const planet = offer.proposerAssets.planets.find((p) => p.id === planetId);
      items.push(`Planet: ${planet?.name ?? `#${planetId}`}`);
    }
    return items;
  });

  const requestedValue = $derived.by(() => {
    let value = standingDeltaFromCredits(counterCredits, offer.proposerAssets.recipientIncome);
    for (const techId of counterTechIds) {
      value += offer.proposerAssets.techs.find((t) => t.id === techId)?.standingValue ?? 0;
    }
    for (const planetId of counterPlanetIds) {
      value += offer.proposerAssets.planets.find((p) => p.id === planetId)?.standingValue ?? 0;
    }
    return Math.round(value * 100) / 100;
  });

  const playerOfferedValue = $derived.by(() => {
    let value = standingDeltaFromCredits(playerCredits, offer.playerAssets.recipientIncome);
    for (const techId of playerTechIds) {
      value += offer.playerAssets.techs.find((t) => t.id === techId)?.standingValue ?? 0;
    }
    for (const planetId of playerPlanetIds) {
      value += offer.playerAssets.planets.find((p) => p.id === planetId)?.standingValue ?? 0;
    }
    return Math.round(value * 100) / 100;
  });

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
  const acceptancePercent = $derived(Math.round(acceptanceChance * 100));
  const requiredPlayerCompensation = $derived(
    Math.max(0, Math.round((requestedValue - adjustedAiBudget) * 100) / 100)
  );

  function openCounter() {
    counterTreaty = offer.treatyType;
    counterCredits = offer.sweeteners.credits;
    counterTechIds = [...offer.sweeteners.techIds];
    counterPlanetIds = [...offer.sweeteners.planetIds];
    playerCredits = 0;
    playerTechIds = [];
    playerPlanetIds = [];
    counterOpen = true;
  }

  function toggleTech(id: number) {
    counterTechIds = counterTechIds.includes(id)
      ? counterTechIds.filter((x) => x !== id)
      : [...counterTechIds, id];
  }

  function togglePlanet(id: number) {
    counterPlanetIds = counterPlanetIds.includes(id)
      ? counterPlanetIds.filter((x) => x !== id)
      : [...counterPlanetIds, id];
  }

  function togglePlayerTech(id: number) {
    playerTechIds = playerTechIds.includes(id)
      ? playerTechIds.filter((x) => x !== id)
      : [...playerTechIds, id];
  }

  function togglePlayerPlanet(id: number) {
    playerPlanetIds = playerPlanetIds.includes(id)
      ? playerPlanetIds.filter((x) => x !== id)
      : [...playerPlanetIds, id];
  }

  function submitCounter() {
    const credits = Math.max(
      0,
      Math.min(offer.proposerAssets.credits, Math.floor(Number(counterCredits) || 0))
    );
    const offeredCredits = Math.max(
      0,
      Math.min(offer.playerAssets.credits, Math.floor(Number(playerCredits) || 0))
    );
    onCounter({
      treatyType: counterTreaty,
      sweeteners: {
        credits,
        techIds: [...counterTechIds],
        planetIds: [...counterPlanetIds],
      },
      playerSweeteners: {
        credits: offeredCredits,
        techIds: [...playerTechIds],
        planetIds: [...playerPlanetIds],
      },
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

      <div class="sweetener-section">
        <span class="section-label">Compensation offered:</span>
        {#if sweetenerItems.length > 0}
          <ul class="sweetener-list">
            {#each sweetenerItems as item}
              <li>{item}</li>
            {/each}
          </ul>
          <span class="sweetener-value">
            Total standing value: {offer.sweetenerValue}
            {#if offer.standingGap > 0}
              (threshold gap: {offer.standingGap})
            {/if}
          </span>
        {:else}
          <p class="offer-note">No compensation offered.</p>
        {/if}
      </div>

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
        <div class="counter-form">
          <h5>Counter-Offer</h5>
          <label class="counter-row">
            Treaty
            <select bind:value={counterTreaty} disabled={loading}>
              {#each offer.counterTreatyOptions as option}
                <option value={option}>{TREATY_STATUS_LABELS[option]}</option>
              {/each}
            </select>
          </label>
          <div class="counter-compensation-section requested-section">
            <span class="section-label">Compensation requested from {offer.proposerName}</span>
            <label class="counter-row">
              Requested credits
              <input
                type="number"
                min="0"
                max={offer.proposerAssets.credits}
                bind:value={counterCredits}
                disabled={loading}
              />
              <span class="counter-hint">/ {offer.proposerAssets.credits}</span>
            </label>
            {#if offer.proposerAssets.techs.length > 0}
              <div class="counter-group">
                <span class="section-label">Technologies</span>
                {#each offer.proposerAssets.techs as tech (tech.id)}
                  <label class="counter-check">
                    <input
                      type="checkbox"
                      checked={counterTechIds.includes(tech.id)}
                      onchange={() => toggleTech(tech.id)}
                      disabled={loading}
                    />
                    {tech.name} (+{tech.standingValue})
                  </label>
                {/each}
              </div>
            {/if}
            {#if offer.proposerAssets.planets.length > 0}
              <div class="counter-group">
                <span class="section-label">Planets</span>
                {#each offer.proposerAssets.planets as planet (planet.id)}
                  <label class="counter-check">
                    <input
                      type="checkbox"
                      checked={counterPlanetIds.includes(planet.id)}
                      onchange={() => togglePlanet(planet.id)}
                      disabled={loading}
                    />
                    {planet.name} (pop {planet.population}, +{planet.standingValue})
                  </label>
                {/each}
              </div>
            {/if}
            <p class="counter-value">
              Requested compensation: <strong>{requestedValue}</strong> standing
            </p>
          </div>
          <div class="counter-compensation-section player-section">
            <span class="section-label">Your compensation</span>
            <label class="counter-row">
              Offered credits
              <input
                type="number"
                min="0"
                max={offer.playerAssets.credits}
                bind:value={playerCredits}
                disabled={loading}
              />
              <span class="counter-hint">/ {offer.playerAssets.credits}</span>
            </label>
            {#if offer.playerAssets.techs.length > 0}
              <div class="counter-group">
                <span class="section-label">Technologies</span>
                {#each offer.playerAssets.techs as tech (tech.id)}
                  <label class="counter-check">
                    <input
                      type="checkbox"
                      checked={playerTechIds.includes(tech.id)}
                      onchange={() => togglePlayerTech(tech.id)}
                      disabled={loading}
                    />
                    {tech.name} (+{tech.standingValue})
                  </label>
                {/each}
              </div>
            {/if}
            {#if offer.playerAssets.planets.length > 0}
              <div class="counter-group">
                <span class="section-label">Planets</span>
                {#each offer.playerAssets.planets as planet (planet.id)}
                  <label class="counter-check">
                    <input
                      type="checkbox"
                      checked={playerPlanetIds.includes(planet.id)}
                      onchange={() => togglePlayerPlanet(planet.id)}
                      disabled={loading}
                    />
                    {planet.name} (pop {planet.population}, +{planet.standingValue})
                  </label>
                {/each}
              </div>
            {/if}
            <p class="counter-value">
              Offered compensation: <strong>{playerOfferedValue}</strong> standing
            </p>
          </div>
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
          <div class="modal-actions">
            <button class="primary" onclick={submitCounter} disabled={loading}
              >Send Counter-Offer</button
            >
            <button class="secondary" onclick={() => (counterOpen = false)} disabled={loading}>
              Back
            </button>
          </div>
        </div>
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
    width: min(520px, calc(100vw - 2rem));
    max-height: 90vh;
    overflow-y: auto;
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
    margin: 0 0 0.7rem;
    font-size: 0.72rem;
    color: #8b9bb0;
    line-height: 1.4;
  }

  .sweetener-section {
    margin: 0.4rem 0 0.8rem;
    padding: 0.5rem;
    border: 1px solid #21262d;
    border-radius: 4px;
  }

  .section-label {
    display: block;
    font-size: 0.7rem;
    color: #8b9bb0;
    text-transform: uppercase;
    margin-bottom: 0.25rem;
  }

  .sweetener-list {
    margin: 0.2rem 0;
    padding-left: 1.1rem;
    font-size: 0.78rem;
    color: #c5d0de;
  }

  .sweetener-value {
    font-size: 0.7rem;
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

  .counter-form {
    margin-top: 0.6rem;
    padding-top: 0.6rem;
    border-top: 1px solid #21262d;
  }

  .counter-form h5 {
    margin: 0 0 0.4rem;
    font-size: 0.8rem;
    color: #e6edf3;
  }

  .counter-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: #c5d0de;
    margin-bottom: 0.35rem;
  }

  .counter-row select,
  .counter-row input[type='number'] {
    background: #161b22;
    color: #e6edf3;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.15rem 0.3rem;
    font-size: 0.75rem;
  }

  .counter-row input[type='number'] {
    width: 100px;
  }

  .counter-hint {
    color: #6e7681;
    font-size: 0.68rem;
  }

  .counter-group {
    margin-bottom: 0.4rem;
  }

  .counter-check {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.75rem;
    color: #c5d0de;
    margin-left: 0.4rem;
  }

  .counter-value {
    font-size: 0.75rem;
    color: #c5d0de;
    margin: 0.4rem 0 0.6rem;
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
