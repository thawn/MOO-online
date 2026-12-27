<script lang="ts">
  import type { Tech, CategoryLevelTechs, ApiResearchState, TechCategory } from '@mooo/shared';
  import { Check, Circle, Lock, RotateCw, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { api } from '../api/client.js';
  import { gameStore } from '../stores/gameStore.js';
  import Modal from './Modal.svelte';
  import { runGameAction } from './actions.js';

  let { research, currentPlayer, category, onClose = (() => {}) as () => void } = $props();

  let error = $state('');

  const researchedIds = $derived(research.researchedTechIds);
  const categoryTechLevels: CategoryLevelTechs[] = $derived(research.categoryTechs[category] ?? []);
  const currentLevel = $derived(research.currentLevels[category] ?? 0);
  const maxLevel = $derived(research.maxLevels[category] ?? 0);

  function isLevelResearched(level: number): boolean {
    return level <= maxLevel;
  }

  function isLevelAvailable(level: number): boolean {
    return level === maxLevel + 1;
  }

  function isLevelLocked(level: number): boolean {
    return level > maxLevel + 1;
  }

  async function handleSelectLevel(level: number, _cost: number) {
    await runGameAction({
      call: () =>
        api.storeResearch({
          currentPlayer,
          category,
          level,
        }),
      currentPlayer: () => currentPlayer,
      status: {
        set error(v: string) {
          error = v;
        },
      },
      onSuccess: () => onClose(),
    });
  }

  const categoryColors: Record<TechCategory, string> = {
    industry: '#d29922',
    research: '#58a6ff',
    defense: '#f85149',
    planetology: '#3fb950',
    propulsion: '#a371f7',
    sociology: '#db61a2',
  };
</script>

<Modal
  ariaLabel="Technology Tree"
  modalClass="tech-tree-modal"
  {onClose}
  showClose={false}
  width="min(760px, calc(100vw - 2rem))"
  zIndex={1100}
>
  {#snippet header()}
    <h2>
      <span class="cat-color" style="color: {categoryColors[category as TechCategory]}"
        ><Icon icon={Circle} size="1em" /></span
      >
      {category.charAt(0).toUpperCase() + category.slice(1)}
      <button class="close-btn" onclick={onClose} aria-label="Close"
        ><Icon icon={X} size="1em" /></button
      >
    </h2>
  {/snippet}

  {#if error}
    <div class="error">{error}</div>
  {/if}

  <div class="tech-levels">
    {#each categoryTechLevels as levelData}
      {@const lvl = levelData.level}
      <div class="level-section">
        <h3>Level {lvl}</h3>
        {#if isLevelResearched(lvl)}
          <button class="tech-card level-row researched" disabled>
            <span class="tech-title"
              >Level {lvl} — {levelData.techs.map((t: Tech) => t.name).join(', ')}</span
            >
            <span class="tech-status"><Icon icon={Check} size="1em" /> Researched</span>
          </button>
          <div class="tech-grid">
            {#each levelData.techs as tech}
              <div class="tech-card researched">
                <span class="tech-title">{tech.name}</span>
                <span class="tech-effect">{tech.effect}</span>
              </div>
            {/each}
          </div>
        {:else if isLevelAvailable(lvl)}
          <button
            class="tech-card level-row available"
            onclick={() => handleSelectLevel(lvl, levelData.cost)}
          >
            <span class="tech-title"
              >Level {lvl} — {levelData.techs.map((t: Tech) => t.name).join(', ')}</span
            >
            <span class="tech-cost"
              >{levelData.cost} research points (all {levelData.techs.length} techs)</span
            >
          </button>
          <div class="tech-grid">
            {#each levelData.techs as tech}
              <div class="tech-card available-details">
                <span class="tech-title">{tech.name}</span>
                <span class="tech-effect">{tech.effect}</span>
                {#if tech.description && tech.description !== 'none'}
                  <span class="tech-desc">{tech.description}</span>
                {/if}
              </div>
            {/each}
          </div>
        {:else if isLevelLocked(lvl)}
          <div class="tech-card level-row locked">
            <span class="tech-title">Level {lvl}</span>
            <span class="tech-lock"><Icon icon={Lock} size="1em" label="Locked" /></span>
            <span class="tech-prereqs">Requires: Level {lvl - 1} researched</span>
          </div>
        {:else}
          <div class="tech-card level-row in-progress">
            <span class="tech-title">Level {lvl}</span>
            <span class="tech-status"
              ><Icon icon={RotateCw} size="1em" /> In Progress — {levelData.techs
                .map((t: Tech) => t.name)
                .join(', ')}</span
            >
            <span class="tech-cost"
              >{research.progress[category].toFixed(1)}/{levelData.cost} points</span
            >
          </div>
          <div class="tech-grid">
            {#each levelData.techs as tech}
              <div class="tech-card in-progress-tech">
                <span class="tech-title">{tech.name}</span>
                <span class="tech-effect">{tech.effect}</span>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>

  {#if categoryTechLevels.length === 0}
    <div class="no-techs">No technologies visible in this category yet.</div>
  {/if}
</Modal>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.7);
    z-index: 1100;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .modal {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1.5rem;
    width: min(700px, calc(100vw - 2rem));
    max-width: 700px;
    max-height: 85vh;
    overflow-y: auto;
    color: #c9d1d9;
    font-family: inherit;
  }

  h2 {
    margin: 0 0 1rem;
    color: #e6edf3;
    border-bottom: 1px solid #30363d;
    padding-bottom: 0.5rem;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .close-btn {
    margin-left: auto;
    background: none;
    border: none;
    color: #8b949e;
    font-size: 1.2rem;
    cursor: pointer;
    padding: 0 0.2rem;
  }

  .close-btn:hover {
    color: #e6edf3;
  }

  .cat-color {
    font-size: 1.2rem;
  }

  .cat-color :global(.app-icon) {
    fill: currentColor;
  }

  h3 {
    margin: 0.75rem 0 0.4rem;
    color: #8b949e;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .error {
    color: #f85149;
    font-size: 0.8rem;
    margin-bottom: 0.5rem;
  }

  .tech-levels {
    margin-top: 0.5rem;
  }

  .tech-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
  }

  .tech-card {
    display: block;
    width: 100%;
    text-align: left;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.6rem 0.75rem;
    cursor: pointer;
    font-family: inherit;
  }

  .tech-card.researched {
    border-color: #238636;
    background: #12261e;
    cursor: default;
  }

  .tech-card.available {
    border-color: #1f6feb;
    background: #0c2d6b22;
  }

  .level-row {
    margin-bottom: 0.25rem;
  }

  .tech-card.available-details,
  .tech-card.in-progress-tech {
    background: #0d1117;
    border: 1px solid #30363d;
    cursor: default;
  }

  .tech-card.in-progress {
    border-color: #d29922;
    background: #2d2a0a;
    cursor: default;
  }

  .tech-card.available:hover {
    background: #1f6feb22;
    border-color: #58a6ff;
  }

  .tech-card.locked {
    border-color: #21262d;
    opacity: 0.5;
  }

  .tech-title {
    font-size: 0.85rem;
    color: #e6edf3;
    font-weight: bold;
  }

  .tech-status {
    font-size: 0.75rem;
    color: #3fb950;
    margin-left: 0.4rem;
  }

  .tech-cost {
    font-size: 0.7rem;
    color: #d29922;
    margin-left: 0.4rem;
  }

  .tech-lock {
    margin-left: 0.4rem;
    font-size: 0.8rem;
  }

  .tech-effect {
    display: block;
    font-size: 0.7rem;
    color: #8b949e;
    margin-top: 0.15rem;
  }

  .tech-desc {
    display: block;
    font-size: 0.7rem;
    color: #484f58;
    margin-top: 0.1rem;
    font-style: italic;
  }

  .tech-prereqs {
    display: block;
    font-size: 0.65rem;
    color: #484f58;
    margin-top: 0.15rem;
  }

  .no-techs {
    color: #484f58;
    font-style: italic;
    font-size: 0.8rem;
    padding: 2rem 0;
    text-align: center;
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw !important;
      padding: 1rem;
    }
  }
</style>
