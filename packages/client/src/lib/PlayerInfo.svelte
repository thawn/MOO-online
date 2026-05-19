<script lang="ts">
  import type { Player, PlayerPublic } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId } from '../stores/gameStore.js';

  let { player, opponents = [] }: { player: Player | null; opponents?: PlayerPublic[] } = $props();

  const FOCUS_OPTIONS: { value: string; label: string }[] = [
    { value: 'industryResources', label: 'Industry' },
    { value: 'ecoResources', label: 'Ecology' },
    { value: 'researchResources', label: 'Research' },
    { value: 'shipResources', label: 'Ships' },
    { value: 'defenseResources', label: 'Defense' },
  ];

  let showModal = $state(false);
  let saving = $state(false);
  let error = $state('');

  async function setEmpireFocus(focus: string) {
    if (!player || saving) return;
    saving = true;
    error = '';
    try {
      await api.storeUserInput({
        currentPlayer: $currentPlayerId,
        players: { [player.id]: { empire_focus: focus } },
      });
      await gameStore.load($currentPlayerId);
      showModal = false;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      saving = false;
    }
  }
</script>

<div class="player-info">
  {#if player}
    <div
      class="card own-player"
      style="border-top: 2px solid {player.color}"
      role="button"
      tabindex="0"
      title="Click to set empire focus"
      onclick={() => { showModal = true; error = ''; }}
      onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { showModal = true; error = ''; } }}
    >
      <span class="name">{player.name}</span>
      <span class="species">{player.species}</span>
      <span class="focus-hint">Focus: {FOCUS_OPTIONS.find(f => f.value === player.empire_focus)?.label ?? player.empire_focus}</span>
    </div>
  {/if}

  {#if opponents.length > 0}
    <span class="section-label">Opponents:</span>
  {/if}

  {#each opponents as opp (opp.id)}
    <div class="card opponent" style="border-top: 2px solid {opp.color}">
      <span class="name">{opp.name}</span>
      <span class="species">{opp.species}</span>
    </div>
  {/each}
</div>

{#if showModal && player}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="modal-overlay" onclick={() => { showModal = false; }} role="presentation">
    <div class="modal" onclick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Set Empire Focus" tabindex="-1">
      <h3 class="modal-title">Empire Focus</h3>
      <p class="modal-desc">When a planet reaches max industry, auto-switch to:</p>
      {#if error}
        <p class="modal-error">{error}</p>
      {/if}
      <div class="focus-options">
        {#each FOCUS_OPTIONS as opt}
          <button
            class="focus-option"
            class:selected={player.empire_focus === opt.value}
            onclick={() => setEmpireFocus(opt.value)}
            disabled={saving}
          >{opt.label}</button>
        {/each}
      </div>
      <button class="modal-close" onclick={() => { showModal = false; }}>Close</button>
    </div>
  </div>
{/if}

<style>
  .player-info {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 0.4rem;
    font-family: monospace;
    font-size: 0.8rem;
    color: #c9d1d9;
  }

  .section-label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
    align-self: center;
    padding: 0 0.2rem;
  }

  .card {
    display: flex;
    flex-direction: column;
    padding: 0.25rem 0.5rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 3px;
    min-width: 7rem;
  }

  .own-player {
    border-color: #30363d;
    cursor: pointer;
  }

  .own-player:hover {
    background: #161b22;
  }

  .opponent {
    border-color: #21262d;
  }

  .name {
    font-weight: bold;
    color: #e6edf3;
    white-space: nowrap;
  }

  .species {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .focus-hint {
    font-size: 0.65rem;
    color: #58a6ff;
    white-space: nowrap;
    margin-top: 0.1rem;
  }

  /* Modal */
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1.25rem 1.5rem;
    min-width: 220px;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    font-family: monospace;
  }

  .modal-title {
    margin: 0;
    font-size: 0.9rem;
    color: #e6edf3;
  }

  .modal-desc {
    margin: 0;
    font-size: 0.75rem;
    color: #8b949e;
  }

  .modal-error {
    margin: 0;
    font-size: 0.75rem;
    color: #f85149;
  }

  .focus-options {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .focus-option {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 3px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.8rem;
    padding: 0.3rem 0.6rem;
    text-align: left;
  }

  .focus-option:hover:not(:disabled) {
    background: #21262d;
    border-color: #58a6ff;
  }

  .focus-option.selected {
    border-color: #58a6ff;
    color: #58a6ff;
  }

  .focus-option:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .modal-close {
    background: transparent;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.75rem;
    padding: 0.2rem 0.5rem;
    align-self: flex-end;
  }

  .modal-close:hover {
    background: #21262d;
    color: #c9d1d9;
  }
</style>
