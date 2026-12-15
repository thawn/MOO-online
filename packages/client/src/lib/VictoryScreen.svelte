<script lang="ts">
  import type { GameStateResponse } from '@mooo/shared';

  let {
    winner,
    victoryType,
    turn,
    currentPlayerId,
    onDismiss,
    onNewGalaxy,
  }: {
    winner: GameStateResponse['winner'];
    victoryType: GameStateResponse['victoryType'];
    turn: number;
    currentPlayerId: number;
    onDismiss: () => void;
    onNewGalaxy: () => void;
  } = $props();

  const isWinner = $derived(winner?.id === currentPlayerId);

  const victoryMessage = $derived(() => {
    if (isWinner && victoryType === 'diplomacy') return 'You united the galaxy through diplomacy.';
    if (isWinner) return 'You are the sole ruler of the galaxy.';
    if (winner && victoryType === 'diplomacy')
      return `${winner.name} united the galaxy through diplomacy.`;
    if (winner) return `${winner.name} has conquered the galaxy.`;
    return 'The game has ended.';
  });
</script>

<div class="victory-overlay" onclick={onDismiss} role="presentation">
  <div
    class="victory-modal"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
    role="dialog"
    aria-modal="true"
    aria-label="Game Over"
    tabindex="-1"
  >
    <h2 class="victory-title">
      {#if isWinner}
        Victory!
      {:else if winner}
        Defeat
      {:else}
        Game Over
      {/if}
    </h2>

    <p class="victory-message">{victoryMessage()}</p>

    <p class="victory-turn">Turn {turn}</p>

    <div class="victory-buttons">
      <button class="btn-dismiss" onclick={onDismiss}>Continue Playing</button>
      <button class="btn-new-galaxy primary" onclick={onNewGalaxy}>New Galaxy</button>
    </div>
  </div>
</div>

<style>
  .victory-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1200;
  }

  .victory-modal {
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 8px;
    padding: 2rem 2.5rem;
    text-align: center;
    max-width: 400px;
    width: 90%;
    animation: fade-in 0.3s ease-out;
  }

  .victory-title {
    font-size: 1.75rem;
    margin: 0 0 1rem;
    color: #f0f6fc;
  }

  .victory-message {
    font-size: 1rem;
    color: #8b949e;
    margin: 0 0 0.5rem;
  }

  .victory-turn {
    font-size: 0.85rem;
    color: #484f58;
    margin: 0 0 1.5rem;
  }

  .victory-buttons {
    display: flex;
    gap: 0.75rem;
    justify-content: center;
  }

  .btn-dismiss {
    padding: 0.5rem 1rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    cursor: pointer;
    font-size: 0.85rem;
  }

  .btn-dismiss:hover {
    background: #30363d;
  }

  .btn-new-galaxy.primary {
    padding: 0.5rem 1rem;
    background: #238636;
    border: 1px solid #2ea043;
    border-radius: 4px;
    color: #ffffff;
    cursor: pointer;
    font-size: 0.85rem;
  }

  .btn-new-galaxy.primary:hover {
    background: #2ea043;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
      transform: scale(0.95);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }
</style>
