<script lang="ts">
  import type { Tech, TechCategory, ApiResearchState } from '@mooo/shared';
  import { validateAllocation } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId } from '../stores/gameStore.js';

  let {
    research,
    currentPlayer,
    onClose = (() => {}) as () => void,
    onOpenTechTree = (() => {}) as (category: TechCategory) => void,
  } = $props();

  let allocation = $state({ ...research.allocation });
  let saving = $state(false);
  let error = $state('');

  async function handleSave() {
    if (!validateAllocation(allocation)) {
      error = 'Allocation percentages must sum to 100';
      return;
    }
    error = '';
    saving = true;
    try {
      await api.storeResearch({
        currentPlayer,
        allocation,
      });
      await gameStore.load(currentPlayer);
      onClose();
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to save allocation';
    } finally {
      saving = false;
    }
  }


</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal research-modal"
    role="dialog"
    aria-modal="true"
    aria-label="Research"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
  >
    <h2>Research</h2>

    <div class="research-points">
      Research Output: <span class="value">{research.researchPerTurn.toFixed(1)}/turn</span>
    </div>

    {#if error}
      <div class="error">{error}</div>
    {/if}

    <fieldset class="allocation">
      <legend>Research Allocation</legend>
      {#each ['industry', 'research', 'defense', 'planetology', 'diplomacy'] as cat}
        <div class="alloc-row">
          <label>{cat.charAt(0).toUpperCase() + cat.slice(1)}</label>
          <input
            type="range"
            min="0"
            max="100"
            value={allocation[cat as keyof typeof allocation]}
            oninput={(e: Event) => { allocation[cat as keyof typeof allocation] = Number((e.target as HTMLInputElement).value); error = ''; }}
          />
          <span class="pct">{allocation[cat as keyof typeof allocation]}%</span>
        </div>
      {/each}
    </fieldset>

    {#if Math.abs((Object.values(allocation) as number[]).reduce((a, b) => a + b, 0) - 100) > 0.01}
      <div class="alloc-warning">Allocation must sum to 100%</div>
    {/if}

    <div class="active-techs">
      <h3>Active Research</h3>
      {#each ['industry', 'research', 'defense', 'planetology', 'diplomacy'] as cat}
        <div class="tech-row">
          <span class="cat-label">{cat.charAt(0).toUpperCase() + cat.slice(1)}</span>
          <div class="tech-info">
            {#if research.currentTechs[cat as keyof typeof research.currentTechs]}
              <span class="tech-name">{research.currentTechs[cat as keyof typeof research.currentTechs]!.name}</span>
              <div class="progress-wrap">
                <div
                  class="progress-bar"
                  style="width: {Math.min(
                    (research.progress[cat as keyof typeof research.progress] / research.currentTechs[cat as keyof typeof research.currentTechs]!.cost) * 100,
                    100
                  ).toFixed(1)}%;"
                ></div>
                <span class="progress-label">{(research.progress[cat as keyof typeof research.progress]).toFixed(1)}/{research.currentTechs[cat as keyof typeof research.currentTechs]!.cost}</span>
              </div>
              <button class="select ongoing" onclick={() => onOpenTechTree(cat as TechCategory)}>Change</button>
            {:else}
              <span class="no-tech">No project selected</span>
              <button class="select available" onclick={() => onOpenTechTree(cat as TechCategory)}>Select</button>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <div class="modal-actions">
      <button onclick={onClose} disabled={saving}>Close</button>
      <button
        class="primary"
        onclick={handleSave}
        disabled={saving}
      >
        Save Allocation
      </button>
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .modal {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1.5rem;
    min-width: 420px;
    max-width: 560px;
    max-height: 90vh;
    overflow-y: auto;
    color: #c9d1d9;
    font-family: inherit;
  }

  h2 {
    margin: 0 0 1rem;
    color: #e6edf3;
    border-bottom: 1px solid #30363d;
    padding-bottom: 0.5rem;
  }

  h3 {
    margin: 1rem 0 0.5rem;
    color: #e6edf3;
    font-size: 0.9rem;
  }

  .research-points {
    font-size: 0.85rem;
    color: #8b949e;
    margin-bottom: 0.75rem;
  }

  .research-points .value {
    color: #58a6ff;
    font-weight: bold;
    font-size: 1.1rem;
  }

  .error {
    color: #f85149;
    font-size: 0.8rem;
    margin-bottom: 0.5rem;
  }

  .allocation {
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.75rem;
    margin-bottom: 0.5rem;
  }

  .allocation legend {
    font-size: 0.8rem;
    color: #8b949e;
    padding: 0 0.5rem;
  }

  .alloc-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.25rem;
  }

  .alloc-row label {
    min-width: 90px;
    font-size: 0.8rem;
    color: #c9d1d9;
  }

  .alloc-row input[type="range"] {
    flex: 1;
    height: 4px;
  }

  .alloc-row .pct {
    min-width: 36px;
    text-align: right;
    font-size: 0.8rem;
    color: #58a6ff;
  }

  .alloc-warning {
    color: #d29922;
    font-size: 0.75rem;
    margin-bottom: 0.5rem;
  }

  .active-techs {
    margin-top: 0.5rem;
  }

  .tech-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
    padding: 0.25rem 0;
    border-bottom: 1px solid #21262d;
  }

  .cat-label {
    min-width: 95px;
    font-size: 0.75rem;
    color: #8b949e;
  }

  .tech-info {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    flex: 1;
  }

  .progress-wrap {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .progress-bar {
    height: 4px;
    background: #58a6ff;
    border-radius: 2px;
    flex-shrink: 0;
    min-width: 2px;
  }

  .progress-label {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .tech-name {
    font-size: 0.8rem;
    color: #3fb950;
  }

  .no-tech {
    font-size: 0.75rem;
    color: #484f58;
    font-style: italic;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid #30363d;
  }

  button {
    background: #21262d;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.3rem 0.6rem;
    font-size: 0.75rem;
    cursor: pointer;
    font-family: inherit;
  }

  button.primary {
    background: #1f6feb;
    border-color: #1f6feb;
    color: #fff;
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  button.select.available {
    background: #d29922;
    border-color: #d29922;
    color: #0d1117;
  }

  button.select.ongoing {
    background: transparent;
    border-color: #30363d;
    color: #8b949e;
  }

  button.select.ongoing:hover {
    background: #21262d;
    color: #c9d1d9;
  }
</style>
