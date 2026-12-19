<script lang="ts">
  import type { BattleReport, BattleResult, GroundBattleResult } from '@mooo/shared';
  import { Anchor, Swords, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { modalClose } from './modalClose.js';

  let {
    battles,
    playerNames,
    onclose,
    onselect,
    onpartialselect,
  }: {
    battles: BattleReport[];
    playerNames: Record<number, string>;
    onclose: () => void;
    onselect: (battle: BattleReport) => void;
    /** Called for partial observation battles — should mark read but not open detail. */
    onpartialselect: (battle: BattleReport) => void;
  } = $props();

  function getPlayerName(ownerId: number): string {
    return playerNames[ownerId] ?? `Player ${ownerId}`;
  }

  function isGround(battle: BattleReport): boolean {
    return 'battleType' in battle && battle.battleType === 'ground';
  }

  function isPartialObservation(battle: BattleReport): boolean {
    return (
      (battle as BattleResult).observed === true &&
      (battle as BattleResult).partialObservation === true
    );
  }

  function getSummaryLabel(battle: BattleReport): string {
    if (isGround(battle)) {
      const gb = battle as GroundBattleResult;
      return `Ground battle: ${getPlayerName(gb.attackerOwnerId)} vs ${getPlayerName(gb.defenderOwnerId)} at ${gb.planetName}`;
    }
    const sb = battle as BattleResult;
    const atkName = getPlayerName(sb.attackerOwnerId);
    const defName = getPlayerName(sb.defenderOwnerId);
    const location = sb.interceptingPlayerId != null ? 'FTL Interception' : sb.starName;
    return `${atkName} vs ${defName} at ${location}`;
  }

  function getWinnerLabel(battle: BattleReport): string {
    if (isPartialObservation(battle)) return 'Details unavailable';
    if (isGround(battle)) {
      const gb = battle as GroundBattleResult;
      const winnerId = gb.attackerWon ? gb.attackerOwnerId : gb.defenderOwnerId;
      return `${getPlayerName(winnerId)} wins`;
    }
    const sb = battle as BattleResult;
    if (sb.winnerOwnerId == null) return 'Draw';
    return `${getPlayerName(sb.winnerOwnerId)} wins`;
  }

  function handleEntryClick(battle: BattleReport) {
    if (isPartialObservation(battle)) {
      onpartialselect(battle);
    } else {
      onselect(battle);
    }
  }
</script>

<div class="modal-backdrop" role="presentation" use:modalClose={{ onClose: onclose }}>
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
      <button class="close-btn" onclick={onclose} aria-label="Close"
        ><Icon icon={X} size="1em" /></button
      >
    </div>

    {#if battles.length === 0}
      <div class="empty">No battles this turn.</div>
    {:else}
      <div class="battle-list">
        {#each battles as battle, i (battle.dbRowId ?? i)}
          <div
            class="battle-entry {battle.read ? 'read' : 'unread'} {isPartialObservation(battle)
              ? 'partial'
              : ''}"
            onclick={() => handleEntryClick(battle)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.code === 'Space') {
                e.preventDefault();
                handleEntryClick(battle);
              }
            }}
            role="button"
            tabindex="0"
          >
            <span class="icon">
              {#if isPartialObservation(battle)}
                ?
              {:else}
                <Icon icon={isGround(battle) ? Anchor : Swords} size="1em" />
              {/if}
            </span>
            <div class="entry-content">
              <div class="entry-summary">{getSummaryLabel(battle)}</div>
              <div class="entry-winner {isPartialObservation(battle) ? 'partial-label' : ''}">
                {getWinnerLabel(battle)}
              </div>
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

  .battle-entry.partial {
    border-color: #2a2a1e;
    background: #13130d;
    cursor: default;
  }

  .battle-entry.partial:hover {
    border-color: #3a3a1e;
    background: #1a1a0d;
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

  .partial-label {
    color: #8a7f3c;
    font-style: italic;
  }

  .unread-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4a9eff;
    flex-shrink: 0;
  }
</style>
