<script lang="ts">
  import type { Tech, TechCategory, ApiResearchState } from '@mooo/shared';
  import { TECH_CATEGORIES } from '@mooo/shared';
  import {
    applyResearchAllocationChange,
    parseLockedCategories,
    serializeLockedCategories,
    transferResearchFocus,
    computeCompletionChance,
    accumulateTechProgress,
  } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId } from '../stores/gameStore.js';

  let {
    research,
    currentPlayer,
    liveResearchPerTurn,
    researchChance,
    onClose = (() => {}) as () => void,
    onOpenTechTree = (() => {}) as (category: TechCategory) => void,
    highlightCategory,
  }: {
    research: ApiResearchState;
    currentPlayer: number;
    liveResearchPerTurn?: number;
    researchChance?: number;
    onClose: () => void;
    onOpenTechTree: (category: TechCategory) => void;
    /** Category to highlight due to wasted research allocation. */
    highlightCategory?: TechCategory | null;
  } = $props();

  /** Category labels for display */
  const CATEGORY_LABELS: Record<TechCategory, string> = {
    industry: 'Industry',
    research: 'Research',
    defense: 'Defense',
    planetology: 'Planetology',
    propulsion: 'Propulsion',
  };

  const syncResearchState = () => {
    allocation = {
      industry: research.allocation.industry,
      research: research.allocation.research,
      defense: research.allocation.defense,
      planetology: research.allocation.planetology,
      propulsion: research.allocation.propulsion,
    };
    focus = research.allocation.focus || 'industry';
    locked = parseLockedCategories(research.allocation.lockedCategories);
  };

  let allocation: Record<TechCategory, number> = $state({
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
  });
  let focus: TechCategory = $state('industry');
  let locked: Set<TechCategory> = $state(new Set());
  let error = $state('');

  /** Sync local state whenever the research prop updates (e.g. after gameStore.load). */
  $effect(() => {
    syncResearchState();
  });

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  async function saveAllocation() {
    error = '';
    try {
      await api.storeResearch({
        currentPlayer,
        allocation,
        research_focus: focus,
        locked_categories: serializeLockedCategories(locked),
      });
      await gameStore.load(currentPlayer);
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to save allocation';
    }
  }

  function handleAllocationChange(changedCat: TechCategory, newValue: number) {
    const allocWithMeta = { ...allocation, focus, lockedCategories: serializeLockedCategories(locked) };
    allocation = applyResearchAllocationChange(allocWithMeta, changedCat, newValue, focus, locked);
    clearTimeout(debounceTimer!);
    debounceTimer = setTimeout(() => saveAllocation(), 200);
  }

  function handleFocusClick(newFocus: TechCategory) {
    if (locked.has(newFocus)) {
      locked = new Set(locked);
      locked.delete(newFocus);
    }
    const allocWithMeta = { ...allocation, focus, lockedCategories: serializeLockedCategories(locked) };
    allocation = transferResearchFocus(allocWithMeta, focus, newFocus);
    focus = newFocus;
    clearTimeout(debounceTimer!);
    debounceTimer = setTimeout(() => saveAllocation(), 200);
  }

  function handleLockClick(key: TechCategory) {
    if (key === focus) return;
    locked = new Set(locked);
    if (locked.has(key)) {
      locked.delete(key);
    } else {
      locked.add(key);
    }
    saveAllocation();
  }

  /** Compute the chance this tech completes next turn given live allocation + research output. */
  function nextTurnChance(cat: TechCategory): number {
    const tech = research.currentTechs[cat];
    if (!tech) return 0;
    const currentProgress = research.progress[cat];
    const researchPerTurn = liveResearchPerTurn ?? research.researchPerTurn;
    const allocationPct = allocation[cat] ?? 0;
    const projectedProgress = accumulateTechProgress(currentProgress, researchPerTurn, allocationPct);
    return computeCompletionChance(projectedProgress, tech.cost, researchChance ?? 0);
  }

  /** Format chance as a percentage string. */
  function formatChance(cat: TechCategory): string {
    const chance = nextTurnChance(cat);
    if (chance < 0.001) return '<0.1%';
    if (chance > 0.999) return '~100%';
    return (chance * 100).toFixed(1) + '%';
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
    onkeydown={(event) => event.stopPropagation()}
  >
    <h2>Research</h2>

    <div class="research-points">
      Research Output: <span class="value">{(liveResearchPerTurn ?? research.researchPerTurn).toFixed(1)}/turn</span>
    </div>

    {#if error}
      <div class="error">{error}</div>
    {/if}

    <fieldset class="allocation">
      <legend>Research Allocation</legend>
      {#each TECH_CATEGORIES as cat}
        <div class="alloc-row" class:highlight={highlightCategory === cat}>
          <button
            class="focus-label"
            class:is-focus={focus === cat}
            onclick={() => handleFocusClick(cat)}
            title="Click to set as focus (absorbs remainder)"
          >{CATEGORY_LABELS[cat]}{focus === cat ? '*' : ''}</button>
          <input
            type="range"
            min="0"
            max="100"
            value={allocation[cat]}
            oninput={(e: Event) => { handleAllocationChange(cat, Number((e.target as HTMLInputElement).value)); error = ''; }}
            class:locked-track={locked.has(cat)}
          />
          <span class="pct">{allocation[cat].toFixed(1)}%</span>
          <button
            class="lock-btn"
            class:is-locked={locked.has(cat)}
            class:hidden={focus === cat}
            onclick={() => handleLockClick(cat)}
            title={locked.has(cat) ? 'Unlock slider' : 'Lock slider'}
            aria-label={locked.has(cat) ? `Unlock ${CATEGORY_LABELS[cat]}` : `Lock ${CATEGORY_LABELS[cat]}`}
            aria-pressed={locked.has(cat)}
          >{locked.has(cat) ? '\uD83D\uDD12' : '\uD83D\uDD13'}</button>
        </div>
      {/each}
    </fieldset>

    <div class="active-techs">
      <h3>Active Research</h3>
      {#each TECH_CATEGORIES as cat}
        <div class="tech-row">
          <span class="cat-label">{CATEGORY_LABELS[cat]}</span>
          <div class="tech-info">
            {#if research.currentTechs[cat]}
              <span class="tech-name">{research.currentTechs[cat]!.name}</span>
              <span class="tech-meta">
                {formatChance(cat)}/turn — {research.progress[cat].toFixed(1)}/{research.currentTechs[cat]!.cost}
              </span>
              <div class="progress-wrap">
                <div
                  class="progress-bar"
                  style="width: {Math.min(
                    (research.progress[cat] / research.currentTechs[cat]!.cost) * 100,
                    100
                  ).toFixed(1)}%;"
                ></div>
              </div>
              <button class="select ongoing" onclick={() => onOpenTechTree(cat)}>Change</button>
            {:else}
              <span class="no-tech">No project selected</span>
              <button class="select available" onclick={() => onOpenTechTree(cat)}>Select</button>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <div class="modal-actions">
      <button onclick={onClose}>Close</button>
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
    width: min(560px, calc(100vw - 2rem));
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
    display: grid;
    grid-template-columns: 90px 1fr 44px 18px;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.25rem;
    font-size: 0.8rem;
  }

  .alloc-row.highlight {
    animation: waste-pulse 2s ease-in-out infinite;
  }

  @keyframes waste-pulse {
    0%, 100% { background: transparent; }
    50% { background: rgba(210, 153, 34, 0.15); }
  }

  .focus-label {
    background: none;
    border: none;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.8rem;
    padding: 0;
    text-align: left;
  }

  .focus-label:hover {
    color: #c9d1d9;
  }

  .focus-label.is-focus {
    color: #58a6ff;
  }

  input[type="range"] {
    flex: 1;
    height: 4px;
    accent-color: #58a6ff;
  }

  input[type="range"].locked-track {
    accent-color: #8b949e;
  }

  .pct {
    text-align: right;
    font-size: 0.8rem;
    color: #58a6ff;
  }

  .lock-btn {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    padding: 0;
    line-height: 1;
    opacity: 0.4;
  }

  .lock-btn:hover {
    opacity: 0.8;
  }

  .lock-btn.is-locked {
    opacity: 1;
  }

  .lock-btn.hidden {
    visibility: hidden;
    pointer-events: none;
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
    min-width: 90px;
    font-size: 0.75rem;
    color: #8b949e;
  }

  .tech-info {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    flex: 1;
    min-width: 0;
  }

  .tech-meta {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }



  .progress-wrap {
    width: 100%;
    height: 4px;
    background: #30363d;
    border-radius: 2px;
    overflow: hidden;
  }

  .progress-bar {
    height: 100%;
    background: #58a6ff;
    border-radius: 2px;
    transition: width 0.3s ease;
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
      flex-wrap: wrap;
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw !important;
      padding: 1rem;
    }

    .allocation {
      padding: 0.5rem;
    }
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
