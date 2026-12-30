<script lang="ts">
  import type {
    TechCategory,
    ApiResearchState,
    PlayerResearchAllocation,
    CategoryLevelTechs,
  } from '@mooo/shared';
  import { TECH_CATEGORIES } from '@mooo/shared';
  import {
    applyResearchAllocationChange,
    computeResearchAllocationMax,
    parseLockedCategories,
    serializeLockedCategories,
    transferResearchFocus,
    computeCompletionChance,
    accumulateTechProgress,
  } from '@mooo/shared';
  import { Lock, LockOpen } from '@lucide/svelte';
  import { api } from '../api/client.js';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import { runGameAction } from './actions.js';

  let {
    research,
    currentPlayer,
    liveResearchPerTurn,
    liveBaseResearchPerTurn,
    liveJointResearchBonusPerTurn,
    researchChance,
    onClose = (() => {}) as () => void,
    onOpenTechTree = (() => {}) as (category: TechCategory) => void,
    highlightCategory,
  }: {
    research: ApiResearchState;
    currentPlayer: number;
    liveResearchPerTurn?: number;
    liveBaseResearchPerTurn?: number;
    liveJointResearchBonusPerTurn?: number;
    researchChance?: number;
    onClose: () => void;
    onOpenTechTree: (category: TechCategory) => void;
    /** Category to highlight due to wasted research allocation. */
    highlightCategory?: TechCategory | null;
  } = $props();

  const liveTotalResearch = $derived(liveResearchPerTurn ?? research.researchPerTurn);
  const liveJointResearch = $derived(
    liveJointResearchBonusPerTurn ?? research.jointResearchBonusPerTurn ?? 0
  );
  const liveBaseResearch = $derived(
    liveBaseResearchPerTurn ??
      research.baseResearchPerTurn ??
      Math.max(0, liveTotalResearch - liveJointResearch)
  );

  const CATEGORY_LABELS: Record<TechCategory, string> = {
    industry: 'Industry',
    research: 'Research',
    defense: 'Defense',
    planetology: 'Planetology',
    propulsion: 'Propulsion',
    sociology: 'Sociology',
  };

  let localAllocation: PlayerResearchAllocation | null = $state(null);
  let localFocus: TechCategory | null = $state(null);
  let localLocked: Set<TechCategory> | null = $state(null);
  let error = $state('');

  const effectiveAllocation = $derived(localAllocation ?? research.allocation);
  const effectiveFocus = $derived(localFocus ?? (research.allocation.focus || 'industry'));
  const effectiveLocked = $derived(
    localLocked ?? parseLockedCategories(research.allocation.lockedCategories)
  );

  let prevResearchRef: object | null = null;
  $effect(() => {
    if (prevResearchRef !== null && research.allocation !== prevResearchRef) {
      localAllocation = null;
      localFocus = null;
      localLocked = null;
    }
    prevResearchRef = research.allocation;
  });

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  async function saveAllocation() {
    await runGameAction({
      call: () =>
        api.storeResearch({
          currentPlayer,
          allocation: {
            industry: effectiveAllocation.industry,
            research: effectiveAllocation.research,
            defense: effectiveAllocation.defense,
            planetology: effectiveAllocation.planetology,
            propulsion: effectiveAllocation.propulsion,
            sociology: effectiveAllocation.sociology ?? 0,
          },
          research_focus: effectiveFocus,
          locked_categories: serializeLockedCategories(effectiveLocked),
        }),
      currentPlayer: () => currentPlayer,
      status: {
        set error(v: string) {
          error = v;
        },
      },
    });
  }

  function handleAllocationChange(changedCat: TechCategory, newValue: number, e: Event) {
    const maxVal = allocationMax[changedCat];
    if (newValue > maxVal) {
      if (e.target) (e.target as HTMLInputElement).value = String(maxVal);
      newValue = maxVal;
    }
    if (localAllocation === null) localAllocation = { ...effectiveAllocation };
    localAllocation = applyResearchAllocationChange(
      localAllocation,
      changedCat,
      newValue,
      effectiveFocus,
      effectiveLocked
    );
    clearTimeout(debounceTimer!);
    debounceTimer = setTimeout(() => saveAllocation(), 200);
  }

  function handleFocusClick(newFocus: TechCategory) {
    if (effectiveLocked.has(newFocus)) {
      if (localLocked === null) localLocked = new Set(effectiveLocked);
      localLocked = new Set(localLocked);
      localLocked.delete(newFocus);
    }
    if (localAllocation === null) localAllocation = { ...effectiveAllocation };
    localAllocation = transferResearchFocus(localAllocation, effectiveFocus, newFocus);
    localFocus = newFocus;
    clearTimeout(debounceTimer!);
    debounceTimer = setTimeout(() => saveAllocation(), 200);
  }

  function handleLockClick(key: TechCategory) {
    if (key === effectiveFocus) return;
    if (localLocked === null) localLocked = new Set(effectiveLocked);
    localLocked = new Set(localLocked);
    if (localLocked.has(key)) {
      localLocked.delete(key);
    } else {
      localLocked.add(key);
    }
    saveAllocation();
  }

  const allocationMax = $derived(
    computeResearchAllocationMax(effectiveAllocation, effectiveFocus, effectiveLocked)
  );

  /** Find the level being researched for a category. */
  function getTargetLevel(cat: TechCategory): number | null {
    const lvl = research.currentLevels[cat] ?? 0;
    return lvl > 0 ? lvl : null;
  }

  /** Find the level data for a category level being researched. */
  function getLevelData(cat: TechCategory): CategoryLevelTechs | null {
    const lvl = getTargetLevel(cat);
    if (!lvl) return null;
    const catTechs = research.categoryTechs[cat] ?? [];
    return catTechs.find((cl) => cl.level === lvl) ?? null;
  }

  /** Compute the chance this level completes next turn. */
  function nextTurnChance(cat: TechCategory): number {
    const levelData = getLevelData(cat);
    if (!levelData) return 0;
    const currentProgress = research.progress[cat] ?? 0;
    const cost = levelData.cost;
    const researchPerTurn = liveResearchPerTurn ?? research.researchPerTurn;
    const allocationPct = effectiveAllocation[cat] ?? 0;
    const projectedProgress = accumulateTechProgress(
      currentProgress,
      researchPerTurn,
      allocationPct
    );
    return computeCompletionChance(projectedProgress, cost, researchChance ?? 0);
  }

  function formatChance(cat: TechCategory): string {
    const chance = nextTurnChance(cat);
    if (chance < 0.001) return '<0.1%';
    if (chance > 0.999) return '~100%';
    return (chance * 100).toFixed(1) + '%';
  }
