<script lang="ts">
  import type { Player, PlayerPublic, DiplomaticState } from '@mooo/shared';
  import PlayerInfo from './PlayerInfo.svelte';

  let {
    player,
    opponents = [],
    diplomaticStates = [],
    onClose = (() => {}) as () => void,
    onOpenDiplomacy,
  }: {
    player: Player | null;
    opponents?: PlayerPublic[];
    diplomaticStates?: DiplomaticState[];
    onClose: () => void;
    onOpenDiplomacy?: (opponent: PlayerPublic) => void;
  } = $props();
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Players"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => {
      if (e.key === 'Escape') onClose();
    }}
  >
    <div class="modal-header">
      <h2>Players</h2>
      <button class="close-btn" onclick={onClose} aria-label="Close">&times;</button>
    </div>

    <PlayerInfo {player} {opponents} {diplomaticStates} showFocusHint={true} {onOpenDiplomacy} />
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
    width: min(100%, calc(100vw - 2rem));
    max-width: 95vw;
    max-height: 90vh;
    overflow-y: auto;
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  @media (max-width: 600px) {
    .modal {
      width: 98vw !important;
      padding: 0.75rem;
    }
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.75rem;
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
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }
</style>
