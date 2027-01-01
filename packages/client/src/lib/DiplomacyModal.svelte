<script lang="ts">
  import { TriangleExclamationPoint, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { modalClose } from './modalClose.js';
  import type {
    Player,
    PlayerPublic,
    DiplomaticState,
    ProposerAssets,
    Tech,
    PlayerMaxTechLevels,
    TreatyBreakEvent,
    TreatyCounterOffer,
    TreatyNegotiationContext,
    TreatySweeteners,
    TreatyType,
  } from '@mooo/shared';
  import {
    TREATY_TYPES,
    computeTradeStandingDelta,
    computeMeanNextLevelCost,
    getTreatyBreakingPenalty,
    TREATY_BREAKING_PENALTY,
    treatyProposalCooldownRemaining,
    stateFromStanding,
    createTechCategoryNumberMap,
  } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore } from '../stores/gameStore.js';
  import { getDiplomaticStatus, TREATY_STATUS_LABELS } from './diplomacy.js';
  import { formatSignedStanding, formatStanding } from './format.js';
  import OfferCard from './OfferCard.svelte';
  import SweetenerEditor from './SweetenerEditor.svelte';
  import {
    clampSweetenersToAssets,
    emptySweeteners,
    isZeroSweeteners,
    offerAcceptanceChance,
    sweetenerItems,
    sweetenerValue,
    toPercent,
  } from './negotiation.js';

  type DiplomacyOfferAction = 'gift' | 'tribute' | 'trade_tech' | TreatyType;

  interface ActionChoice {
    value: DiplomacyOfferAction;
    label: string;
    disabled?: boolean;
  }

  function isTreatyAction(value: DiplomacyOfferAction): value is TreatyType {
    return (TREATY_TYPES as readonly string[]).includes(value);
  }

  let {
    player,
    opponent,
    diplomaticState,
    researchedTechs,
    researchedTechIds,
    creditsIncomePerTurn = 0,
    totalTradeIncome = 0,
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
    totalTradeIncome?: number;
    gameOver?: boolean;
    treatyBreakEvent?: TreatyBreakEvent | null;
    onClose: () => void;
  } = $props();

  let gifting = $state(false);
  let trading = $state(false);
  let statusMessage = $state('');
  let statusType = $state<'success' | 'error'>('success');

  const maxTribute = $derived(Math.max(1, Math.floor(creditsIncomePerTurn)));
  const ownTradeIncome = $derived(diplomaticState.ownTradeIncome ?? 0);
  const partnerTradeIncome = $derived(diplomaticState.partnerTradeIncome ?? 0);
  const totalPairTradeIncome = $derived(ownTradeIncome + partnerTradeIncome);
  const ownJointResearchBonus = $derived(diplomaticState.ownJointResearchBonus ?? 0);
  const partnerJointResearchBonus = $derived(diplomaticState.partnerJointResearchBonus ?? 0);
  const totalJointResearchBonus = $derived(ownJointResearchBonus + partnerJointResearchBonus);
  const stand = $derived(diplomaticState.standing);
  const barWidth = $derived(`${Math.max(5, Math.min(95, (stand + 100) * 0.5))}%`);
  const diploStatus = $derived(getDiplomaticStatus(diplomaticState));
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
    const maxLevels: PlayerMaxTechLevels = createTechCategoryNumberMap();
    for (const t of researchedTechs) {
      maxLevels[t.category] = Math.max(maxLevels[t.category] ?? 0, t.level);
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

  const atWar = $derived(stateFromStanding(stand) === 'war');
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
      void loadNegotiationContext(player.id, opponent.id);
      if (res.accepted) {
        statusType = 'success';
        statusMessage = `Trade accepted! Standing ${formatSignedStanding(res.standingDelta)}.`;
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
      void loadNegotiationContext(player.id, opponent.id);
      statusType = 'success';
      statusMessage = `Tribute established! Standing ${formatSignedStanding(res.immediateStandingDelta)} now. ${res.perTurnCredits} credits/turn for ${res.duration} turns.`;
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
      statusMessage = `Tribute broken. Standing ${formatSignedStanding(res.penalty)}.`;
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

  // Treaty / offer state
  let offeringTreaty = $state(false);
  let breakingTreaty = $state(false);
  let selectedAction = $state<DiplomacyOfferAction>('gift');
  let negotiationContext = $state<TreatyNegotiationContext | null>(null);
  let negotiationContextLoading = $state(false);
  let negotiationContextError = $state('');
  let treatyDraft = $state<TreatySweeteners>(emptySweeteners());
  let aiCounterOffer = $state<TreatyCounterOffer | null>(null);
  let acceptingCounter = $state(false);
  const fallbackAssets: ProposerAssets = {
    credits: 0,
    techs: [],
    planets: [],
    recipientIncome: 0,
  };
  const playerAssets = $derived(negotiationContext?.playerAssets ?? fallbackAssets);
  const draftValue = $derived(sweetenerValue(playerAssets, treatyDraft));
  const selectedTreaty = $derived<TreatyType | null>(
    isTreatyAction(selectedAction) ? selectedAction : null
  );
  const draftAcceptanceChance = $derived(
    negotiationContext && selectedTreaty && selectedTreaty !== 'war'
      ? offerAcceptanceChance(
          diplomaticState.standing,
          selectedTreaty,
          negotiationContext.thresholdFactor,
          draftValue
        )
      : null
  );
  const counterAdditionalItems = $derived(
    aiCounterOffer ? sweetenerItems(playerAssets, aiCounterOffer.additionalSweeteners) : []
  );
  const hasActiveTreaty = $derived(!!diplomaticState.treaty);
  const currentTurn = $derived(player?.turn ?? 0);
  const cooldownRemaining = $derived(
    treatyProposalCooldownRemaining(currentTurn, diplomaticState.lastProposalTurn)
  );
  const canOfferTreaty = $derived(
    !!selectedTreaty &&
      !offeringTreaty &&
      !gameOver &&
      cooldownRemaining === 0 &&
      (selectedTreaty === 'war' || !!negotiationContext)
  );
  const canBreakCurrentTreaty = $derived(
    hasActiveTreaty && diplomaticState.treaty !== 'war' && !breakingTreaty && !gameOver
  );
  const canSendGift = $derived(
    !gifting && !gameOver && !!negotiationContext && !isZeroSweeteners(treatyDraft)
  );
  const canShowTradeTechOption = $derived(
    opponentOwnedTechs.length > 0 && unsharedTechs.length > 0 && !atWar && !gameOver
  );

  const treatyOptions: Array<{ value: TreatyType; label: string; requiresState: string[] }> = [
    { value: 'war', label: 'Declare War', requiresState: [] },
    { value: 'ceasefire', label: 'Ceasefire', requiresState: ['war'] },
    { value: 'peace', label: 'Peace', requiresState: ['war', 'ceasefire'] },
    { value: 'non_aggression', label: 'Non-Aggression Pact', requiresState: [] },
    { value: 'mutual_defense', label: 'Mutual Defense Pact', requiresState: [] },
    { value: 'alliance', label: 'Alliance', requiresState: [] },
    { value: 'trade', label: 'Trade Agreement', requiresState: [] },
    { value: 'joint_research', label: 'Joint Research Agreement', requiresState: [] },
  ];

  const availableTreaties = $derived(
    treatyOptions.filter((t) => {
      if (t.value === 'trade')
        return diplomaticState.treaty !== 'war' && !diplomaticState.tradeActive;
      if (t.value === 'joint_research')
        return diplomaticState.treaty !== 'war' && !diplomaticState.jointResearchActive;
      if (t.requiresState.length === 0) return true;
      return t.requiresState.includes(diplomaticState.treaty ?? 'none');
    })
  );

  const actionOptions = $derived.by(() => {
    const options: ActionChoice[] = [
      { value: 'gift', label: 'Gift (no treaty)' },
      { value: 'tribute', label: 'Tribute' },
    ];
    if (canShowTradeTechOption) {
      options.push({ value: 'trade_tech', label: 'Trade Technology' });
    }
    for (const treaty of availableTreaties) {
      options.push({
        value: treaty.value,
        label: treaty.label,
        disabled: cooldownRemaining > 0 && treaty.value !== 'war',
      });
    }
    return options;
  });

  const breakingPenalty = $derived(
    diplomaticState.treaty ? Math.abs(TREATY_BREAKING_PENALTY[diplomaticState.treaty] ?? 0) : 0
  );

  async function loadNegotiationContext(currentPlayerId: number, opponentId: number) {
    negotiationContextLoading = true;
    negotiationContextError = '';
    try {
      const context = await api.getTreatyNegotiationContext({
        currentPlayer: currentPlayerId,
        opponentId,
      });
      negotiationContext = context;
      treatyDraft = clampSweetenersToAssets(context.playerAssets, treatyDraft);
    } catch (err) {
      negotiationContextError =
        err instanceof Error ? err.message : 'Failed to load transferable assets';
    } finally {
      negotiationContextLoading = false;
    }
  }

  $effect(() => {
    const currentPlayerId = player?.id;
    const opponentId = opponent.id;
    if (!currentPlayerId || gameOver) return;
    void loadNegotiationContext(currentPlayerId, opponentId);
  });

  $effect(() => {
    const options = actionOptions;
    if (!options.some((option) => option.value === selectedAction)) {
      selectedAction = 'gift';
      aiCounterOffer = null;
    }
  });

  function handleActionChange(value: string) {
    selectedAction = value as DiplomacyOfferAction;
    aiCounterOffer = null;
  }

  function handleTreatyDraftChange(next: TreatySweeteners) {
    treatyDraft = clampSweetenersToAssets(playerAssets, next);
    aiCounterOffer = null;
  }

  async function handleSendGift() {
    if (!player || !canSendGift) return;
    gifting = true;
    statusMessage = '';
    const sweeteners = clampSweetenersToAssets(playerAssets, treatyDraft);
    try {
      const res = await api.sendGift({
        currentPlayer: player.id,
        opponentId: opponent.id,
        sweeteners,
      });
      if (sweeteners.credits > 0) {
        gameStore.updateCredits((player.credits ?? 0) - sweeteners.credits);
      }
      for (const techId of sweeteners.techIds) {
        gameStore.addSharedTech(opponent.id, techId);
      }
      if (res.standingDelta !== 0) {
        gameStore.updateStanding(opponent.id, res.standingDelta);
      }
      if (sweeteners.planetIds.length > 0) {
        await gameStore.load(player.id);
      }
      void loadNegotiationContext(player.id, opponent.id);
      treatyDraft = emptySweeteners();
      statusType = 'success';
      statusMessage = `Gift sent! Standing ${formatSignedStanding(res.standingDelta)}.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to send gift';
    } finally {
      gifting = false;
      setTimeout(() => {
        statusMessage = '';
      }, 3000);
    }
  }

  async function handleOfferTreaty() {
    if (!player || !selectedTreaty || offeringTreaty) return;
    offeringTreaty = true;
    statusMessage = '';
    const requestedTreaty = selectedTreaty;
    const label = treatyOptions.find((t) => t.value === requestedTreaty)?.label ?? requestedTreaty;
    try {
      const sweeteners =
        requestedTreaty === 'war'
          ? emptySweeteners()
          : clampSweetenersToAssets(playerAssets, treatyDraft);
      const res = await api.offerTreaty({
        currentPlayer: player.id,
        opponentId: opponent.id,
        treatyType: requestedTreaty,
        sweeteners,
      });
      gameStore.applyOfferTreaty(
        opponent.id,
        res.accepted,
        res.treatyType,
        res.standingDelta,
        currentTurn + 1
      );
      if (res.accepted) {
        if (
          sweeteners.credits > 0 ||
          sweeteners.techIds.length > 0 ||
          sweeteners.planetIds.length > 0
        ) {
          await gameStore.load(player.id);
          await loadNegotiationContext(player.id, opponent.id);
        }
        aiCounterOffer = null;
        selectedAction = 'gift';
        treatyDraft = emptySweeteners();
        statusType = 'success';
        statusMessage = `${label} established! Standing ${formatSignedStanding(res.standingDelta)}.`;
      } else if (res.counterOffer) {
        aiCounterOffer = res.counterOffer;
        statusType = 'error';
        statusMessage = `${label} offer declined. ${opponent.name} made a counter-offer.`;
      } else if (res.maxAcceptanceChance !== undefined) {
        aiCounterOffer = null;
        statusType = 'error';
        statusMessage = `${label} offer declined. Best possible acceptance chance with all your assets: ${toPercent(res.maxAcceptanceChance)}%.`;
      } else {
        statusType = 'error';
        statusMessage = `${label} offer declined.`;
      }
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Treaty offer failed';
    } finally {
      offeringTreaty = false;
      setTimeout(() => {
        statusMessage = '';
      }, 4000);
    }
  }

  async function handleAcceptCounterOffer() {
    if (!player || !aiCounterOffer || acceptingCounter) return;
    const counter = aiCounterOffer;
    acceptingCounter = true;
    statusMessage = '';
    try {
      const res = await api.acceptTreatyCounterOffer({
        currentPlayer: player.id,
        opponentId: opponent.id,
        treatyType: counter.treatyType,
        sweeteners: counter.sweeteners,
      });
      gameStore.applyOfferTreaty(
        opponent.id,
        res.accepted,
        res.treatyType,
        res.standingDelta,
        currentTurn + 1
      );
      await gameStore.load(player.id);
      await loadNegotiationContext(player.id, opponent.id);
      aiCounterOffer = null;
      selectedAction = 'gift';
      treatyDraft = emptySweeteners();
      statusType = 'success';
      const label = treatyOptions.find((t) => t.value === res.treatyType)?.label ?? res.treatyType;
      statusMessage = `${label} established! Standing ${formatSignedStanding(res.standingDelta)}.`;
    } catch (err) {
      statusType = 'error';
      statusMessage = err instanceof Error ? err.message : 'Failed to accept counter-offer';
    } finally {
      acceptingCounter = false;
      setTimeout(() => {
        statusMessage = '';
      }, 4000);
    }
  }

  function handleDeclineCounterOffer() {
    aiCounterOffer = null;
  }

  async function handleBreakTreatyAction(treatyType: TreatyType) {
    if (!player || breakingTreaty) return;
    if (treatyType === 'trade') {
      if (!diplomaticState.tradeActive && diplomaticState.treaty !== 'trade') return;
    } else if (treatyType === 'joint_research') {
      if (!diplomaticState.jointResearchActive && diplomaticState.treaty !== 'joint_research') {
        return;
      }
    } else if (!hasActiveTreaty || diplomaticState.treaty !== treatyType) {
      return;
    }
    breakingTreaty = true;
    statusMessage = '';
    try {
      const res = await api.breakTreaty({
        currentPlayer: player.id,
        opponentId: opponent.id,
        treatyType,
      });
      gameStore.applyBreakTreaty(opponent.id, treatyType);
      statusType = 'error';
      statusMessage = `Treaty broken. Standing ${formatSignedStanding(res.penalty)}.`;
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

  function getStateColor(s: number) {
    if (s >= 30) return '#3fb950';
    if (s >= 0) return '#58a6ff';
    if (stateFromStanding(s) !== 'war') return '#d29922';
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
            Standing: {formatSignedStanding(treatyBreakEvent.standingBeforeBreak)}
            →
            {formatSignedStanding(treatyBreakEvent.standingAfterBreak)}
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
        <span class="state-badge {diploStatus.cssClass}">{diploStatus.label}</span>
        <span class="standing-number">{formatStanding(stand)}</span>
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

    {#if !gameOver}
      {#if (hasActiveTreaty && diplomaticState.treaty !== 'trade' && diplomaticState.treaty !== 'joint_research') || diplomaticState.tradeActive || diplomaticState.jointResearchActive || hasActiveTribute}
        <div class="active-agreements">
          {#if hasActiveTreaty && diplomaticState.treaty !== 'trade' && diplomaticState.treaty !== 'joint_research'}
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
                  onclick={() => handleBreakTreatyAction(diplomaticState.treaty!)}
                  disabled={breakingTreaty}
                >
                  {breakingTreaty
                    ? 'Breaking...'
                    : breakingPenalty > 0
                      ? `Break Treaty (-${formatStanding(breakingPenalty)} standing)`
                      : 'Break Treaty'}
                </button>
              {/if}
            </div>
          {/if}
          {#if diplomaticState.tradeActive || diplomaticState.treaty === 'trade'}
            <div class="treaty-active">
              <span class="treaty-label">Active: Trade Agreement</span>
              <span class="treaty-hint">
                You: +{ownTradeIncome.toFixed(1)} credits/turn · {opponent.name}: +{partnerTradeIncome.toFixed(
                  1
                )} credits/turn · Total: +{totalPairTradeIncome.toFixed(1)} credits/turn
              </span>
              <span class="treaty-hint"
                >Your total trade income across all partners: +{totalTradeIncome.toFixed(1)} credits/turn</span
              >
              <button
                class="action-btn break-btn"
                onclick={() => handleBreakTreatyAction('trade')}
                disabled={breakingTreaty}
                >Break Trade Agreement ({formatStanding(getTreatyBreakingPenalty('trade'))} standing)</button
              >
            </div>
          {/if}
          {#if diplomaticState.jointResearchActive || diplomaticState.treaty === 'joint_research'}
            <div class="treaty-active">
              <span class="treaty-label">Active: Joint Research Agreement</span>
              <span class="treaty-hint">
                You: +{ownJointResearchBonus.toFixed(1)} RP/turn · {opponent.name}: +{partnerJointResearchBonus.toFixed(
                  1
                )} RP/turn · Total: +{totalJointResearchBonus.toFixed(1)} RP/turn
              </span>
              <button
                class="action-btn break-btn"
                onclick={() => handleBreakTreatyAction('joint_research')}
                disabled={breakingTreaty}
                >Break Joint Research Agreement ({formatStanding(
                  getTreatyBreakingPenalty('joint_research')
                )} standing)</button
              >
            </div>
          {/if}
          {#if hasActiveTribute && diplomaticState.activeTribute}
            <div class="tribute-active">
              <span>Active tribute: {diplomaticState.activeTribute.amountPerTurn} credits/turn</span
              >
              <span class="tribute-detail"
                >{diplomaticState.activeTribute.turnsRemaining} turns remaining</span
              >
              <button
                class="action-btn break-btn"
                onclick={handleBreakTribute}
                disabled={breakingTribute}
              >
                {breakingTribute ? 'Breaking...' : 'Break Tribute'}
              </button>
              <span class="hint"
                >Breaking will penalize standing by twice the gain received so far.</span
              >
            </div>
          {/if}
        </div>
      {/if}

      <div class="action-section">
        <OfferCard
          side="player"
          heading="Your offer"
          badge="YOU"
          direction="You → {opponent.name}"
          treatyPrefix="Action"
          treatyType={selectedAction}
          treatyOptions={actionOptions}
          onTreatyChange={handleActionChange}
        >
          {#if cooldownRemaining > 0}
            <div class="cooldown-banner" role="status">
              <span class="cooldown-banner-icon">
                <Icon icon={TriangleExclamationPoint} size="1em" />
              </span>
              <div class="cooldown-banner-text">
                <strong>Treaty cooldown active</strong>
                <span>
                  Next non-war treaty proposal available in {cooldownRemaining} turn{cooldownRemaining ===
                  1
                    ? ''
                    : 's'}. War declarations remain available.
                </span>
              </div>
            </div>
          {/if}
          {#if selectedAction === 'gift'}
            {#if negotiationContext}
              <SweetenerEditor
                assets={playerAssets}
                sweeteners={treatyDraft}
                creditsLabel="Your credits"
                sectionLabel="You give {opponent.name}"
                disabled={gifting}
                onChange={handleTreatyDraftChange}
              />
              <p class="treaty-summary">
                Gift value: <strong>{draftValue}</strong> standing
              </p>
              <p class="offer-note">Transferred immediately without a treaty.</p>
            {:else if negotiationContextLoading}
              <p class="hint">Loading transferable assets…</p>
            {:else if negotiationContextError}
              <p class="status error">{negotiationContextError}</p>
            {/if}
            <div class="treaty-row">
              <button
                class="action-btn {!canSendGift ? 'disabled' : ''}"
                onclick={handleSendGift}
                disabled={!canSendGift}
              >
                {gifting ? 'Sending...' : 'Send Gift'}
              </button>
            </div>
          {:else if selectedAction === 'tribute'}
            {#if hasActiveTribute}
              <p class="offer-note">
                Active tribute in progress. Break it above to offer a new one.
              </p>
            {:else if atWar}
              <div class="status error">Cannot offer tribute while at war</div>
            {:else}
              <span class="hint"
                >Pledge credits/turn for a set duration. Standing gain is split: 30% immediate, 70%
                per turn.</span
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
          {:else if selectedAction === 'trade_tech'}
            <span class="hint"
              >Exchange a tech for one of {opponent.name}'s. Credits can sweeten the deal.</span
            >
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
                <span>Standing: {formatSignedStanding(tradePreview.delta)}</span>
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
          {:else if selectedTreaty}
            {#if selectedTreaty !== 'war'}
              {#if negotiationContext}
                <SweetenerEditor
                  assets={playerAssets}
                  sweeteners={treatyDraft}
                  creditsLabel="Your credits"
                  sectionLabel="You give {opponent.name}"
                  disabled={offeringTreaty}
                  onChange={handleTreatyDraftChange}
                />
                <p class="treaty-summary">
                  Offer value: <strong>{draftValue}</strong> standing
                </p>
                {#if draftAcceptanceChance !== null}
                  <p class="treaty-summary">
                    Acceptance chance: <strong>{toPercent(draftAcceptanceChance)}%</strong>
                  </p>
                {/if}
              {:else if negotiationContextLoading}
                <p class="hint">Loading transferable assets…</p>
              {:else if negotiationContextError}
                <p class="status error">{negotiationContextError}</p>
              {/if}
            {:else}
              <p class="offer-note">War declarations cannot include compensation.</p>
            {/if}
            <div class="treaty-row">
              <button
                class="action-btn {!canOfferTreaty ? 'disabled' : ''}"
                onclick={handleOfferTreaty}
                disabled={!canOfferTreaty}
              >
                {offeringTreaty ? 'Offering...' : 'Propose Treaty'}
              </button>
            </div>
          {/if}
        </OfferCard>
        {#if aiCounterOffer}
          <OfferCard
            side="opponent"
            heading="AI counter-offer"
            badge="AI COUNTER"
            direction="{opponent.name} → You"
            treatyPrefix="{opponent.name} will accept"
            treatyLabel={TREATY_STATUS_LABELS[aiCounterOffer.treatyType]}
          >
            {#if aiCounterOffer.treatyType !== aiCounterOffer.requestedTreatyType}
              <p class="offer-note">
                Instead of {TREATY_STATUS_LABELS[aiCounterOffer.requestedTreatyType]},
                {opponent.name} will accept {TREATY_STATUS_LABELS[aiCounterOffer.treatyType]}.
              </p>
            {/if}
            <SweetenerEditor
              assets={playerAssets}
              sweeteners={aiCounterOffer.sweeteners}
              readonly
              sectionLabel="You give {opponent.name}"
            />
            {#if aiCounterOffer.additionalValue > 0 || counterAdditionalItems.length > 0}
              <p class="offer-note">What else to add to your offer:</p>
              <ul class="counter-additions">
                {#each counterAdditionalItems as item}
                  <li>{item}</li>
                {/each}
              </ul>
              <p class="treaty-summary">
                Additional value: <strong>{aiCounterOffer.additionalValue}</strong> standing
              </p>
            {/if}
            <p class="treaty-summary">
              AI target chance: <strong>{toPercent(aiCounterOffer.targetAcceptanceChance)}%</strong>
              — accepting this counter-offer is guaranteed (100%).
            </p>
            <div class="treaty-row">
              <button
                class="action-btn {acceptingCounter ? 'disabled' : ''}"
                onclick={handleAcceptCounterOffer}
                disabled={acceptingCounter}
              >
                {acceptingCounter ? 'Accepting...' : 'Accept Counter-Offer'}
              </button>
              <button
                class="action-btn secondary"
                onclick={handleDeclineCounterOffer}
                disabled={acceptingCounter}
              >
                Decline
              </button>
            </div>
          </OfferCard>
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

  .cooldown-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    margin-bottom: 0.65rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid #d29922;
    border-left-width: 4px;
    border-radius: 4px;
    background: rgba(210, 153, 34, 0.15);
    color: #f0b429;
    font-size: 0.75rem;
    line-height: 1.4;
  }

  .cooldown-banner-icon {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .cooldown-banner-text {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .cooldown-banner-text strong {
    color: #f0b429;
  }

  .cooldown-banner-text span {
    color: #d8c08a;
  }

  .active-agreements {
    margin-bottom: 1rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid #30363d;
    border-radius: 4px;
    background: rgba(22, 27, 34, 0.6);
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

  .treaty-summary {
    font-size: 0.72rem;
    color: #c5d0de;
    margin: 0.3rem 0;
  }

  .offer-note {
    font-size: 0.72rem;
    color: #8b949e;
    margin: 0.3rem 0;
    line-height: 1.4;
  }

  .counter-additions {
    margin: 0.2rem 0 0.35rem;
    padding-left: 1.1rem;
    font-size: 0.72rem;
    color: #c5d0de;
  }

  .action-btn.secondary {
    background: transparent;
    border: 1px solid #2a3950;
    color: #8b9bb0;
  }

  .action-btn.secondary:hover:not(:disabled) {
    border-color: #8b9bb0;
    color: #c5d0de;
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