</script>

<Modal
  title="Research"
  ariaLabel="Research"
  modalClass="research-modal"
  {onClose}
  showClose={false}
>
  <div class="research-points">
    Research Output: <span class="value">{liveTotalResearch.toFixed(1)} RP/turn</span>
    {#if liveJointResearch > 0.005}
      <span class="research-breakdown">
        (Base {liveBaseResearch.toFixed(1)} + Joint Research {liveJointResearch.toFixed(1)})
      </span>
    {/if}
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
          class:is-focus={effectiveFocus === cat}
          onclick={() => handleFocusClick(cat)}
          title="Click to set as focus (absorbs remainder)"
          >{CATEGORY_LABELS[cat]}{effectiveFocus === cat ? '*' : ''}</button
        >
        <input
          type="range"
          min="0"
          max="100"
          value={effectiveAllocation[cat] ?? 0}
          oninput={(e: Event) => {
            handleAllocationChange(cat, Number((e.target as HTMLInputElement).value), e);
            error = '';
          }}
          class:locked-track={effectiveLocked.has(cat)}
        />
        <span class="pct">{(effectiveAllocation[cat] ?? 0).toFixed(1)}%</span>
        <button
          class="lock-btn"
          class:is-locked={effectiveLocked.has(cat)}
          class:hidden={effectiveFocus === cat}
          onclick={() => handleLockClick(cat)}
          title={effectiveLocked.has(cat) ? 'Unlock slider' : 'Lock slider'}
          aria-label={effectiveLocked.has(cat)
            ? `Unlock ${CATEGORY_LABELS[cat]}`
            : `Lock ${CATEGORY_LABELS[cat]}`}
          aria-pressed={effectiveLocked.has(cat)}
          >{#if effectiveLocked.has(cat)}<Icon icon={Lock} size="1em" />{:else}<Icon
              icon={LockOpen}
              size="1em"
            />{/if}</button
        >
      </div>
    {/each}
  </fieldset>

  <div class="active-techs">
    <h3>Active Research</h3>
    {#each TECH_CATEGORIES as cat}
      <div class="tech-row">
        <span class="cat-label">{CATEGORY_LABELS[cat]}</span>
        <div class="tech-info">
          {#if getLevelData(cat)}
            {@const levelData = getLevelData(cat)!}
            <span class="tech-name"
              >Level {levelData.level}: {levelData.techs
                .map((t: { name: string }) => t.name)
                .join(', ')}</span
            >
            <span class="tech-meta">
              Research progress: {(research.progress[cat] ?? 0).toFixed(1)}/{levelData.cost} - Chance
              to complete next turn: {formatChance(cat)}
            </span>
            <div class="progress-wrap">
              <div
                class="progress-bar"
                style="width: {Math.min(
                  ((research.progress[cat] ?? 0) / levelData.cost) * 100,
                  100
                ).toFixed(1)}%;"
              ></div>
            </div>
            <button class="select ongoing" onclick={() => onOpenTechTree(cat)}>Info</button>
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
</Modal>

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

  .research-breakdown {
    color: #8b949e;
    font-size: 0.78rem;
    margin-left: 0.35rem;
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
    0%,
    100% {
      background: transparent;
    }
    50% {
      background: rgba(210, 153, 34, 0.15);
    }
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

  input[type='range'] {
    flex: 1;
    height: 4px;
    accent-color: #58a6ff;
    touch-action: pan-down pan-up;
  }

  input[type='range'].locked-track {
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
