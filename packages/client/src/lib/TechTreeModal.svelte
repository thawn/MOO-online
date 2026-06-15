<script lang="ts">
  import type { Tech, TechWithPrereqs, ApiResearchState, TechCategory } from '@mooo/shared';
  import { api } from '../api/client.js';
  import { gameStore, currentPlayerId } from '../stores/gameStore.js';

  let {
    research,
    currentPlayer,
    category,
    onClose = (() => {}) as () => void,
  } = $props();

  let error = $state('');

  const researchedIds = $derived(research.researchedTechIds);
  const visibleTechs = $derived(research.visibleTechs);
  const categoryTechs: TechWithPrereqs[] = $derived(visibleTechs.filter((t: TechWithPrereqs) => t.category === category));

  // Compute tech levels for grouping
  const levels = $derived(Array.from(new Set(categoryTechs.map((t: TechWithPrereqs) => t.level))).sort((a, b) => a - b));

  const techMap = $derived(new Map(visibleTechs.map((t: TechWithPrereqs) => [t.id, t])));

  function getPrereqNames(tech: TechWithPrereqs): string[] {
    return tech.prerequisiteIds
      .map(id => techMap.get(id))
      .filter((t): t is TechWithPrereqs => t !== undefined)
      .map(t => t.name!);
  }

  function isResearched(techId: number): boolean {
    return researchedIds.includes(techId);
  }

  function isAvailableForResearch(tech: TechWithPrereqs): boolean {
    return tech.prerequisiteIds.every(id => researchedIds.includes(id));
  }

  async function handleSelect(tech: TechWithPrereqs) {
    error = '';
    try {
      await api.storeResearch({
        currentPlayer,
        category,
        tech_id: tech.id,
      });
      await gameStore.load(currentPlayer);
      onClose();
    } catch (e) {
      error = e instanceof Error ? e.message : 'Failed to select tech';
    }
  }

  const categoryColors: Record<TechCategory, string> = {
    industry: '#d29922',
    research: '#58a6ff',
    defense: '#f85149',
    planetology: '#3fb950',
    propulsion: '#a371f7',
  };
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal tech-tree-modal"
    role="dialog"
    aria-modal="true"
    aria-label="Technology Tree"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <h2>
      <span class="cat-color" style="color: {categoryColors[category as TechCategory]}">●</span>
      {category.charAt(0).toUpperCase() + category.slice(1)}
      <button class="close-btn" onclick={onClose}>✕</button>
    </h2>

    {#if error}
      <div class="error">{error}</div>
    {/if}

    <div class="tech-levels">
      {#each levels as level}
        <div class="level-section">
          <h3>Level {level}</h3>
          <div class="tech-grid">
            {#each categoryTechs.filter(t => t.level === level) as tech}
              {#if isResearched(tech.id)}
                <button class="tech-card researched" disabled>
                  <span class="tech-title">{tech.name}</span>
                  <span class="tech-status">✓ Researched</span>
                  <span class="tech-effect">{tech.effect}</span>
                </button>
              {:else if isAvailableForResearch(tech)}
                <button class="tech-card available" onclick={() => handleSelect(tech)}>
                  <span class="tech-title">{tech.name}</span>
                  <span class="tech-cost">{tech.cost} research points</span>
                  <span class="tech-effect">{tech.effect}</span>
                  {#if tech.description && tech.description !== 'none'}
                    <span class="tech-desc">{tech.description}</span>
                  {/if}
                </button>
              {:else}
                <div class="tech-card locked">
                  <span class="tech-title">{tech.name}</span>
                  <span class="tech-lock">🔒</span>
                  {#if tech.prerequisiteIds.length > 0}
                    <span class="tech-prereqs">Requires: {getPrereqNames(tech).join(', ')}</span>
                  {/if}
                </div>
              {/if}
            {/each}
          </div>
        </div>
      {/each}
    </div>

    {#if categoryTechs.length === 0}
      <div class="no-techs">No technologies visible in this category yet.</div>
    {/if}
  </div>
</div>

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
