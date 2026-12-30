<script lang="ts">
  import type { ProposerAssets, TreatySweeteners } from '@mooo/shared';
  import {
    sweetenerItems,
    sweetenerValue,
    toggleSweetenerPlanet,
    toggleSweetenerTech,
  } from './negotiation.js';

  interface Props {
    assets: ProposerAssets;
    sweeteners: TreatySweeteners;
    sectionLabel: string;
    creditsLabel?: string;
    readonly?: boolean;
    disabled?: boolean;
    onChange?: (sweeteners: TreatySweeteners) => void;
  }

  let {
    assets,
    sweeteners,
    sectionLabel,
    creditsLabel = 'Credits',
    readonly = false,
    disabled = false,
    onChange,
  }: Props = $props();

  const items = $derived(readonly ? sweetenerItems(assets, sweeteners) : []);
  const value = $derived(sweetenerValue(assets, sweeteners));

  function setCredits(raw: string) {
    const parsed = Math.floor(Number(raw) || 0);
    const credits = Math.max(0, Math.min(assets.credits, parsed));
    onChange?.({ ...sweeteners, credits });
  }

  function toggleTech(id: number) {
    onChange?.(toggleSweetenerTech(sweeteners, id));
  }

  function togglePlanet(id: number) {
    onChange?.(toggleSweetenerPlanet(sweeteners, id));
  }
</script>

<div class="sweetener-editor">
  <span class="section-label">{sectionLabel}</span>
  {#if readonly}
    {#if items.length > 0}
      <ul class="sweetener-list">
        {#each items as item}
          <li>{item}</li>
        {/each}
      </ul>
    {:else}
      <p class="empty-note">No compensation.</p>
    {/if}
  {:else}
    <label class="editor-row">
      {creditsLabel}
      <input
        type="number"
        min="0"
        max={assets.credits}
        value={sweeteners.credits}
        oninput={(event) => setCredits(event.currentTarget.value)}
        {disabled}
      />
      <span class="counter-hint">/ {assets.credits}</span>
    </label>
    {#if assets.techs.length > 0}
      <div class="editor-group">
        <span class="section-label">Technologies</span>
        {#each assets.techs as tech (tech.id)}
          <label class="editor-check">
            <input
              type="checkbox"
              checked={sweeteners.techIds.includes(tech.id)}
              onchange={() => toggleTech(tech.id)}
              {disabled}
            />
            {tech.name} (+{tech.standingValue})
          </label>
        {/each}
      </div>
    {/if}
    {#if assets.planets.length > 0}
      <div class="editor-group">
        <span class="section-label">Planets</span>
        {#each assets.planets as planet (planet.id)}
          <label class="editor-check">
            <input
              type="checkbox"
              checked={sweeteners.planetIds.includes(planet.id)}
              onchange={() => togglePlanet(planet.id)}
              {disabled}
            />
            {planet.name} (pop {planet.population}, +{planet.standingValue})
          </label>
        {/each}
      </div>
    {/if}
  {/if}
  <p class="compensation-value">Standing value: <strong>{value}</strong></p>
</div>

<style>
  .sweetener-editor {
    margin-bottom: 0.65rem;
  }

  .section-label {
    display: block;
    font-size: 0.68rem;
    color: #8b9bb0;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    margin-bottom: 0.25rem;
  }

  .editor-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: #c5d0de;
    margin-bottom: 0.35rem;
  }

  .editor-row input[type='number'] {
    width: 100px;
    background: #161b22;
    color: #e6edf3;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.15rem 0.3rem;
    font-size: 0.75rem;
  }

  .counter-hint {
    color: #6e7681;
    font-size: 0.68rem;
  }

  .editor-group {
    margin-bottom: 0.4rem;
  }

  .editor-check {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.75rem;
    color: #c5d0de;
    margin-left: 0.4rem;
  }

  .sweetener-list {
    margin: 0.2rem 0;
    padding-left: 1.1rem;
    font-size: 0.78rem;
    color: #c5d0de;
  }

  .empty-note {
    margin: 0.2rem 0;
    font-size: 0.72rem;
    color: #8b9bb0;
  }

  .compensation-value {
    font-size: 0.72rem;
    color: #8b9bb0;
    margin: 0.35rem 0 0;
  }

  .compensation-value strong {
    color: #c5d0de;
  }
</style>
