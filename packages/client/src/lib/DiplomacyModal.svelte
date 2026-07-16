<script lang="ts">
  import type { Player, PlayerPublic, DiplomaticState, Tech } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore } from '../stores/gameStore.js';

  let {
    player,
    opponent,
    diplomaticState,
    researchedTechs,
    gameOver,
    onClose,
  }: {
    player: Player | null;
    opponent: PlayerPublic;
    diplomaticState: DiplomaticState;
    researchedTechs: Tech[];
    gameOver?: boolean;
    onClose: () => void;
  } = $props();

  let sending = $state(false);
  let sharingMap = $state(new Map<number, boolean>());
  let creditAmount = $state(50);
  let statusMessage = $state('');
  let statusType = $state<'success' | 'error'>('success');

  const maxSend = $derived(Math.max(10, Math.floor((player?.credits ?? 0) * 0.1)));
  const stand = $derived(diplomaticState.standing);
  const barWidth = $derived(`${Math.max(5, Math.min(95, (stand + 100) * 0.45))}%`);
  const stateClass = $derived(diplomaticState.state);
  const unsharedTechs = $derived(
    researchedTechs.filter(
      (t) =>
        !diplomaticState.techsShared.includes(t.id) &&
        !diplomaticState.opponentTechIds.includes(t.id)
    )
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

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Diplomacy"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => {
      if (e.key === 'Escape') onClose();
    }}
  >
    <div class="modal-header">
      <h2>Diplomacy with {opponent.name}</h2>
      <button class="close-btn" onclick={onClose} aria-label="Close">&times;</button>
    </div>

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
        >Max: {maxSend} credits (10% of balance). Standing gain depends on opponent's income.</span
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
</style>
