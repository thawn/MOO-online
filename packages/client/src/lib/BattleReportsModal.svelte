<script lang="ts">
  import type { BattleReport } from '@mooo/shared';

  let {
    battles,
    playerNames,
    onclose,
    onselect,
  }: {
    battles: BattleReport[];
    playerNames: Record<number, string>;
    onclose: () => void;
    onselect: (battle: BattleReport) => void;
  } = $props();

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    }
  }

  function getPlayerName(ownerId: number): string {
    return playerNames[ownerId] ?? `Player ${ownerId}`;
  }

  function getSummaryLabel(battle: BattleReport): string {
    if ('battleType' in battle && battle.battleType === 'ground') {
      return `Ground battle: ${getPlayerName(battle.attackerOwnerId)} vs ${getPlayerName(battle.defenderOwnerId)} at ${battle.planetName}`;
    }
    const atkName = getPlayerName(battle.attackerOwnerId);
    const defName = getPlayerName(battle.defenderOwnerId);
    const location = battle.interceptingPlayerId != null ? 'FTL Interception' : battle.starName;
    return `${atkName} vs ${defName} at ${location}`;
  }

  function getWinnerLabel(battle: BattleReport): string {
    if ('battleType' in battle && battle.battleType === 'ground') {
      const winnerId = battle.attackerWon ? battle.attackerOwnerId : battle.defenderOwnerId;
      return `${getPlayerName(winnerId)} wins`;
    }
    if (battle.winnerOwnerId == null) return 'Draw';
    return `${getPlayerName(battle.winnerOwnerId)} wins`;
  }

  function isGround(battle: BattleReport): boolean {
    return 'battleType' in battle && battle.battleType === 'ground';
  }

  function getIcon(battle: BattleReport): string {
    return isGround(battle) ? '⚓' : '⚔';
  }
</script>

<div class="modal-backdrop" role="presentation" onclick={onclose} onkeydown={handleKeydown}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Battle Reports"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <div class="modal-header">
      <h2>Battle Reports</h2>
      <button class="close-btn" onclick={onclose} aria-label="Close">&times;</button>
    </div>

    {#if battles.length === 0}
      <div class="empty">No battles this turn.</div>
    {:else}
      <div class="battle-list">
        {#each battles as battle, i (battle.dbRowId ?? i)}
          <div
            class="battle-entry {battle.read ? 'read' : 'unread'}"
            onclick={() => onselect(battle)}
            onkeydown={(e) => { if (e.key === 'Enter' || e.code === 'Space') { e.preventDefault(); onselect(battle); } }}
            role="button"
            tabindex="0"
          >
            <span class="icon">{getIcon(battle)}</span>
            <div class="entry-content">
              <div class="entry-summary">{getSummaryLabel(battle)}</div>
              <div class="entry-winner">{getWinnerLabel(battle)}</div>
            </div>
            {#if !battle.read}
              <span class="unread-dot"></span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.75);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    width: min(480px, calc(100vw - 2rem));
    max-height: calc(100vh - 4rem);
    overflow-y: auto;
    padding: 1rem;
    background: #131b29;
    border: 1px solid #2a3950;
    border-radius: 8px;
    color: #c5d0de;
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid #2a3950;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e0e8f0;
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

  .empty {
    text-align: center;
    padding: 2rem 0;
    color: #6b7b8d;
    font-style: italic;
  }

  .battle-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .battle-entry {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem;
    border-radius: 6px;
    border: 1px solid #1e2d42;
    background: #0d131f;
    cursor: pointer;
    transition: background 0.15s;
  }

  .battle-entry:hover {
    background: #15202e;
    border-color: #3a59b0;
  }

  .battle-entry.unread {
    border-color: #2a3a50;
    background: #111926;
  }

  .battle-entry.unread:hover {
    background: #1a2640;
  }

  .battle-entry.read {
    opacity: 0.6;
  }

  .battle-entry.read:hover {
    opacity: 0.85;
  }

  .icon {
    font-size: 1rem;
    flex-shrink: 0;
    width: 1.4rem;
    text-align: center;
  }

  .entry-content {
    flex: 1;
    min-width: 0;
  }

  .entry-summary {
    font-size: 0.8rem;
    color: #c5d0de;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .battle-entry.unread .entry-summary {
    font-weight: 600;
    color: #e0e8f0;
  }

  .entry-winner {
    font-size: 0.7rem;
    color: #6b7b8d;
    margin-top: 0.1rem;
  }

  .unread-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4a9eff;
    flex-shrink: 0;
  }
</style>
