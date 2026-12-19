<script lang="ts">
  import { ArrowRight, TriangleExclamationPoint, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { modalClose } from './modalClose.js';
  import type {
    Player,
    PlayerPublic,
    DiplomaticState,
    Tech,
    PlayerMaxTechLevels,
    TreatyBreakEvent,
  } from '@mooo/shared';
  import {
    computeTradeStandingDelta,
    computeMeanNextLevelCost,
    getTreatyBreakingPenalty,
    TREATY_COOLDOWN_TURNS,
    TREATY_BREAKING_PENALTY,
  } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore } from '../stores/gameStore.js';

  let {
    player,
    opponent,
    diplomaticState,
    researchedTechs,
    researchedTechIds,
    creditsIncomePerTurn = 0,
    gameOver,
    treatyBreakEvent,
    onClose,
  }: {
    player: Player | null;
    opponent: PlayerPublic;
    diplomaticState: DiplomaticState;
    researchedTechs: Tech[];
    researchedTechIds: number[];
    creditsIncomePerTurn?: number;
    gameOver?: boolean;
    treatyBreakEvent?: TreatyBreakEvent | null;
    onClose: () => void;
  } = $props();

  let sending = $state(false);
  let sharingMap = $state(new Map<number, boolean>());
  let trading = $state(false);
  let creditAmount = $state(50);
  let statusMessage = $state('');
  let statusType = $state<'success' | 'error'>('success');

  const maxSend = $derived(Math.max(1, Math.floor(player?.credits ?? 0)));
  const maxTribute = $derived(Math.max(1, Math.floor(creditsIncomePerTurn)));
  const stand = $derived(diplomaticState.standing);
  const barWidth = $derived(`${Math.max(5, Math.min(95, (stand + 100) * 0.5))}%`);
  const stateClass = $derived(diplomaticState.state);
  const unsharedTechs = $derived(
    researchedTechs.filter(
      (t) =>
        researchedTechIds.includes(t.id) &&
        !diplomaticState.techsShared.includes(t.id) &&
        !diplomaticState.opponentTechIds.includes(t.id)
    )
  );

  // Trade tech state
  let tradeWanted = $state('');
  let tradeOffered = $state('');
  let tradeCreditAmount = $state(0);

  // Techs the opponent has that are visible (candidates to want)
  const opponentOwnedTechs = $derived(
    researchedTechs.filter(
      (t) =>
        diplomaticState.opponentTechIds.includes(t.id) &&
        !researchedTechIds.includes(t.id) &&
        !diplomaticState.techsShared.includes(t.id)
    )
  );

  // Compute preview standing delta for selected trade
  const tradePreview = $derived.by(() => {
    const wantedTech = opponentOwnedTechs.find((t) => String(t.id) === String(tradeWanted));
    const offeredTech = unsharedTechs.find((t) => String(t.id) === String(tradeOffered));
    if (!wantedTech || !offeredTech || !researchedTechs.length) return null;
    const maxLevels: PlayerMaxTechLevels = {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
    };
    for (const t of researchedTechs) {
      maxLevels[t.category] = Math.max(maxLevels[t.category], t.level);
    }
    const meanCost = computeMeanNextLevelCost(researchedTechs, maxLevels);
    const delta = computeTradeStandingDelta(wantedTech.cost, offeredTech.cost, stand, meanCost);
    return {
      delta,
      maxCredits: Math.floor(wantedTech.cost / 2),
      askedCost: wantedTech.cost,
      offeredCost: offeredTech.cost,
      meanCost,
    };
  });

  const atWar = $derived(stand < -30);
  const canTrade = $derived(!!tradePreview && !atWar && !trading && !gameOver);

  // Tribute state
  let tributing = $state(false);
  let breakingTribute = $state(false);
  let tributeAmount = $state(50);
  let tributeDuration = $state(3);
  const tributeTotalCost = $derived(tributeAmount * tributeDuration);
  const hasActiveTribute = $derived(!!diplomaticState.activeTribute);
  const canTribute = $derived(
    tributeAmount >= 1 &&
      tributeAmount <= maxTribute &&
      tributeDuration >= 1 &&
      tributeDuration <= 10 &&
      !tributing &&
      !atWar &&
      !hasActiveTribute &&
      !gameOver &&
      (player?.credits ?? 0) >= tributeTotalCost
  );

  async function handleSendCredits() {
    if (!player || sending || !Number.isInteger(creditAmount) || creditAmount <= 0) return;
    sending = true;
    statusMessage = '';
    try {
      const res = await api.sendCredits({
        currentPlayer: player.id,
        opponentId: opponent.id,
        amount: creditAmount,
      });
      gameStore.updateCredits(res.creditsRemaining);
      gameStore.updateStanding(opponent.id, res.standingDelta);
      statusType = 'success';
      statusMessage = `Credits sent! Standing +${res.standingDelta}.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to send credits';
    } finally {
      sending = false;
      setTimeout(() => {
        statusMessage = '';
      }, 3000);
    }
  }

  async function handleShareTech(techId: number) {
    if (!player || sharingMap.get(techId) || gameOver) return;
    sharingMap = new Map([...sharingMap, [techId, true]]);
    statusMessage = '';
    try {
      const res = await api.shareTech({
        currentPlayer: player.id,
        opponentId: opponent.id,
        techId,
      });
      gameStore.updateStanding(opponent.id, res.standingDelta);
      gameStore.addSharedTech(opponent.id, techId);
      statusType = 'success';
      statusMessage = `Technology shared! Standing +${res.standingDelta}.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to share tech';
    } finally {
      sharingMap = new Map([...sharingMap, [techId, false]]);
      setTimeout(() => {
        statusMessage = '';
      }, 3000);
    }
  }

  async function handleTradeTech() {
    if (!player || !canTrade) return;
    trading = true;
    statusMessage = '';
    try {
      const res = await api.tradeTech({
        currentPlayer: player.id,
        opponentId: opponent.id,
        techIdWanted: parseInt(tradeWanted),
        techIdOffered: parseInt(tradeOffered),
        creditAmount: tradeCreditAmount ?? 0,
      });
      gameStore.applyTradeResult(opponent.id, res, parseInt(tradeWanted), parseInt(tradeOffered));
      if (res.accepted) {
        statusType = 'success';
        statusMessage = `Trade accepted! Standing ${res.standingDelta >= 0 ? '+' : ''}${res.standingDelta}.`;
      } else {
        statusType = 'error';
        statusMessage = `Trade rejected.${res.minCreditsNeeded ? ` Need at least ${res.minCreditsNeeded} credits sweetener.` : ''}`;
      }
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Trade failed';
    } finally {
      trading = false;
      setTimeout(() => {
        statusMessage = '';
      }, 4000);
    }
  }

  async function handleOfferTribute() {
    if (!player || tributing || !canTribute) return;
    tributing = true;
    statusMessage = '';
    try {
      const res = await api.offerTribute({
        currentPlayer: player.id,
        opponentId: opponent.id,
        amountPerTurn: tributeAmount,
        duration: tributeDuration,
      });
      const tribute: import('@mooo/shared').ActiveTribute = {
        payerId: player.id,
        recipientId: opponent.id,
        amountPerTurn: res.perTurnCredits,
        turnsRemaining: res.duration,
      };
      gameStore.updateCredits((player.credits ?? 0) - tributeTotalCost);
      gameStore.applyTributeResult(opponent.id, res.immediateStandingDelta, tribute);
      statusType = 'success';
      statusMessage = `Tribute established! Standing +${res.immediateStandingDelta} now. ${res.perTurnCredits} credits/turn for ${res.duration} turns.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to offer tribute';
    } finally {
      tributing = false;
      setTimeout(() => {
        statusMessage = '';
      }, 4000);
    }
  }

  async function handleBreakTribute() {
    if (!player || breakingTribute || !hasActiveTribute) return;
    breakingTribute = true;
    statusMessage = '';
    try {
      const res = await api.breakTribute({
        currentPlayer: player.id,
        opponentId: opponent.id,
      });
      gameStore.applyBreakTribute(opponent.id);
      statusType = res.penalty < 0 ? 'error' : 'success';
      statusMessage = `Tribute broken. Standing ${res.penalty}.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to break tribute';
    } finally {
      breakingTribute = false;
      setTimeout(() => {
        statusMessage = '';
      }, 3000);
    }
  }

  // Treaty state
  let offeringTreaty = $state(false);
  let breakingTreaty = $state(false);
  let selectedTreaty = $state('');
  const hasActiveTreaty = $derived(!!diplomaticState.treaty);
  const currentTurn = $derived(player?.turn ?? 0);
  const cooldownRemaining = $derived(
    diplomaticState.lastProposalTurn
      ? Math.max(0, TREATY_COOLDOWN_TURNS - (currentTurn - diplomaticState.lastProposalTurn))
      : 0
  );
  const canOfferTreaty = $derived(
    selectedTreaty && !offeringTreaty && !gameOver && cooldownRemaining === 0
  );
  const canBreakCurrentTreaty = $derived(
    hasActiveTreaty && diplomaticState.treaty !== 'war' && !breakingTreaty && !gameOver
  );

  const treatyOptions: Array<{ value: string; label: string; requiresState: string[] }> = [
    { value: 'war', label: 'Declare War', requiresState: [] },
    { value: 'ceasefire', label: 'Ceasefire', requiresState: ['war'] },
    { value: 'peace', label: 'Peace', requiresState: ['war', 'ceasefire'] },
    { value: 'non_aggression', label: 'Non-Aggression Pact', requiresState: [] },
    { value: 'mutual_defense', label: 'Mutual Defense Pact', requiresState: [] },
    { value: 'alliance', label: 'Alliance', requiresState: [] },
    { value: 'trade', label: 'Trade Agreement', requiresState: [] },
  ];

  const availableTreaties = $derived(
    treatyOptions.filter((t) => {
      if (t.value === 'trade')
        return diplomaticState.treaty !== 'war' && !diplomaticState.tradeActive;
      if (t.requiresState.length === 0) return true;
      return t.requiresState.includes(diplomaticState.treaty ?? 'none');
    })
  );

  const breakingPenalty = $derived(
    diplomaticState.treaty ? Math.abs(TREATY_BREAKING_PENALTY[diplomaticState.treaty] ?? 0) : 0
  );

  async function handleOfferTreaty() {
    if (!player || !selectedTreaty || offeringTreaty) return;
    offeringTreaty = true;
    statusMessage = '';
    try {
      const res = await api.offerTreaty({
        currentPlayer: player.id,
        opponentId: opponent.id,
        treatyType: selectedTreaty as import('@mooo/shared').TreatyType,
      });
      gameStore.applyOfferTreaty(
        opponent.id,
        res.accepted,
        res.treatyType,
        res.standingDelta,
        currentTurn + 1
      );
      if (res.accepted) {
        statusType = 'success';
        const label =
          treatyOptions.find((t) => t.value === res.treatyType)?.label ?? res.treatyType;
        statusMessage = `${label} established! Standing ${res.standingDelta >= 0 ? '+' : ''}${res.standingDelta}.`;
      } else {
        statusType = 'error';
        const label =
          treatyOptions.find((t) => t.value === selectedTreaty)?.label ?? selectedTreaty;
        statusMessage = `${label} offer declined.`;
      }
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Treaty offer failed';
    } finally {
      offeringTreaty = false;
      selectedTreaty = '';
      setTimeout(() => {
        statusMessage = '';
      }, 4000);
    }
  }

  async function handleBreakTreatyAction(trade = false) {
    if (
      !player ||
      breakingTreaty ||
      (!trade && (!hasActiveTreaty || diplomaticState.treaty === 'war'))
    )
      return;
    breakingTreaty = true;
    statusMessage = '';
    try {
      const res = await api.breakTreaty({
        currentPlayer: player.id,
        opponentId: opponent.id,
        ...(trade ? { treatyType: 'trade' as const } : {}),
      });
      gameStore.applyBreakTreaty(opponent.id, trade ? 'trade' : undefined);
      statusType = 'error';
      statusMessage = `Treaty broken. Standing ${res.penalty}.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to break treaty';
    } finally {
      breakingTreaty = false;
      setTimeout(() => {
        statusMessage = '';
      }, 4000);
    }
  }

  function getStateLabel(s: string) {
    if (s === 'war') return 'At War';
    if (s === 'alert') return 'Tension';
    return 'Peace';
  }

  function getStateColor(s: number) {
    if (s >= 30) return '#3fb950';
    if (s >= 0) return '#58a6ff';
    if (s >= -30) return '#d29922';
    return '#f85149';
  }
</script>

<div class="modal-backdrop" role="presentation" use:modalClose={{ onClose }}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Diplomacy"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
  >
    <div class="modal-header">
      <h2>Diplomacy with {opponent.name}</h2>
      <button class="close-btn" onclick={onClose} aria-label="Close"
        ><Icon icon={X} size="1em" /></button
      >
    </div>

    {#if treatyBreakEvent}
      <div class="treaty-broken-banner">
        <span class="banner-icon"><Icon icon={TriangleExclamationPoint} size="1em" /></span>
        <div class="banner-content">
          <span class="banner-text">
            <strong>{treatyBreakEvent.breakerName}</strong> has broken the
            <strong class="treaty-name">{treatyBreakEvent.treatyType}</strong> treaty!
          </span>
          <span class="banner-standing">
            Standing: {treatyBreakEvent.standingBeforeBreak > 0
              ? '+'
              : ''}{treatyBreakEvent.standingBeforeBreak}
            <Icon icon={ArrowRight} size="1em" />
            {treatyBreakEvent.standingAfterBreak > 0
              ? '+'
              : ''}{treatyBreakEvent.standingAfterBreak}
          </span>
          <span class="banner-reason">
            {treatyBreakEvent.reason === 'combat'
              ? 'Combat losses affected standings'
              : treatyBreakEvent.reason === 'ally_combat'
                ? 'Allied combat affected standings'
                : treatyBreakEvent.reason === 'tribute_ended'
                  ? 'Tribute agreement ended'
                  : 'Standing decayed over time'}
          </span>
        </div>
      </div>
    {/if}

    <div class="standing-section">
      <div class="standing-label">
        <span class="state-badge {stateClass}">{getStateLabel(stateClass)}</span>
        <span class="standing-number">{stand}</span>
      </div>
      <div class="standing-bar">
        <div
          class="standing-fill"
          style="width: {barWidth}; background: {getStateColor(stand)};"
        ></div>
      </div>
      <div class="standing-range">
        <span>-100</span>
        <span>0</span>
        <span>+100</span>
      </div>
    </div>

    <div class="action-section">
      <h3>Send Credits</h3>
      <div class="send-credits-row">
        <input
          type="range"
          min={1}
          max={maxSend}
          bind:value={creditAmount}
          disabled={sending || !player}
        />
        <span class="credit-display">{creditAmount} credits</span>
        <button
          class="action-btn {sending ? 'disabled' : ''}"
          onclick={handleSendCredits}
          disabled={sending || !player || creditAmount > maxSend}
        >
          {sending ? 'Sending...' : 'Send'}
        </button>
      </div>
      <span class="hint"
        >Max: {maxSend} credits (your full balance). Standing gain depends on opponent's income.</span
      >
    </div>

    {#if unsharedTechs.length > 0 && !gameOver}
      <div class="action-section">
        <h3>Share Technology</h3>
        <span class="hint"
          >Grant tech to {opponent.name}. Both keep it. +{Math.max(
            2,
            Math.round(unsharedTechs[0]?.cost / 20) ?? 2
          )} standing (varies by cost).</span
        >
        <div class="tech-list">
          {#each unsharedTechs as tech (tech.id)}
            <div class="tech-row">
              <span class="tech-name">{tech.name}</span>
              <span class="tech-detail">({tech.category} L{tech.level})</span>
              <button
                class="share-btn {sharingMap.get(tech.id) ? 'disabled' : ''}"
                onclick={() => handleShareTech(tech.id)}
                disabled={sharingMap.get(tech.id) ?? false}
              >
                {sharingMap.get(tech.id) ? 'Sharing...' : 'Share'}
              </button>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    {#if !gameOver}
      <div class="action-section">
        <h3>Tribute</h3>
        {#if hasActiveTribute}
          <div class="tribute-active">
            <span>Active tribute: {diplomaticState.activeTribute!.amountPerTurn} credits/turn</span>
            <span class="tribute-detail"
              >{diplomaticState.activeTribute!.turnsRemaining} turns remaining</span
            >
            <button
              class="action-btn break-btn"
              onclick={handleBreakTribute}
              disabled={breakingTribute}
            >
              {breakingTribute ? 'Breaking...' : 'Break Tribute'}
            </button>
          </div>
          <span class="hint"
            >Breaking will penalize standing by twice the gain received so far.</span
          >
        {:else if atWar}
          <div class="status error">Cannot offer tribute while at war</div>
        {:else}
          <span class="hint"
            >Pledge credits/turn for a set duration. Standing gain is split: 30% immediate, 70% per
            turn.</span
          >
          <div class="tribute-row">
            <input
              type="range"
              min={1}
              max={maxTribute}
              bind:value={tributeAmount}
              disabled={tributing}
            />
            <span class="credit-display">{tributeAmount}</span>
          </div>
          <div class="tribute-row">
            <span class="tribute-label">Duration:</span>
            <select bind:value={tributeDuration} disabled={tributing}>
              {#each Array.from({ length: 10 }, (_, i) => i + 1) as d}
                <option value={d}>{d} {d === 1 ? 'turn' : 'turns'}</option>
              {/each}
            </select>
          </div>
          <div class="tribute-preview">
            <span>Total cost: {tributeTotalCost} credits</span>
          </div>
          <button
            class="action-btn {!canTribute ? 'disabled' : ''}"
            onclick={handleOfferTribute}
            disabled={!canTribute}
          >
            {tributing ? 'Offering...' : 'Offer Tribute'}
          </button>
        {/if}
      </div>
    {/if}

    {#if !gameOver}
      <div class="action-section">
        <h3>Treaties</h3>
        {#if hasActiveTreaty && diplomaticState.treaty !== 'trade'}
          <div class="treaty-active">
            <span class="treaty-label"
              >Active: {treatyOptions.find((t) => t.value === diplomaticState.treaty)?.label ??
                diplomaticState.treaty}</span
            >
            {#if diplomaticState.treaty === 'war'}
              <span class="treaty-hint"
                >War cannot be broken directly — offer a ceasefire or peace instead.</span
              >
            {:else}
              <button
                class="action-btn break-btn"
                onclick={() => handleBreakTreatyAction()}
                disabled={breakingTreaty}
              >
                {breakingTreaty
                  ? 'Breaking...'
                  : breakingPenalty > 0
                    ? `Break Treaty (-${breakingPenalty} standing)`
                    : 'Break Treaty'}
              </button>
            {/if}
          </div>
        {/if}
        {#if diplomaticState.tradeActive}
          <div class="treaty-active">
            <span class="treaty-label">Active: Trade Agreement</span>
            <span class="treaty-hint"
              >Trade income for {opponent.name}: +{(
                diplomaticState.partnerTradeIncome ?? 0
              ).toFixed(1)}/turn</span
            >
            <button
              class="action-btn break-btn"
              onclick={() => handleBreakTreatyAction(true)}
              disabled={breakingTreaty}
              >Break Trade Agreement ({getTreatyBreakingPenalty('trade')} standing)</button
            >
          </div>
        {/if}
        <span class="hint">
          {#if cooldownRemaining > 0}
            Cooldown active. Next proposal available in {cooldownRemaining} turn{cooldownRemaining ===
            1
              ? ''
              : 's'}.
          {:else}
            Propose a treaty. Acceptance probability depends on your standing with {opponent.name}.
          {/if}
        </span>
        <div class="treaty-row">
          <select bind:value={selectedTreaty} disabled={offeringTreaty || cooldownRemaining > 0}>
            <option value="">Select treaty type...</option>
            {#each availableTreaties as treaty (treaty.value)}
              <option value={treaty.value}>{treaty.label}</option>
            {/each}
          </select>
          <button
            class="action-btn {!canOfferTreaty ? 'disabled' : ''}"
            onclick={handleOfferTreaty}
            disabled={!canOfferTreaty}
          >
            {offeringTreaty ? 'Offering...' : 'Propose Treaty'}
          </button>
        </div>
      </div>
    {/if}

    {#if !gameOver}
      <div class="action-section">
        <h3>Trade Technology</h3>
        <span class="hint"
          >Exchange a tech for one of {opponent.name}'s. Credits can sweeten the deal.</span
        >
        {#if atWar}
          <div class="status error">Cannot trade while at war</div>
        {:else}
          <div class="trade-row">
            <select bind:value={tradeWanted} disabled={trading}>
              <option value="">Pick tech to receive...</option>
              {#each opponentOwnedTechs as tech (tech.id)}
                <option value={tech.id}
                  >{tech.name} ({tech.category} L{tech.level}, cost {tech.cost})</option
                >
              {/each}
            </select>
          </div>
          <div class="trade-row">
            <select bind:value={tradeOffered} disabled={trading}>
              <option value="">Pick tech to offer...</option>
              {#each unsharedTechs as tech (tech.id)}
                <option value={tech.id}
                  >{tech.name} ({tech.category} L{tech.level}, cost {tech.cost})</option
                >
              {/each}
            </select>
          </div>
          {#if tradePreview}
            <div class="trade-preview">
              <span>Standing: {tradePreview.delta >= 0 ? '+' : ''}{tradePreview.delta}</span>
              <span>Max sweetener: {tradePreview.maxCredits} credits</span>
            </div>
            <div class="trade-credits-row">
              <input
                type="range"
                min={0}
                max={tradePreview.maxCredits}
                bind:value={tradeCreditAmount}
                disabled={trading || tradePreview.delta >= 0}
              />
              <span class="credit-display">{tradeCreditAmount} credits</span>
            </div>
          {/if}
          <button
            class="action-btn {!canTrade ? 'disabled' : ''}"
            onclick={handleTradeTech}
            disabled={!canTrade}
          >
            {trading ? 'Trading...' : 'Trade'}
          </button>
        {/if}
      </div>
    {/if}

    {#if statusMessage}
      <div class="status {statusType}">{statusMessage}</div>
    {/if}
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
    z-index: 1000;
  }

  .modal {
    width: min(90%, 600px);
    max-height: 85vh;
    overflow-y: auto;
    padding: 1.5rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
    font-family: monospace;
    color: #c9d1d9;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e6edf3;
  }

  .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.5rem;
    cursor: pointer;
    padding: 0 0.3rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }

  .standing-section {
    margin-bottom: 1.5rem;
  }

  .standing-label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
  }

  .state-badge {
    font-size: 0.7rem;
    padding: 0.15rem 0.5rem;
    border-radius: 3px;
    font-weight: bold;
    text-transform: uppercase;
  }

  .state-badge.war {
    color: #f85149;
    background: rgba(248, 81, 73, 0.15);
  }

  .state-badge.alert {
    color: #d29922;
    background: rgba(210, 153, 34, 0.15);
  }

  .state-badge.peace {
    color: #3fb950;
    background: rgba(63, 185, 80, 0.15);
  }

  .standing-number {
    font-size: 0.85rem;
    font-weight: bold;
  }

  .standing-bar {
    height: 8px;
    background: #21262d;
    border-radius: 4px;
    overflow: hidden;
    position: relative;
  }

  .standing-fill {
    height: 100%;
    border-radius: 4px;
    transition: width 0.3s;
  }

  .standing-range {
    display: flex;
    justify-content: space-between;
    font-size: 0.6rem;
    color: #484f58;
    margin-top: 0.25rem;
  }

  .action-section {
    margin-bottom: 1.5rem;
  }

  .action-section h3 {
    font-size: 0.85rem;
    color: #e6edf3;
    margin: 0 0 0.5rem 0;
  }

  .hint {
    font-size: 0.65rem;
    color: #8b949e;
    display: block;
    margin-bottom: 0.5rem;
  }

  .send-credits-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .send-credits-row input[type='range'] {
    flex: 1;
  }

  .credit-display {
    font-size: 0.75rem;
    min-width: 5rem;
  }

  .action-btn {
    padding: 0.3rem 0.8rem;
    background: #238636;
    color: #fff;
    border: none;
    border-radius: 3px;
    cursor: pointer;
    font-size: 0.7rem;
    font-family: monospace;
  }

  .action-btn:hover:not(:disabled) {
    background: #2ea043;
  }

  .action-btn:disabled,
  .action-btn.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .tech-list {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    max-height: 200px;
    overflow-y: auto;
  }

  .tech-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.25rem 0;
    border-bottom: 1px solid #21262d;
  }

  .tech-name {
    flex: 1;
    font-size: 0.75rem;
  }

  .tech-detail {
    font-size: 0.6rem;
    color: #8b949e;
  }

  .share-btn {
    padding: 0.2rem 0.6rem;
    background: #1f6feb;
    color: #fff;
    border: none;
    border-radius: 3px;
    cursor: pointer;
    font-size: 0.65rem;
    font-family: monospace;
  }

  .share-btn:hover:not(:disabled) {
    background: #388bfd;
  }

  .share-btn:disabled,
  .share-btn.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .status {
    margin-top: 0.5rem;
    padding: 0.4rem 0.6rem;
    border-radius: 3px;
    font-size: 0.7rem;
  }

  .status.success {
    color: #3fb950;
    background: rgba(63, 185, 80, 0.1);
  }

  .status.error {
    color: #f85149;
    background: rgba(248, 81, 73, 0.1);
  }

  .trade-row {
    margin-bottom: 0.4rem;
  }

  .trade-row select {
    width: 100%;
    padding: 0.3rem 0.5rem;
    background: #161b22;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    font-size: 0.7rem;
    font-family: monospace;
  }

  .trade-preview {
    display: flex;
    gap: 1rem;
    font-size: 0.65rem;
    color: #8b949e;
    margin-bottom: 0.4rem;
  }

  .trade-credits-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }

  .trade-credits-row input[type='range'] {
    flex: 1;
  }

  .tribute-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.4rem;
  }

  .tribute-row input[type='range'] {
    flex: 1;
  }

  .tribute-row select {
    padding: 0.3rem 0.5rem;
    background: #161b22;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    font-size: 0.7rem;
    font-family: monospace;
    width: 8rem;
  }

  .tribute-label {
    font-size: 0.75rem;
    min-width: 4rem;
  }

  .tribute-active {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
    font-size: 0.75rem;
  }

  .tribute-detail {
    font-size: 0.7rem;
    color: #8b949e;
  }

  .tribute-preview {
    font-size: 0.65rem;
    color: #8b949e;
    margin-bottom: 0.5rem;
  }

  .break-btn {
    background: #da3633;
  }

  .break-btn:hover:not(:disabled) {
    background: #f85149;
  }

  .treaty-active {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
    font-size: 0.75rem;
  }

  .treaty-label {
    font-weight: bold;
    color: #3fb950;
  }

  .treaty-hint {
    font-size: 0.65rem;
    color: #8b949e;
    display: block;
    margin-bottom: 0.5rem;
  }

  .treaty-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .treaty-row select {
    flex: 1;
    padding: 0.3rem 0.5rem;
    background: #161b22;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    font-size: 0.7rem;
    font-family: monospace;
  }

  .treaty-broken-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem;
    margin-bottom: 0.5rem;
    background: #2d1215;
    border: 1px solid #f85149;
    border-radius: 4px;
    font-size: 0.75rem;
    animation: slide-down 0.3s ease-out;
  }

  .banner-icon {
    font-size: 1rem;
    flex-shrink: 0;
    margin-top: 1px;
  }

  .banner-content {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .banner-text {
    color: #f85149;
  }

  .treaty-name {
    color: #d29922;
    text-transform: uppercase;
  }

  .banner-standing {
    color: #8b949e;
    font-size: 0.7rem;
  }

  .banner-reason {
    color: #6e7681;
    font-size: 0.65rem;
    font-style: italic;
  }

  @keyframes slide-down {
    from {
      opacity: 0;
      transform: translateY(-8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
</style>
